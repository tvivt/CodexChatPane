use super::{AppServerInstance, AppServerProbe, DesktopInstance, ProbeFailure, Source};
use std::{
    collections::{HashMap, HashSet},
    env,
    ffi::{c_void, OsString},
    fs::File,
    os::windows::{ffi::OsStringExt, io::AsRawHandle},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU32, Ordering},
        Mutex,
    },
};

type Handle = *mut c_void;

#[repr(C)]
struct ProcessEntry {
    size: u32,
    usage: u32,
    pid: u32,
    heap: usize,
    module: u32,
    threads: u32,
    parent: u32,
    priority: i32,
    flags: u32,
    name: [u16; 260],
}

#[repr(C)]
#[derive(Default)]
struct FileTime {
    low: u32,
    high: u32,
}

#[link(name = "kernel32")]
extern "system" {
    fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> Handle;
    fn Process32FirstW(snapshot: Handle, entry: *mut ProcessEntry) -> i32;
    fn Process32NextW(snapshot: Handle, entry: *mut ProcessEntry) -> i32;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> Handle;
    fn QueryFullProcessImageNameW(
        handle: Handle,
        flags: u32,
        name: *mut u16,
        size: *mut u32,
    ) -> i32;
    fn CloseHandle(handle: Handle) -> i32;
    fn WaitForSingleObject(handle: Handle, timeout: u32) -> u32;
    fn GetProcessTimes(
        handle: Handle,
        created: *mut FileTime,
        exit: *mut FileTime,
        kernel: *mut FileTime,
        user: *mut FileTime,
    ) -> i32;
    fn GetPackageFamilyName(handle: Handle, length: *mut u32, name: *mut u16) -> i32;
    fn GetNamedPipeServerProcessId(pipe: Handle, pid: *mut u32) -> i32;
    fn GetFileInformationByHandle(file: Handle, info: *mut u32) -> i32;
    fn ProcessIdToSessionId(pid: u32, session: *mut u32) -> i32;
    fn GetModuleHandleW(name: *const u16) -> Handle;
    fn GetProcAddress(module: Handle, name: *const u8) -> *const c_void;
    fn LocalFree(handle: Handle) -> Handle;
}

#[link(name = "user32")]
extern "system" {
    fn GetForegroundWindow() -> Handle;
    fn GetWindowThreadProcessId(window: Handle, pid: *mut u32) -> u32;
    fn IsWindowVisible(window: Handle) -> i32;
    fn IsIconic(window: Handle) -> i32;
    fn EnumWindows(
        callback: Option<unsafe extern "system" fn(Handle, isize) -> i32>,
        context: isize,
    ) -> i32;
    fn GetClassNameW(window: Handle, name: *mut u16, max: i32) -> i32;
}

#[link(name = "shell32")]
extern "system" {
    fn CommandLineToArgvW(line: *const u16, count: *mut i32) -> *mut *const u16;
}

pub(super) fn renderer_window(pid: u32) -> Option<usize> {
    unsafe extern "system" fn collect(window: Handle, context: isize) -> i32 {
        let (root, found) = unsafe { &mut *(context as *mut (u32, Vec<usize>)) };
        let mut owner = 0;
        let mut class = [0u16; 32];
        if unsafe { GetWindowThreadProcessId(window, &mut owner) } != 0 && owner == *root {
            let len = unsafe { GetClassNameW(window, class.as_mut_ptr(), class.len() as i32) };
            if len > 0 && String::from_utf16_lossy(&class[..len as usize]) == "Chrome_WidgetWin_1" {
                found.push(window as usize);
            }
        }
        1
    }
    let mut result = (pid, Vec::<usize>::new());
    let ok = unsafe { EnumWindows(Some(collect), &mut result as *mut _ as isize) };
    if ok == 0 {
        return None;
    }
    single_renderer(&result.1)
}

fn single_renderer(windows: &[usize]) -> Option<usize> {
    match windows {
        [window] => Some(*window),
        _ => None,
    }
}

pub(super) fn focused(expected: usize) -> bool {
    unsafe {
        let window = GetForegroundWindow();
        window as usize == expected && IsWindowVisible(window) != 0 && IsIconic(window) == 0
    }
}

struct Close(Handle);
impl Close {
    fn open(pid: u32, step: &'static str) -> Result<Self, ProbeFailure> {
        let handle = unsafe { OpenProcess(0x1000, 0, pid) };
        if handle.is_null() {
            return Err(ProbeFailure::win32(step).for_pid(pid));
        }
        Ok(Self(handle))
    }

    fn matches_live_process(pid: u32, started_ms: i64) -> bool {
        const QUERY_AND_SYNCHRONIZE: u32 = 0x0010_1000;
        const WAIT_TIMEOUT: u32 = 0x102;
        let handle = unsafe { OpenProcess(QUERY_AND_SYNCHRONIZE, 0, pid) };
        if handle.is_null() {
            return false;
        }
        let process = Self(handle);
        process.started_ms(pid, "process_started") == Ok(started_ms)
            && unsafe { WaitForSingleObject(process.0, 0) } == WAIT_TIMEOUT
    }

    fn started_ms(&self, pid: u32, step: &'static str) -> Result<i64, ProbeFailure> {
        let mut created = FileTime::default();
        if unsafe {
            GetProcessTimes(
                self.0,
                &mut created,
                &mut FileTime::default(),
                &mut FileTime::default(),
                &mut FileTime::default(),
            )
        } == 0
        {
            return Err(ProbeFailure::win32(step).for_pid(pid));
        }
        let ticks = (u64::from(created.high) << 32) | u64::from(created.low);
        Ok((ticks / 10_000) as i64 - 11_644_473_600_000)
    }

    fn executable(&self) -> Option<PathBuf> {
        let mut buffer = vec![0u16; 32768];
        let mut len = buffer.len() as u32;
        (unsafe { QueryFullProcessImageNameW(self.0, 0, buffer.as_mut_ptr(), &mut len) } != 0)
            .then(|| PathBuf::from(OsString::from_wide(&buffer[..len as usize])))
    }

    fn is_app_server(&self, pid: u32) -> Result<bool, ProbeFailure> {
        let line = self
            .command_line()
            .map_err(|failure| failure.for_pid(pid))?;
        let mut count = 0;
        let argv = unsafe { CommandLineToArgvW(line.as_ptr(), &mut count) };
        if argv.is_null() {
            return Err(ProbeFailure::win32("app_server_role_parse").for_pid(pid));
        }
        let args = unsafe { std::slice::from_raw_parts(argv, count as usize) }
            .iter()
            .skip(1)
            .map(|arg| {
                let len = (0..line.len())
                    .find(|offset| unsafe { *arg.add(*offset) == 0 })
                    .unwrap_or(0);
                String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(*arg, len) })
            })
            .collect::<Vec<_>>();
        unsafe {
            LocalFree(argv.cast());
        }
        Ok(app_server_command(args.iter().map(String::as_str)))
    }

    fn command_line(&self) -> Result<Vec<u16>, ProbeFailure> {
        #[repr(C)]
        struct UnicodeString {
            length: u16,
            capacity: u16,
            text: *const u16,
        }
        type Query = unsafe extern "system" fn(Handle, u32, *mut c_void, u32, *mut u32) -> i32;
        // ProcessCommandLineInformation is optional. A query failure never identifies a role.
        static QUERY: std::sync::OnceLock<Result<Query, ProbeFailure>> = std::sync::OnceLock::new();
        let query = (*QUERY.get_or_init(|| unsafe {
            let module =
                GetModuleHandleW("ntdll.dll\0".encode_utf16().collect::<Vec<_>>().as_ptr());
            if module.is_null() {
                return Err(ProbeFailure::win32("app_server_role_module"));
            }
            let address = GetProcAddress(module, b"NtQueryInformationProcess\0".as_ptr());
            if address.is_null() {
                return Err(ProbeFailure::win32("app_server_role_api"));
            }
            Ok(std::mem::transmute::<*const c_void, Query>(address))
        }))?;
        let mut needed = 0;
        const COMMAND_LINE: u32 = 60;
        let rc = unsafe { query(self.0, COMMAND_LINE, std::ptr::null_mut(), 0, &mut needed) };
        let status = |rc| ProbeFailure {
            system: Some(("ntstatus", rc)),
            ..ProbeFailure::at("app_server_role_query")
        };
        let invalid = ProbeFailure::at("app_server_role_data_invalid");
        let header = std::mem::size_of::<UnicodeString>();
        if !(header..=131_072).contains(&(needed as usize)) {
            return Err(if rc < 0 && needed == 0 {
                status(rc)
            } else {
                invalid
            });
        }
        let mut buffer = vec![0usize; (needed as usize).div_ceil(std::mem::size_of::<usize>())];
        let rc = unsafe {
            query(
                self.0,
                COMMAND_LINE,
                buffer.as_mut_ptr().cast(),
                needed,
                std::ptr::null_mut(),
            )
        };
        if rc < 0 {
            return Err(status(rc));
        }
        let text = unsafe { &*buffer.as_ptr().cast::<UnicodeString>() };
        let offset = (text.text as usize)
            .checked_sub(buffer.as_ptr() as usize)
            .ok_or(invalid)?;
        let length = text.length as usize;
        if offset < header
            || offset % 2 != 0
            || length == 0
            || length % 2 != 0
            || offset
                .checked_add(length)
                .is_none_or(|end| end > needed as usize)
        {
            return Err(invalid);
        }
        let mut line = unsafe { std::slice::from_raw_parts(text.text, length / 2) }.to_vec();
        line.push(0);
        Ok(line)
    }
}

fn app_server_command<'a>(mut args: impl Iterator<Item = &'a str>) -> bool {
    while let Some(arg) = args.next() {
        match arg {
            "app-server" => return true,
            "-c" | "--config" | "--enable" | "--disable" => {
                if args.next().is_none() {
                    return false;
                }
            }
            option
                if option.starts_with("--config=")
                    || option.starts_with("--enable=")
                    || option.starts_with("--disable=") => {}
            _ => return false,
        }
    }
    false
}
impl Drop for Close {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}

type ProcessTable = HashMap<u32, (u32, String)>;

fn processes() -> Result<ProcessTable, ProbeFailure> {
    let handle = unsafe { CreateToolhelp32Snapshot(2, 0) };
    if handle == (-1_isize as Handle) {
        return Err(ProbeFailure::win32("process_snapshot"));
    }
    let handle = Close(handle);
    let mut entry: ProcessEntry = unsafe { std::mem::zeroed() };
    entry.size = std::mem::size_of::<ProcessEntry>() as u32;
    let mut rows = HashMap::new();
    let mut next = unsafe { Process32FirstW(handle.0, &mut entry) };
    while next != 0 {
        let end = entry
            .name
            .iter()
            .position(|&ch| ch == 0)
            .unwrap_or(entry.name.len());
        rows.insert(
            entry.pid,
            (entry.parent, String::from_utf16_lossy(&entry.name[..end])),
        );
        next = unsafe { Process32NextW(handle.0, &mut entry) };
    }
    const ERROR_NO_MORE_FILES: i32 = 18;
    let failure = ProbeFailure::win32("process_enumeration");
    if failure.system == Some(("win32", ERROR_NO_MORE_FILES)) {
        Ok(rows)
    } else {
        Err(failure)
    }
}

fn desktop_name(name: &str) -> bool {
    name.eq_ignore_ascii_case("ChatGPT.exe") || name.eq_ignore_ascii_case("Codex.exe")
}

fn desktop_parent(pid: u32, rows: &ProcessTable) -> Option<u32> {
    let mut pid = pid;
    let mut root = None;
    for _ in 0..16 {
        let Some((parent, name)) = rows.get(&pid) else {
            break;
        };
        if desktop_name(name) {
            root = Some(pid);
        } else if root.is_some() {
            break;
        }
        if *parent == pid {
            break;
        }
        pid = *parent;
    }
    root
}

fn desktop_candidates(rows: &ProcessTable) -> HashSet<u32> {
    rows.iter()
        .filter_map(|(&pid, (parent, name))| {
            (name.eq_ignore_ascii_case("codex.exe")
                && rows.get(parent).is_some_and(|(_, name)| desktop_name(name)))
            .then(|| desktop_parent(*parent, rows))
            .flatten()
            .filter(|root| *root != pid)
        })
        .collect()
}

fn log_path(local: &Path, family: Option<&OsString>) -> PathBuf {
    let local = family
        .map(|family| local.join("Packages").join(family).join("LocalCache/Local"))
        .unwrap_or_else(|| local.to_owned());
    local.join("Codex/Logs")
}

fn process_source(
    pid: u32,
    local: &Path,
    expected_start: Option<i64>,
) -> Result<Source, ProbeFailure> {
    let handle = Close::open(pid, "desktop_open")?;
    let started_ms = handle.started_ms(pid, "desktop_started")?;
    if expected_start.is_some_and(|expected| expected != started_ms) {
        return Err(ProbeFailure::at("desktop_identity_changed").for_pid(pid));
    }
    let mut name = [0u16; 256];
    let mut length = name.len() as u32;
    let family = match unsafe { GetPackageFamilyName(handle.0, &mut length, name.as_mut_ptr()) } {
        0 => Some(OsString::from_wide(
            &name[..length.saturating_sub(1) as usize],
        )),
        15700 => None, // APPMODEL_ERROR_NO_PACKAGE
        code => {
            return Err(ProbeFailure {
                system: Some(("win32", code)),
                ..ProbeFailure::at("desktop_package").for_pid(pid)
            })
        }
    };
    Ok(Source {
        root: log_path(local, family.as_ref()),
        pid,
        started: started_ms / 1000,
    })
}

pub(super) fn locate(pipe_owner: Option<u32>) -> Result<Source, String> {
    processes()
        .and_then(|rows| locate_in(&rows, pipe_owner))
        .map_err(|failure| failure.to_string())
}

pub(super) fn locate_bound(desktop: DesktopInstance) -> Result<Source, String> {
    let local = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or("local_appdata_missing")?);
    process_source(desktop.pid, &local, Some(desktop.started_ms))
        .map_err(|failure| failure.to_string())
}

static OWNER: AtomicU32 = AtomicU32::new(0);

pub(crate) fn follow_owner(pid: u32) {
    OWNER.store(pid, Ordering::Relaxed);
}

pub(crate) fn app_server() -> Option<(AppServerInstance, Option<PathBuf>)> {
    app_server_for(None)
        .ok()
        .map(|(probe, path)| (probe.instance, path))
}

pub(crate) fn app_server_for(
    previous: Option<AppServerInstance>,
) -> Result<(AppServerProbe, Option<PathBuf>), ProbeFailure> {
    static VERIFIED: Mutex<Option<(AppServerInstance, Option<PathBuf>)>> = Mutex::new(None);
    let verified = VERIFIED.lock().ok().and_then(|cached| cached.clone());
    if let Some((instance, path)) = verified.filter(|(instance, _)| Some(*instance) == previous) {
        if let Some(desktop) = instance.desktop {
            if Close::matches_live_process(desktop.pid, desktop.started_ms)
                && Close::matches_live_process(instance.pid, instance.started_at)
            {
                return Ok((
                    AppServerProbe {
                        instance,
                        exited_desktop: None,
                    },
                    path,
                ));
            }
        }
    }
    let rows = processes()?;
    let read_start = |pid| Close::open(pid, "desktop_open")?.started_ms(pid, "desktop_started");
    let desktop_of = |owner| {
        let source = locate_in(&rows, owner)?;
        let started_ms = read_start(source.pid)?;
        if started_ms / 1000 != source.started {
            return Err(ProbeFailure::at("desktop_identity_changed").for_pid(source.pid));
        }
        Ok(DesktopInstance {
            pid: source.pid,
            started_ms,
        })
    };
    let mut bound = previous.and_then(|instance| instance.desktop);
    // Older checkpoints only recorded the backend process. Bind through that process while it still exists.
    if let Some(old) = previous.filter(|old| old.desktop.is_none() && rows.contains_key(&old.pid)) {
        let process = Close::open(old.pid, "previous_app_server_open")?;
        if process.started_ms(old.pid, "previous_app_server_started")? / 1000 * 1000
            == old.start_second_ms()
            && process.is_app_server(old.pid).unwrap_or(false)
        {
            bound = Some(desktop_of(Some(old.pid))?);
        }
    }
    let (desktop, exited_desktop) =
        activity_desktop(&rows, bound, read_start, || desktop_of(None))?;
    let root_image = std::cell::OnceCell::new();
    let host_image = |pid| {
        Close::open(pid, "desktop_host_open")?
            .executable()
            .ok_or_else(|| ProbeFailure::at("desktop_host_image").for_pid(pid))
    };
    let owned_by_desktop = |parent| {
        if parent == desktop.pid {
            return Ok(true);
        }
        let root = root_image
            .get_or_init(|| host_image(desktop.pid))
            .as_ref()
            .map_err(|error| *error)?;
        let host = host_image(parent)?;
        Ok(host
            .to_string_lossy()
            .eq_ignore_ascii_case(&root.to_string_lossy()))
    };
    let (instance, path) = select_app_server(&rows, desktop, previous, owned_by_desktop, |pid| {
        let process = Close::open(pid, "app_server_open")?;
        if !process.is_app_server(pid)? {
            return Ok(None);
        }
        Ok(Some((
            process.started_ms(pid, "app_server_started")?,
            process.executable(),
        )))
    })
    .map_err(|mut failure| {
        failure.desktop = Some(desktop);
        failure
    })?;
    if let Ok(mut cached) = VERIFIED.lock() {
        *cached = Some((instance, path.clone()));
    }
    Ok((
        AppServerProbe {
            instance,
            exited_desktop,
        },
        path,
    ))
}

fn activity_desktop(
    rows: &ProcessTable,
    bound: Option<DesktopInstance>,
    read_start: impl FnOnce(u32) -> Result<i64, ProbeFailure>,
    find_current: impl FnOnce() -> Result<DesktopInstance, ProbeFailure>,
) -> Result<(DesktopInstance, Option<DesktopInstance>), ProbeFailure> {
    if let Some(old) = bound.filter(|old| rows.contains_key(&old.pid)) {
        if read_start(old.pid)? == old.started_ms {
            return Ok((old, None));
        }
    }
    Ok((find_current()?, bound))
}

pub(crate) fn select_app_server(
    rows: &ProcessTable,
    desktop: DesktopInstance,
    previous: Option<AppServerInstance>,
    owned_by_desktop: impl Fn(u32) -> Result<bool, ProbeFailure>,
    read: impl Fn(u32) -> Result<Option<(i64, Option<PathBuf>)>, ProbeFailure>,
) -> Result<(AppServerInstance, Option<PathBuf>), ProbeFailure> {
    // Millisecond identity was persisted only after the desktop owner was verified.
    if let Some(old) = previous.filter(|old| {
        old.desktop == Some(desktop)
            && old.has_precise_start()
            && rows
                .get(&old.pid)
                .is_some_and(|(_, name)| name.eq_ignore_ascii_case("codex.exe"))
    }) {
        if let Some((started_at, path)) = read(old.pid)? {
            let current = AppServerInstance {
                pid: old.pid,
                started_at,
                desktop: Some(desktop),
            };
            if old.same_process(current) {
                return Ok((current, path));
            }
        }
    }
    let mut servers = Vec::new();
    let mut failure = None;
    for (&pid, (parent, name)) in rows {
        if !name.eq_ignore_ascii_case("codex.exe")
            || pid == desktop.pid
            || desktop_parent(*parent, rows) != Some(desktop.pid)
            || !rows
                .get(&desktop.pid)
                .zip(rows.get(parent))
                .is_some_and(|((_, root), (_, host))| root.eq_ignore_ascii_case(host))
        {
            continue;
        }
        let candidate = owned_by_desktop(*parent).and_then(|owned| match owned {
            true => read(pid),
            _ => Ok(None),
        });
        let cause = match candidate {
            Ok(Some((started_at, executable))) if started_at >= desktop.started_ms => {
                servers.push((
                    AppServerInstance {
                        pid,
                        started_at,
                        desktop: Some(desktop),
                    },
                    executable,
                ));
                continue;
            }
            Ok(Some(_)) => ProbeFailure::at("app_server_predates_desktop").for_pid(pid),
            Ok(None) => continue,
            Err(cause) => cause,
        };
        if failure.as_ref().is_none_or(|(previous, _)| pid < *previous) {
            failure = Some((pid, cause));
        }
    }
    if let Some((_, failure)) = failure {
        return Err(failure);
    }
    if servers.len() > 1 {
        return Err(ProbeFailure::at("app_server_ambiguous"));
    }
    servers
        .pop()
        .ok_or(ProbeFailure::at("app_server_not_found"))
}

fn locate_in(rows: &ProcessTable, pipe_owner: Option<u32>) -> Result<Source, ProbeFailure> {
    let mut own_session = 0;
    if unsafe { ProcessIdToSessionId(std::process::id(), &mut own_session) } == 0 {
        return Err(ProbeFailure::win32("pane_session"));
    }
    let mut candidates = desktop_candidates(rows);
    let mut session_failure = None;
    candidates.retain(|pid| {
        let mut session = 0;
        let known = unsafe { ProcessIdToSessionId(*pid, &mut session) } != 0;
        if !known
            && session_failure
                .as_ref()
                .is_none_or(|(other, _)| pid < other)
        {
            session_failure = Some((*pid, ProbeFailure::win32("desktop_session").for_pid(*pid)));
        }
        known && session == own_session
    });
    let local = PathBuf::from(
        env::var_os("LOCALAPPDATA").ok_or(ProbeFailure::at("local_appdata_missing"))?,
    );
    if let Some(pid) = pipe_owner {
        let pid = desktop_parent(pid, rows)
            .filter(|pid| candidates.contains(pid))
            .ok_or_else(|| {
                session_failure.map_or(
                    ProbeFailure::at("mcp_owner_unresolved").for_pid(pid),
                    |(_, reason)| reason,
                )
            })?;
        return process_source(pid, &local, None);
    }
    static LAST: Mutex<Option<Source>> = Mutex::new(None);
    let mut last = LAST
        .lock()
        .map_err(|_| ProbeFailure::at("desktop_source_lock"))?;
    let mut foreground = 0;
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), &mut foreground);
    }
    let chosen = desktop_parent(OWNER.load(Ordering::Relaxed), rows)
        .filter(|pid| candidates.contains(pid))
        .or_else(|| desktop_parent(foreground, rows).filter(|pid| candidates.contains(pid)))
        .or_else(|| (candidates.len() == 1).then(|| *candidates.iter().next().unwrap()));
    if let Some(pid) = chosen {
        let current = process_source(pid, &local, None)?;
        *last = Some(current.clone());
        return Ok(current);
    }
    if let Some(previous) = last
        .as_ref()
        .filter(|source| candidates.contains(&source.pid))
    {
        if process_source(previous.pid, &local, None)? == *previous {
            return Ok(previous.clone());
        }
        return Err(ProbeFailure::at("desktop_identity_changed").for_pid(previous.pid));
    }
    Err(session_failure.map_or_else(
        || {
            ProbeFailure::at(if candidates.is_empty() {
                "desktop_not_found"
            } else {
                "desktop_ambiguous"
            })
        },
        |(_, reason)| reason,
    ))
}

pub(super) fn pipe_owner(pipe: &File) -> Result<u32, String> {
    let mut pid = 0;
    if unsafe { GetNamedPipeServerProcessId(pipe.as_raw_handle(), &mut pid) } == 0 {
        return Err("无法确定 Codex MCP 管道所属进程".into());
    }
    Ok(pid)
}

pub(super) fn file_identity(file: &File) -> Option<(u32, u64)> {
    // BY_HANDLE_FILE_INFORMATION consists of thirteen DWORDs, including three FILETIMEs.
    let mut info = [0u32; 13];
    (unsafe { GetFileInformationByHandle(file.as_raw_handle(), info.as_mut_ptr()) } != 0)
        .then(|| (info[7], (u64::from(info[11]) << 32) | u64::from(info[12])))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_root_helper_does_not_survive_as_the_app_server_boundary() {
        let mut rows = HashMap::from([
            (10, (1, "ChatGPT.exe".into())),
            (11, (10, "ChatGPT.exe".into())),
            (12, (11, "codex.exe".into())),
            (13, (10, "codex.exe".into())),
            (22, (20, "codex.exe".into())),
            (20, (1, "ChatGPT.exe".into())),
        ]);
        let desktop = DesktopInstance {
            pid: 10,
            started_ms: 100_000,
        };
        let roles = |pid| {
            let (at, args) = match pid {
                12 => (
                    110,
                    vec!["-c", "config", "app-server", "--analytics-default-enabled"],
                ),
                13 => (120, vec!["exec", "app-server"]),
                14 => (130, vec!["app-server"]),
                22 => (140, vec!["app-server"]),
                _ => return Ok(None),
            };
            Ok(app_server_command(args.into_iter()).then_some((at * 1000, None)))
        };
        assert_eq!(
            select_app_server(&rows, desktop, None, |_| Ok(true), roles),
            Ok((
                AppServerInstance {
                    pid: 12,
                    started_at: 110_000,
                    desktop: Some(desktop)
                },
                None
            ))
        );
        rows.remove(&12);
        assert_eq!(
            select_app_server(&rows, desktop, None, |_| Ok(true), roles),
            Err(ProbeFailure::at("app_server_not_found"))
        );
        let unavailable = ProbeFailure {
            system: Some(("win32", 5)),
            ..ProbeFailure::at("app_server_started").for_pid(13)
        };
        assert_eq!(
            select_app_server(&rows, desktop, None, |_| Ok(true), |_| Err(unavailable)),
            Err(unavailable)
        );
        rows.insert(14, (11, "codex.exe".into()));
        assert_eq!(
            select_app_server(&rows, desktop, None, |_| Ok(true), roles),
            Ok((
                AppServerInstance {
                    pid: 14,
                    started_at: 130_000,
                    desktop: Some(desktop)
                },
                None
            ))
        );
    }

    #[test]
    fn app_server_desktop_stays_bound_until_its_process_exits() {
        let old = DesktopInstance {
            pid: 10,
            started_ms: 100_000,
        };
        let other = DesktopInstance {
            pid: 20,
            started_ms: 150_000,
        };
        let mut rows =
            ProcessTable::from([(10, (1, "Codex.exe".into())), (20, (1, "Codex.exe".into()))]);
        let foreground = || Ok(other);
        assert_eq!(
            activity_desktop(&rows, Some(old), |_| Ok(old.started_ms), foreground),
            Ok((old, None))
        );
        let unavailable = ProbeFailure::at("desktop_started").for_pid(old.pid);
        assert_eq!(
            activity_desktop(&rows, Some(old), |_| Err(unavailable), foreground),
            Err(unavailable)
        );
        assert_eq!(
            activity_desktop(&rows, Some(old), |_| Ok(old.started_ms + 1), foreground),
            Ok((other, Some(old)))
        );
        rows.remove(&old.pid);
        assert_eq!(
            activity_desktop(&rows, Some(old), |_| unreachable!(), foreground),
            Ok((other, Some(old)))
        );
    }

    #[test]
    fn an_extra_window_in_the_same_desktop_makes_the_renderer_ambiguous() {
        assert_eq!(single_renderer(&[101]), Some(101));
        assert_eq!(single_renderer(&[101, 102]), None);
        assert_eq!(single_renderer(&[102]), Some(102));
        assert_eq!(single_renderer(&[]), None);
    }

    #[test]
    #[ignore = "reads running Windows process roles without interacting with the desktop"]
    fn live_desktop_app_server_role() {
        let source = locate(None).unwrap();
        let rows = processes().unwrap();
        let mut candidates = Vec::new();
        for (&pid, (parent, name)) in &rows {
            if pid != source.pid
                && name.eq_ignore_ascii_case("codex.exe")
                && desktop_parent(*parent, &rows) == Some(source.pid)
            {
                let process = Close::open(pid, "fixture_process_open").unwrap();
                candidates.push((
                    pid,
                    process.is_app_server(pid).unwrap_or(false),
                    process.started_ms(pid, "fixture_process_started").unwrap(),
                ));
            }
        }
        let selected = app_server().unwrap();
        println!(
            "Codex root {}, candidates {candidates:?}, selected start {}",
            source.pid, selected.0.started_at
        );
        assert!(candidates.iter().any(|(pid, server, started)| *server
            && *pid == selected.0.pid
            && *started == selected.0.started_at));
        let retained = app_server_for(Some(selected.0)).unwrap();
        assert_eq!((retained.0.instance, retained.1), selected);
    }

    #[test]
    fn precise_liveness_rejects_a_reused_process_id() {
        let pid = std::process::id();
        let started = Close::open(pid, "fixture_process_open")
            .unwrap()
            .started_ms(pid, "fixture_process_started")
            .unwrap();
        assert!(Close::matches_live_process(pid, started));
        assert!(!Close::matches_live_process(pid, started - 1));
        assert!(!Close::matches_live_process(0, started));
    }

    #[test]
    fn finds_each_desktop_ancestor_and_uses_its_own_package() {
        let table = HashMap::from([
            (10, (1, "ChatGPT.exe".into())),
            (11, (10, "ChatGPT.exe".into())),
            (12, (11, "codex.exe".into())),
            (20, (1, "Codex.exe".into())),
            (21, (20, "codex.exe".into())),
            (30, (1, "codex.exe".into())),
            (40, (1, "ChatGPT.exe".into())),
        ]);
        assert_eq!(desktop_candidates(&table), HashSet::from([10, 20]));
        assert_eq!(desktop_parent(11, &table), Some(10));
        assert_eq!(desktop_parent(21, &table), Some(20));
        assert_eq!(
            log_path(Path::new("local"), None),
            PathBuf::from("local/Codex/Logs")
        );
        assert_eq!(
            log_path(
                Path::new("local"),
                Some(&OsString::from("OpenAI.Codex_abc"))
            ),
            PathBuf::from("local/Packages/OpenAI.Codex_abc/LocalCache/Local/Codex/Logs")
        );
    }
}
