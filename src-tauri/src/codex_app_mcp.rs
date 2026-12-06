use crate::desktop_logs::{Coverage, Reader, Source};
use serde_json::{json, Value};
#[cfg(any(test, not(windows)))]
use std::io::Read;
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex, OnceLock,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const MAX_FRAME_BYTES: usize = 8 * 1024 * 1024;
const APP_TOOLS_PIPE_PREFIX: &str = "codex-app-tools-";
const LEGACY_PIPE_PREFIX: &str = "codex-browser-use-";
const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(20);
const ACTIVATION_TIMEOUT: Duration = Duration::from_secs(20);
const VERIFY_TIMEOUT: Duration = Duration::from_secs(3);

pub fn read_usage_limits(thread_id: &str) -> Result<Value, String> {
    let source = Source::current()?;
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut last_error = "未发现可用的 Codex 额度 MCP 接口".to_string();
    for path in discover_pipe_paths() {
        if Instant::now() >= deadline {
            break;
        }
        let result = (|| {
            let probe_deadline = deadline.min(Instant::now() + Duration::from_millis(500));
            let mut client = connect_to_source(&path, probe_deadline, &source, |_, pipe| {
                Source::for_pipe(pipe)
            })?;
            let tools = client.request("tools/list", json!({"threadStartKind": "all"}))?;
            let namespace = tool_namespace(&tools, "get_usage_limits")
                .ok_or("当前 Codex 未提供 get_usage_limits")?;
            client.deadline = deadline;
            let result = call_tool(
                &mut client,
                &namespace,
                "get_usage_limits",
                thread_id,
                json!({}),
            )?;
            let text = content_text(&result).ok_or("Codex MCP 未返回额度数据")?;
            serde_json::from_str(&text).map_err(|error| format!("无法解析 Codex MCP 额度：{error}"))
        })();
        match result {
            Ok(result) => return Ok(result),
            Err(error) => last_error = error,
        }
    }
    Err(last_error)
}

static ACTION_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static REQUEST_ID: AtomicU64 = AtomicU64::new(1);

pub fn run_action(
    thread_id: &str,
    action: &str,
    title: Option<&str>,
    enabled: Option<bool>,
    project_id: Option<&str>,
    settle_delay_ms: u64,
) -> Result<(), String> {
    let _guard = ACTION_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "Codex MCP 操作锁已损坏".to_string())?;
    let (tool, arguments) = action_request(thread_id, action, title, enabled, project_id)?;
    let identity = crate::source::snapshot_identity()?;
    let source = Source::current()?;
    let (mut client, namespace) = wait_for_tool(&source, tool, DISCOVERY_TIMEOUT)?;
    if let Err(error) = call_tool(&mut client, &namespace, tool, thread_id, arguments.clone()) {
        if !renderer_activation_required(&error) {
            return Err(error);
        }
        activate_renderer(thread_id, &source)?;
        thread::sleep(Duration::from_millis(settle_delay_ms.clamp(1_000, 5_000)));
        let (mut retry_client, current_namespace) =
            wait_for_tool(&source, tool, DISCOVERY_TIMEOUT)?;
        call_tool(
            &mut retry_client,
            &current_namespace,
            tool,
            thread_id,
            arguments,
        )?;
    }
    verify_action_with(thread_id, action, title, enabled, project_id, || {
        let snapshot = crate::source::scan_catalog(None)?;
        if snapshot.source_identity.as_ref() != Some(&identity) {
            return Err("Codex 数据来源已变化，请重新操作".into());
        }
        Ok(snapshot)
    })
}

pub fn mark_threads_read(
    targets: Vec<crate::source::UnreadVersion>,
) -> Result<Vec<(String, String)>, String> {
    let _guard = ACTION_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "Codex MCP 操作锁已损坏".to_string())?;
    let home = crate::source::codex_home()?;
    let identity = crate::source::snapshot_identity()?;
    let read_unread = || {
        if crate::source::snapshot_identity()? != identity {
            return Err("Codex 数据来源已变化，请重新操作".into());
        }
        crate::source::read_local_unread(&home)
    };
    let unread = read_unread()?;
    let targets: Vec<_> = targets
        .into_iter()
        .filter(|target| unread.contains(&target.thread_id))
        .collect();
    if targets.is_empty() {
        return Ok(Vec::new());
    }

    let source = Source::current()?;
    let tool = "set_thread_read_state";
    let (mut client, namespace) = wait_for_tool(&source, tool, DISCOVERY_TIMEOUT)?;
    send_read_batch(&home, targets, read_unread, |id| {
        client.deadline = Instant::now() + VERIFY_TIMEOUT;
        call_tool(
            &mut client,
            &namespace,
            tool,
            id,
            json!({"threadId":id,"read":true}),
        )
        .map(|_| ())
    })
}

fn send_read_batch(
    home: &std::path::Path,
    targets: Vec<crate::source::UnreadVersion>,
    read_unread: impl Fn() -> Result<std::collections::HashSet<String>, String>,
    mut send: impl FnMut(&str) -> Result<(), String>,
) -> Result<Vec<(String, String)>, String> {
    let mut attempts = Vec::with_capacity(targets.len());
    let mut skipped = Vec::new();
    for target in targets {
        if !read_unread()?.contains(&target.thread_id) {
            continue;
        }
        match crate::source::check_unread_version(home, &target) {
            Ok(()) => {
                // shortcut: Codex only accepts a thread ID; use a compare-and-set call if it adds one.
                let error = send(&target.thread_id).err();
                attempts.push((target.thread_id, error));
            }
            Err(reason) => skipped.push((target.thread_id, reason)),
        }
    }
    skipped.extend(confirm_threads_read(attempts, read_unread)?);
    Ok(skipped)
}

fn confirm_threads_read(
    mut attempts: Vec<(String, Option<String>)>,
    read_unread: impl Fn() -> Result<std::collections::HashSet<String>, String>,
) -> Result<Vec<(String, String)>, String> {
    let deadline = Instant::now() + VERIFY_TIMEOUT;
    loop {
        let unread = read_unread()?;
        attempts.retain(|(id, _)| unread.contains(id));
        if attempts.is_empty()
            || Instant::now() >= deadline
            || attempts.iter().all(|(_, error)| error.is_some())
        {
            return Ok(attempts
                .into_iter()
                .map(|(id, error)| (id, error.unwrap_or_else(|| "Codex 回读仍为待查看".into())))
                .collect());
        }
        thread::sleep(Duration::from_millis(150));
    }
}

pub fn run_project_pin(
    project_id: &str,
    enabled: bool,
    settle_delay_ms: u64,
) -> Result<(), String> {
    let _guard = ACTION_LOCK
        .get_or_init(|| Mutex::new(()))
        .lock()
        .map_err(|_| "Codex MCP 操作锁已损坏".to_string())?;
    let context_thread = crate::source::scan_catalog(None)?
        .chats
        .first()
        .map(|chat| chat.id.clone())
        .ok_or_else(|| "没有可用于调用 Codex MCP 的对话".to_string())?;
    let tool = "move_project_to_sidebar_section";
    let arguments =
        json!({"projectId": project_id, "sectionId": if enabled { Some("pinned") } else { None }});
    let source = Source::current()?;
    let (mut client, namespace) = wait_for_tool(&source, tool, DISCOVERY_TIMEOUT)?;
    if let Err(error) = call_tool(
        &mut client,
        &namespace,
        tool,
        &context_thread,
        arguments.clone(),
    ) {
        if !renderer_activation_required(&error) {
            return Err(error);
        }
        activate_renderer(&context_thread, &source)?;
        thread::sleep(Duration::from_millis(settle_delay_ms.clamp(1_000, 5_000)));
        let (mut retry_client, current_namespace) =
            wait_for_tool(&source, tool, DISCOVERY_TIMEOUT)?;
        call_tool(
            &mut retry_client,
            &current_namespace,
            tool,
            &context_thread,
            arguments,
        )?;
    }
    verify_project_pin_with(project_id, enabled, || crate::source::scan_catalog(None))
}

pub(crate) fn verify_project_pin_with(
    project_id: &str,
    enabled: bool,
    mut read: impl FnMut() -> Result<crate::source::SourceSnapshot, String>,
) -> Result<(), String> {
    let deadline = Instant::now() + VERIFY_TIMEOUT;
    loop {
        if read()?
            .projects
            .iter()
            .any(|project| project.id == project_id && project.codex_pinned == enabled)
        {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err("Codex MCP 已返回成功，但重新读取后状态尚未更新".into());
        }
        thread::sleep(Duration::from_millis(250));
    }
}

fn renderer_activation_required(error: &str) -> bool {
    error.contains("-32000") || error.to_ascii_lowercase().contains("renderer")
}

fn action_request(
    thread_id: &str,
    action: &str,
    title: Option<&str>,
    enabled: Option<bool>,
    project_id: Option<&str>,
) -> Result<(&'static str, Value), String> {
    match action {
        "rename" => {
            let title = title
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .ok_or_else(|| "新对话标题不能为空".to_string())?;
            if title.chars().count() > 256 {
                return Err("新对话标题不能超过 256 个字符".into());
            }
            Ok((
                "set_thread_title",
                json!({"threadId": thread_id, "title": title}),
            ))
        }
        "pin" => Ok((
            "move_thread_to_sidebar_section",
            json!({"threadId": thread_id, "sectionId": if enabled == Some(true) { Some("pinned") } else { None }}),
        )),
        "archive" => Ok((
            "set_thread_archived",
            json!({"threadId": thread_id, "archived": enabled.unwrap_or(true)}),
        )),
        "delete" => Ok((
            "delete_thread",
            json!({"threadId":thread_id,"source":"codex"}),
        )),
        "move-project" => {
            if project_id.is_some_and(|id| id.trim().is_empty() || id.len() > 4096) {
                return Err("项目 ID 无效".into());
            }
            Ok((
                "move_thread_to_project",
                json!({"threadId":thread_id,"projectId":project_id,"source":"codex"}),
            ))
        }
        _ => Err(format!("不支持的 Codex 操作：{action}")),
    }
}

fn open_thread(thread_id: &str) -> Result<(), String> {
    crate::open_uri(&format!("codex://threads/{thread_id}"))
}

fn wait_for_tool(
    source: &Source,
    tool: &str,
    timeout: Duration,
) -> Result<(RpcClient, String), String> {
    let deadline = Instant::now() + timeout;
    let mut saw_pipe = false;
    let mut last_error = None;
    loop {
        let paths = discover_pipe_paths();
        saw_pipe |= !paths.is_empty();
        match probe_tool(paths, source, tool, deadline, |_, pipe| {
            Source::for_pipe(pipe)
        }) {
            Ok((mut client, namespace)) => {
                client.deadline = Instant::now() + DISCOVERY_TIMEOUT;
                return Ok((client, namespace));
            }
            Err(Some(error)) => last_error = Some(error),
            Err(None) => {}
        }
        if Instant::now() >= deadline {
            return Err(last_error.unwrap_or_else(|| {
                if saw_pipe {
                    format!("未发现属于目标 Codex 实例的 MCP 工具：{tool}")
                } else {
                    "未发现 Codex App Tools MCP 管道；请确认 Codex 桌面版正在运行".into()
                }
            }));
        }
        thread::sleep(Duration::from_millis(400));
    }
}

fn discover_pipe_paths() -> Vec<String> {
    let Ok(entries) = fs::read_dir(r"\\.\pipe\") else {
        return Vec::new();
    };
    ordered_pipe_paths(
        entries
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned()),
    )
}

fn ordered_pipe_paths(names: impl Iterator<Item = String>) -> Vec<String> {
    let mut paths: Vec<_> = names
        .filter(|name| {
            name.starts_with(APP_TOOLS_PIPE_PREFIX) || name.starts_with(LEGACY_PIPE_PREFIX)
        })
        .filter_map(|name| parse_pipe_path(&name))
        .collect();
    paths.sort_by_key(|path| {
        (
            !path.starts_with(&format!(r"\\.\pipe\{APP_TOOLS_PIPE_PREFIX}")),
            path.clone(),
        )
    });
    paths
}

fn parse_pipe_path(command_line: &str) -> Option<String> {
    let start = [APP_TOOLS_PIPE_PREFIX, LEGACY_PIPE_PREFIX]
        .iter()
        .find_map(|marker| command_line.rfind(marker))?;
    let name: String = command_line[start..]
        .chars()
        .take_while(|ch| ch.is_ascii_alphanumeric() || *ch == '-')
        .collect();
    (!name.is_empty()).then(|| format!(r"\\.\pipe\{name}"))
}

fn connect_to_source(
    path: &str,
    deadline: Instant,
    source: &Source,
    identify: impl Fn(&str, &File) -> Result<Source, String>,
) -> Result<RpcClient, String> {
    let client = RpcClient::connect_until(path, deadline)?;
    if identify(path, &client.pipe)? != *source {
        return Err("MCP 管道属于另一 Codex 桌面实例".into());
    }
    Ok(client)
}

fn probe_tool(
    paths: Vec<String>,
    source: &Source,
    tool: &str,
    deadline: Instant,
    identify: impl Fn(&str, &File) -> Result<Source, String>,
) -> Result<(RpcClient, String), Option<String>> {
    let mut last_error = None;
    for path in paths {
        if Instant::now() >= deadline {
            break;
        }
        let result = (|| {
            let mut client = connect_to_source(&path, deadline, source, &identify)?;
            let catalog = client.request("tools/list", json!({"threadStartKind":"all"}))?;
            let namespace = tool_namespace(&catalog, tool)
                .ok_or_else(|| format!("当前 Codex 未提供 MCP 工具：{tool}"))?;
            Ok((client, namespace))
        })();
        match result {
            Ok(found) => return Ok(found),
            Err(error) => last_error = Some(error),
        }
    }
    Err(last_error)
}

fn tool_namespace(result: &Value, required: &str) -> Option<String> {
    result
        .get("tools")
        .and_then(Value::as_array)
        .and_then(|tools| {
            tools
                .iter()
                .find(|tool| tool.get("name").and_then(Value::as_str) == Some(required))
        })
        .and_then(|tool| tool.get("namespace").and_then(Value::as_str))
        .map(str::to_string)
}

fn call_tool(
    client: &mut RpcClient,
    namespace: &str,
    tool: &str,
    thread_id: &str,
    arguments: Value,
) -> Result<Value, String> {
    let suffix = request_suffix();
    let result = client.request(
        "tools/call",
        json!({
            "arguments": arguments,
            "callerSource": "codex",
            "callId": format!("CodexChatPane-{suffix}"),
            "namespace": namespace,
            "threadId": thread_id,
            "tool": tool,
            "turnId": format!("CodexChatPane-turn-{suffix}")
        }),
    )?;
    if result.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(
            content_text(&result).unwrap_or_else(|| format!("Codex MCP 工具 {tool} 执行失败"))
        );
    }
    Ok(result)
}

#[cfg(test)]
fn verify_action(
    thread_id: &str,
    action: &str,
    title: Option<&str>,
    enabled: Option<bool>,
    project_id: Option<&str>,
) -> Result<(), String> {
    verify_action_with(thread_id, action, title, enabled, project_id, || {
        crate::source::scan_catalog(None)
    })
}

pub(crate) fn verify_action_with(
    thread_id: &str,
    action: &str,
    title: Option<&str>,
    enabled: Option<bool>,
    project_id: Option<&str>,
    mut read: impl FnMut() -> Result<crate::source::SourceSnapshot, String>,
) -> Result<(), String> {
    let deadline = Instant::now() + VERIFY_TIMEOUT;
    loop {
        if let Ok(snapshot) = read() {
            if action == "delete"
                && snapshot.state == "Ready"
                && !snapshot.chats.iter().any(|chat| chat.id == thread_id)
            {
                return Ok(());
            }
            if let Some(chat) = snapshot.chats.iter().find(|chat| chat.id == thread_id) {
                let verified = match action {
                    "rename" => title == Some(chat.title.as_str()),
                    "pin" => enabled == Some(chat.codex_pinned),
                    "archive" => enabled == Some(chat.archived),
                    "move-project" => {
                        chat.project_membership.as_deref()
                            == Some(project_id.unwrap_or("synthetic:uncategorized"))
                    }
                    _ => false,
                };
                if verified {
                    return Ok(());
                }
            }
        }
        if Instant::now() >= deadline {
            return Err("Codex MCP 已返回成功，但重新读取后状态尚未更新".into());
        }
        thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(test)]
fn action_verified(
    snapshot: &Value,
    thread_id: &str,
    action: &str,
    title: Option<&str>,
    enabled: Option<bool>,
) -> bool {
    let threads = snapshot
        .get("threads")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let pinned = snapshot
        .get("pinnedThreads")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let matches = |row: &&Value| row.get("id").and_then(Value::as_str) == Some(thread_id);
    match action {
        "rename" => {
            threads
                .iter()
                .chain(&pinned)
                .find(matches)
                .and_then(|row| row.get("title").and_then(Value::as_str))
                == title
        }
        "pin" if enabled == Some(true) => pinned.iter().any(|row| matches(&row)),
        "pin" => !pinned.iter().any(|row| matches(&row)) && threads.iter().any(|row| matches(&row)),
        "archive" => {
            threads.iter().any(|row| matches(&row)) || pinned.iter().any(|row| matches(&row))
        }
        _ => false,
    }
}

fn content_text(result: &Value) -> Option<String> {
    result
        .get("contentItems")?
        .as_array()?
        .iter()
        .filter_map(|item| item.get("text").and_then(Value::as_str))
        .next()
        .map(str::to_string)
}

fn request_suffix() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let id = REQUEST_ID.fetch_add(1, Ordering::Relaxed);
    format!("{now}-{id}")
}

struct RpcClient {
    pipe: File,
    deadline: Instant,
}

impl RpcClient {
    fn connect_until(path: &str, deadline: Instant) -> Result<Self, String> {
        let pipe = OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)
            .map_err(|error| format!("无法连接 Codex MCP 管道：{error}"))?;
        #[cfg(windows)]
        {
            use std::os::windows::io::{AsRawHandle, RawHandle};
            #[link(name = "kernel32")]
            extern "system" {
                fn SetNamedPipeHandleState(
                    pipe: RawHandle,
                    mode: *const u32,
                    count: *const u32,
                    timeout: *const u32,
                ) -> i32;
            }
            let mode = 1; // PIPE_NOWAIT: reads and writes must not block past the deadline.
            if unsafe {
                SetNamedPipeHandleState(
                    pipe.as_raw_handle(),
                    &mode,
                    std::ptr::null(),
                    std::ptr::null(),
                )
            } == 0
            {
                return Err(format!(
                    "无法设置 Codex MCP 管道超时模式：{}",
                    std::io::Error::last_os_error()
                ));
            }
        }
        Ok(Self { pipe, deadline })
    }

    fn read_exact(&mut self, mut buffer: &mut [u8]) -> Result<(), String> {
        while !buffer.is_empty() {
            let remaining = self.deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err("Codex MCP 请求超时".into());
            }
            #[cfg(windows)]
            let result = {
                use std::os::windows::io::{AsRawHandle, RawHandle};
                #[link(name = "kernel32")]
                extern "system" {
                    fn ReadFile(
                        pipe: RawHandle,
                        buffer: *mut u8,
                        size: u32,
                        read: *mut u32,
                        overlapped: *mut std::ffi::c_void,
                    ) -> i32;
                }
                let mut read = 0;
                // std::fs::File maps ERROR_NO_DATA to EOF; preserve it for PIPE_NOWAIT.
                if unsafe {
                    ReadFile(
                        self.pipe.as_raw_handle(),
                        buffer.as_mut_ptr(),
                        buffer.len() as u32,
                        &mut read,
                        std::ptr::null_mut(),
                    )
                } == 0
                {
                    Err(std::io::Error::last_os_error())
                } else {
                    Ok(read as usize)
                }
            };
            #[cfg(not(windows))]
            let result = self.pipe.read(buffer);
            match result {
                Ok(0) => return Err("Codex MCP 管道已断开".into()),
                Ok(count) => buffer = &mut buffer[count..],
                Err(error)
                    if error.raw_os_error() == Some(232) // ERROR_NO_DATA in PIPE_NOWAIT mode
                    || error.kind() == std::io::ErrorKind::WouldBlock =>
                {
                    thread::sleep(remaining.min(Duration::from_millis(10)));
                }
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) => return Err(format!("Codex MCP 管道读取失败：{error}")),
            }
        }
        Ok(())
    }

    fn request(&mut self, method: &str, params: Value) -> Result<Value, String> {
        if Instant::now() >= self.deadline {
            return Err("Codex MCP 请求超时".into());
        }
        let id = REQUEST_ID.fetch_add(1, Ordering::Relaxed);
        let payload = serde_json::to_vec(
            &json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}),
        )
        .map_err(|error| error.to_string())?;
        if payload.len() > MAX_FRAME_BYTES {
            return Err("Codex MCP 请求过大".into());
        }
        self.pipe
            .write_all(&(payload.len() as u32).to_le_bytes())
            .map_err(|error| error.to_string())?;
        self.pipe
            .write_all(&payload)
            .map_err(|error| error.to_string())?;

        loop {
            let mut header = [0_u8; 4];
            self.read_exact(&mut header)?;
            let length = u32::from_le_bytes(header) as usize;
            if length > MAX_FRAME_BYTES {
                return Err("Codex MCP 响应过大".into());
            }
            let mut frame = vec![0_u8; length];
            self.read_exact(&mut frame)?;
            let response: Value = serde_json::from_slice(&frame)
                .map_err(|error| format!("Codex MCP 响应无效：{error}"))?;
            if response.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if let Some(error) = response.get("error") {
                let code = error
                    .get("code")
                    .and_then(Value::as_i64)
                    .unwrap_or_default();
                let message = error
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("Codex App Tool 请求失败");
                return Err(format!("Codex MCP {code}: {message}"));
            }
            return response
                .get("result")
                .cloned()
                .ok_or_else(|| "Codex MCP 响应缺少 result".into());
        }
    }
}

fn activate_renderer(thread_id: &str, source: &Source) -> Result<(), String> {
    let mut reader =
        Reader::baseline(source).map_err(|error| format!("无法读取 Codex 桌面日志：{error}"))?;
    let mut expected = source.renderer_window();
    let since = time::OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000;
    open_thread(thread_id)?;
    wait_for_active_renderer(
        source,
        &mut reader,
        thread_id,
        since,
        ACTIVATION_TIMEOUT,
        || {
            if source.renderer_window() != expected {
                expected = None;
            }
            expected.is_some_and(|window| source.renderer_focused(window))
        },
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RendererState {
    Inactive,
    ForegroundRequired,
    Focused,
}

fn renderer_event(line: &str, thread_id: &str, since: i128) -> Option<(i128, RendererState)> {
    use time::{format_description::well_known::Rfc3339, OffsetDateTime};
    if !line.contains("thread_stream_view_activity_changed") {
        return None;
    }
    let mut fields = line.split_ascii_whitespace();
    let at = OffsetDateTime::parse(fields.next()?, &Rfc3339)
        .ok()?
        .unix_timestamp_nanos()
        / 1_000_000;
    if at < since {
        return None;
    }
    let (mut active, mut matched, mut focused, mut visible) = (None, false, None, None);
    for field in fields {
        if let Some(value) = field.strip_prefix("active=") {
            active = Some(value == "true");
        }
        matched |= field.strip_prefix("conversationId=") == Some(thread_id);
        if let Some(value) = field.strip_prefix("rendererWindowFocused=") {
            focused = Some(value == "true");
        }
        if let Some(value) = field.strip_prefix("rendererWindowVisible=") {
            visible = Some(value == "true");
        }
    }
    if !matched {
        return None;
    }
    let state = match (active?, focused, visible) {
        (false, _, _) | (_, Some(false), _) | (_, _, Some(false)) => RendererState::Inactive,
        (_, Some(true), Some(true)) => RendererState::Focused,
        // Modern app-server records omit window flags. Confirm them through Win32.
        _ => RendererState::ForegroundRequired,
    };
    Some((at, state))
}

fn wait_for_active_renderer(
    source: &Source,
    reader: &mut Reader,
    thread_id: &str,
    since: i128,
    timeout: Duration,
    mut foreground: impl FnMut() -> bool,
) -> Result<(), String> {
    let deadline = Instant::now() + timeout;
    let mut newest = None;
    loop {
        let coverage = reader.read(source, false, |line| {
            if let Some(event) = renderer_event(line, thread_id, since) {
                if newest.is_none_or(|(at, _)| event.0 >= at) {
                    newest = Some(event);
                }
            }
        });
        let target_is_foreground = foreground();
        match newest.map(|(_, state)| state) {
            Some(RendererState::Focused) => return Ok(()),
            Some(RendererState::ForegroundRequired) if target_is_foreground => return Ok(()),
            _ => {}
        }
        if Instant::now() >= deadline {
            if newest.is_some_and(|(_, state)| state == RendererState::ForegroundRequired) {
                return Err("目标对话有活动，但无法确认对应的 Codex 窗口位于前台".into());
            }
            return Err(match coverage {
                Coverage::Complete => {
                    "Codex 已打开，但未检测到目标对话的 active/focused/visible 日志信号"
                }
                Coverage::Partial => {
                    "Codex 已打开，但桌面日志只覆盖部分记录，无法确认目标对话已激活"
                }
                Coverage::Unavailable => "Codex 已打开，但桌面日志不可读，无法确认目标对话已激活",
            }
            .into());
        }
        thread::sleep(Duration::from_millis(200));
    }
}

#[cfg(test)]
mod tests {
    use super::{
        action_request, action_verified, parse_pipe_path, renderer_activation_required,
        tool_namespace,
    };
    use serde_json::json;

    #[test]
    fn renderer_confirmation_requires_fresh_timestamp_and_exact_thread() {
        use super::{renderer_event, RendererState};
        use time::OffsetDateTime;
        let at = OffsetDateTime::now_utc();
        let since = at.unix_timestamp_nanos() / 1_000_000;
        let line=format!("{} info thread_stream_view_activity_changed active=true conversationId=abc rendererWindowFocused=true rendererWindowVisible=true",at.format(&time::format_description::well_known::Rfc3339).unwrap());
        assert_eq!(
            renderer_event(&line, "abc", since),
            Some((since, RendererState::Focused))
        );
        assert_eq!(renderer_event(&line, "ab", since), None);
        assert_eq!(renderer_event(&line, "abc", since + 1), None);
        assert_eq!(
            renderer_event(&line.replace("Visible=true", "Visible=false"), "abc", since),
            Some((since, RendererState::Inactive))
        );
        let modern = line.split(" rendererWindowFocused=").next().unwrap();
        assert_eq!(
            renderer_event(modern, "abc", since),
            Some((since, RendererState::ForegroundRequired))
        );
    }

    #[test]
    fn activation_wait_uses_followed_log_and_requires_native_focus_for_modern_records() {
        use super::*;
        let root = tempfile::tempdir().unwrap();
        let now = time::OffsetDateTime::now_utc();
        let since = now.unix_timestamp_nanos() / 1_000_000;
        let day = root.path().join(format!(
            "{:04}/{:02}/{:02}",
            now.year(),
            now.month() as u8,
            now.day()
        ));
        fs::create_dir_all(&day).unwrap();
        let path = day.join("codex-desktop-00000000-0000-0000-0000-000000000001-1-0.log");
        fs::write(&path, "baseline\n").unwrap();
        let source = Source::fixture(root.path(), now.unix_timestamp() - 1);
        let reader = Reader::baseline(&source).unwrap();
        let mut without_focus = Reader::baseline(&source).unwrap();
        let mut with_focus = reader;
        let stamp = now
            .format(&time::format_description::well_known::Rfc3339)
            .unwrap();
        let mut file = OpenOptions::new().append(true).open(path).unwrap();
        write!(
            file,
            "{stamp} info thread_stream_view_activity_changed active=true conversationId=abc"
        )
        .unwrap();
        assert!(wait_for_active_renderer(
            &source,
            &mut with_focus,
            "abc",
            since,
            Duration::ZERO,
            || true
        )
        .is_err());
        writeln!(file, " historyAttached=true resumeState=resumed").unwrap();
        assert!(wait_for_active_renderer(
            &source,
            &mut without_focus,
            "abc",
            since,
            Duration::ZERO,
            || false
        )
        .is_err());
        assert!(wait_for_active_renderer(
            &source,
            &mut with_focus,
            "abc",
            since,
            Duration::ZERO,
            || true
        )
        .is_ok());
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "opens and closes the running desktop's MCP pipe without a request"]
    fn live_renderer_log_peer() {
        use super::*;
        let source = discover_pipe_paths()
            .into_iter()
            .find_map(|path| {
                RpcClient::connect_until(&path, Instant::now() + Duration::from_millis(600))
                    .ok()
                    .and_then(|client| Source::for_pipe(&client.pipe).ok())
            })
            .expect("desktop MCP pipe must have an identifiable owner");
        println!("MCP renderer log source: {source:?}");
        Reader::baseline(&source).unwrap();
    }

    #[test]
    fn bulk_read_checks_saved_results_and_leaves_other_unread_untouched() {
        let home = std::env::temp_dir().join(format!("pane-bulk-read-{}", super::request_suffix()));
        std::fs::create_dir(&home).unwrap();
        let path = home.join(".codex-global-state.sqlite");
        let db = rusqlite::Connection::open(path).unwrap();
        db.execute_batch("CREATE TABLE settings(scope TEXT, key TEXT, value TEXT)")
            .unwrap();
        let saved =
            json!({"version":1,"unreadByIdentity":{"fixture":{"local":["denied","later"]}}});
        db.execute(
            "INSERT INTO settings VALUES ('global','electron-thread-read-state-v1', ?1)",
            [saved.to_string()],
        )
        .unwrap();
        drop(db);
        let unread = || crate::source::read_local_unread(&home);
        let failures = super::confirm_threads_read(
            vec![
                ("saved".into(), None),
                ("denied".into(), Some("permission denied".into())),
            ],
            unread,
        )
        .unwrap();
        assert_eq!(
            failures,
            vec![("denied".into(), "permission denied".into())]
        );
        assert_eq!(
            unread().unwrap(),
            ["denied".to_owned(), "later".to_owned()]
                .into_iter()
                .collect()
        );
    }

    #[test]
    fn bulk_read_checks_each_original_turn_just_before_sending() {
        let temp = tempfile::tempdir().unwrap();
        let home = temp.path();
        let catalog = rusqlite::Connection::open(home.join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT PRIMARY KEY,archived INTEGER,rollout_path TEXT);
            INSERT INTO threads VALUES('first',0,''),('stale',0,''),('queued',0,''),('trailing',0,'');").unwrap();
        let history = rusqlite::Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        history.execute_batch("CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,duration_ms INTEGER,first_user_item_id TEXT);
            CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,created_at_ms INTEGER);
            INSERT INTO thread_turns VALUES('first','old',1,'completed',100,110,10000,'u'),
              ('stale','old',1,'completed',100,110,10000,'u'),('stale','new',2,'completed',120,130,10000,'u'),
              ('queued','old',1,'completed',100,110,10000,'u'),('trailing','old',1,'completed',100,110,10000,'u');").unwrap();
        let log = home.join("trailing.jsonl");
        std::fs::write(&log, concat!(
            "{\"timestamp\":\"2026-12-06T04:00:00Z\",\"type\":\"session_meta\",\"payload\":{\"id\":\"trailing\"}}\n",
            "{\"timestamp\":\"2026-12-06T04:00:00Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\",\"turn_id\":\"new\",\"started_at\":1796529600}}\n",
        )).unwrap();
        catalog
            .execute(
                "UPDATE threads SET rollout_path=?1 WHERE id='trailing'",
                [log.to_str().unwrap()],
            )
            .unwrap();
        let ids = ["stale", "first", "queued", "trailing"];
        let unread = std::cell::RefCell::new(
            ids.into_iter()
                .map(str::to_owned)
                .collect::<std::collections::HashSet<_>>(),
        );
        let captured = ids
            .into_iter()
            .map(|id| crate::source::UnreadVersion {
                thread_id: id.into(),
                turn_id: Some("old".into()),
                turn_ended_at: Some(110_000),
            })
            .collect();
        let mut calls = Vec::new();
        let failed = super::send_read_batch(home, captured, || Ok(unread.borrow().clone()), |id| {
            calls.push(id.to_owned());
            history.execute_batch("INSERT INTO thread_turns VALUES('queued','new',2,'completed',140,150,10000,'u');").unwrap();
            unread.borrow_mut().remove(id);
            Ok(())
        }).unwrap();
        assert_eq!(calls, ["first"]);
        assert_eq!(
            failed.into_iter().map(|(id, _)| id).collect::<Vec<_>>(),
            ["stale", "queued", "trailing"]
        );
        assert_eq!(
            unread.into_inner(),
            ["stale", "queued", "trailing"]
                .into_iter()
                .map(str::to_owned)
                .collect()
        );
    }

    #[cfg(windows)]
    #[test]
    fn initial_probe_and_retry_skip_a_different_desktop_pipe_before_any_rpc() {
        use super::*;
        use std::{
            os::windows::io::{AsRawHandle, FromRawHandle, RawHandle},
            path::Path,
        };
        #[link(name = "kernel32")]
        extern "system" {
            fn CreateNamedPipeW(
                name: *const u16,
                access: u32,
                mode: u32,
                instances: u32,
                out_size: u32,
                in_size: u32,
                timeout: u32,
                security: *const std::ffi::c_void,
            ) -> RawHandle;
            fn ConnectNamedPipe(pipe: RawHandle, overlapped: *mut std::ffi::c_void) -> i32;
        }
        fn serve(path: &str, expected: bool) -> thread::JoinHandle<Vec<String>> {
            let name: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
            let handle = unsafe {
                CreateNamedPipeW(name.as_ptr(), 3, 0, 1, 65_536, 65_536, 0, std::ptr::null())
            };
            assert_ne!(handle as isize, -1);
            let mut pipe = unsafe { File::from_raw_handle(handle) };
            thread::spawn(move || {
                let connected =
                    unsafe { ConnectNamedPipe(pipe.as_raw_handle(), std::ptr::null_mut()) };
                let mut methods = Vec::new();
                if connected == 0 {
                    let error = std::io::Error::last_os_error();
                    // Rejected clients can disconnect before the server accepts the pipe.
                    if !expected && error.raw_os_error() == Some(232) {
                        return methods;
                    }
                    assert_eq!(error.raw_os_error(), Some(535), "{error}");
                }
                for _ in 0..2 {
                    let mut header = [0; 4];
                    if pipe.read_exact(&mut header).is_err() {
                        break;
                    }
                    let mut body = vec![0; u32::from_le_bytes(header) as usize];
                    pipe.read_exact(&mut body).unwrap();
                    let request: Value = serde_json::from_slice(&body).unwrap();
                    let method = request["method"].as_str().unwrap();
                    methods.push(method.to_owned());
                    let result = if method == "tools/list" {
                        json!({"tools":[{"name":"get_usage_limits","namespace":"fake"}]})
                    } else {
                        json!({"success":true})
                    };
                    let reply =
                        serde_json::to_vec(&json!({"id":request["id"],"result":result})).unwrap();
                    pipe.write_all(&(reply.len() as u32).to_le_bytes()).unwrap();
                    pipe.write_all(&reply).unwrap();
                }
                if expected {
                    thread::sleep(Duration::from_millis(50));
                }
                methods
            })
        }
        let intended = Source::fixture(Path::new("A"), 10);
        let other = Source::fixture(Path::new("B"), 11);
        for known in [true, true, false] {
            let id = request_suffix();
            let wrong = format!(r"\\.\pipe\CodexChatPane-review-B-{id}");
            let right = format!(r"\\.\pipe\CodexChatPane-review-A-{id}");
            let b = serve(&wrong, false);
            let a = serve(&right, known);
            let result = probe_tool(
                vec![wrong, right.clone()],
                &intended,
                "get_usage_limits",
                Instant::now() + Duration::from_secs(3),
                |path, _| {
                    if !known {
                        return Err("unknown peer".into());
                    }
                    Ok(if path == right {
                        intended.clone()
                    } else {
                        other.clone()
                    })
                },
            );
            if known {
                let (mut client, namespace) = result.unwrap();
                call_tool(
                    &mut client,
                    &namespace,
                    "get_usage_limits",
                    "fixture",
                    json!({}),
                )
                .unwrap();
            } else {
                assert!(result.is_err());
            }
            assert!(b.join().unwrap().is_empty());
            assert_eq!(
                a.join().unwrap(),
                if known {
                    vec!["tools/list", "tools/call"]
                } else {
                    vec![]
                }
            );
        }
    }

    #[cfg(windows)]
    #[test]
    fn pipe_calls_include_caller_source_and_bound_stalled_or_invalid_replies() {
        use super::*;
        use std::os::windows::io::{AsRawHandle, FromRawHandle, RawHandle};
        #[link(name = "kernel32")]
        extern "system" {
            fn CreateNamedPipeW(
                name: *const u16,
                access: u32,
                mode: u32,
                instances: u32,
                out_size: u32,
                in_size: u32,
                timeout: u32,
                security: *const std::ffi::c_void,
            ) -> RawHandle;
            fn ConnectNamedPipe(pipe: RawHandle, overlapped: *mut std::ffi::c_void) -> i32;
        }
        for mode in ["reply", "stall", "invalid", "disconnect"] {
            let path = format!(
                r"\\.\pipe\CodexChatPane-test-{}-{}",
                std::process::id(),
                request_suffix()
            );
            let name: Vec<u16> = path.encode_utf16().chain(Some(0)).collect();
            let handle = unsafe {
                CreateNamedPipeW(name.as_ptr(), 3, 0, 1, 65536, 65536, 0, std::ptr::null())
            };
            assert_ne!(handle as isize, -1);
            let mut pipe = unsafe { File::from_raw_handle(handle) };
            let server = thread::spawn(move || {
                let connected =
                    unsafe { ConnectNamedPipe(pipe.as_raw_handle(), std::ptr::null_mut()) };
                assert!(
                    connected != 0 || std::io::Error::last_os_error().raw_os_error() == Some(535)
                );
                let mut header = [0; 4];
                pipe.read_exact(&mut header).unwrap();
                let mut body = vec![0; u32::from_le_bytes(header) as usize];
                pipe.read_exact(&mut body).unwrap();
                let request: Value = serde_json::from_slice(&body).unwrap();
                assert_eq!(request["params"]["callerSource"], "codex");
                assert_eq!(request["params"]["tool"], "get_usage_limits");
                if mode == "stall" {
                    thread::sleep(Duration::from_millis(350));
                    return;
                }
                if mode == "disconnect" {
                    return;
                }
                let response = if mode == "invalid" {
                    b"invalid JSON".to_vec()
                } else {
                    serde_json::to_vec(&json!({"id":request["id"], "result":{"success":true,"contentItems":[{"text":"{}"}]}})).unwrap()
                };
                let header = (response.len() as u32).to_le_bytes();
                pipe.write_all(&header[..2]).unwrap();
                thread::sleep(Duration::from_millis(10));
                pipe.write_all(&header[2..]).unwrap();
                pipe.write_all(&response).unwrap();
                // Keep the server handle alive until the client has consumed the reply.
                thread::sleep(Duration::from_millis(100));
            });
            let started = Instant::now();
            let timeout = if mode == "stall" {
                Duration::from_millis(100)
            } else {
                Duration::from_secs(2)
            };
            let mut client = RpcClient::connect_until(&path, started + timeout).unwrap();
            let result = call_tool(
                &mut client,
                "codex_app",
                "get_usage_limits",
                "test-context",
                json!({}),
            );
            match mode {
                "reply" => assert!(result.is_ok(), "{result:?}"),
                "stall" => {
                    assert!(result.unwrap_err().contains("超时"));
                    assert!(started.elapsed() < Duration::from_millis(300));
                }
                "invalid" => assert!(result.unwrap_err().contains("响应无效")),
                _ => assert!(result.is_err()),
            }
            drop(client);
            server.join().unwrap();
        }
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "requires a running Codex Desktop and CODEX_THREAD_ID"]
    fn reads_live_usage_limits_over_mcp() {
        let id = std::env::var("CODEX_PANE_VERIFY_THREAD")
            .or_else(|_| std::env::var("CODEX_THREAD_ID"))
            .unwrap();
        let value = super::read_usage_limits(&id).unwrap();
        assert!(
            value["rateLimitsByLimitId"]["codex"]["primary"].is_object()
                || value["rateLimits"]["primary"].is_object()
        );
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "reads the live Codex Desktop tool catalog without changing chats"]
    fn live_app_tool_catalog_matches_action_arguments() {
        let source = super::Source::current().unwrap();
        let (mut client, _) =
            super::wait_for_tool(&source, "get_usage_limits", super::DISCOVERY_TIMEOUT).unwrap();
        let catalog = client
            .request("tools/list", json!({"threadStartKind":"all"}))
            .unwrap();
        let tools = catalog["tools"].as_array().unwrap();
        let mut cases = vec![
            ("get_usage_limits", json!({})),
            (
                "set_thread_read_state",
                json!({"threadId":"catalog-only","read":true}),
            ),
            (
                "move_project_to_sidebar_section",
                json!({"projectId":"catalog-only", "sectionId":"pinned"}),
            ),
            (
                "move_project_to_sidebar_section",
                json!({"projectId":"catalog-only", "sectionId":null}),
            ),
        ];
        for (action, title, enabled) in [
            ("rename", Some("Catalog validation"), None),
            ("pin", None, Some(true)),
            ("pin", None, Some(false)),
            ("archive", None, Some(true)),
            ("archive", None, Some(false)),
        ] {
            cases.push(action_request("catalog-only", action, title, enabled, None).unwrap());
        }
        for (action, project) in [
            ("delete", None),
            ("move-project", Some("catalog-project")),
            ("move-project", None),
        ] {
            cases.push(action_request("catalog-only", action, None, None, project).unwrap());
        }
        for (name, arguments) in cases {
            let tool = tools
                .iter()
                .find(|tool| tool["name"] == name)
                .unwrap_or_else(|| panic!("missing tool: {name}"));
            assert!(tool["namespace"]
                .as_str()
                .is_some_and(|name| !name.is_empty()));
            let schema = &tool["inputSchema"];
            let properties = schema["properties"].as_object().unwrap();
            for key in arguments.as_object().unwrap().keys() {
                assert!(
                    properties.contains_key(key),
                    "{name} no longer accepts {key}"
                );
            }
            for required in schema["required"].as_array().into_iter().flatten() {
                assert!(
                    arguments.get(required.as_str().unwrap()).is_some(),
                    "{name} now requires {required}"
                );
            }
            for (key, value) in arguments.as_object().unwrap() {
                let property = &properties[key];
                let branches = property["anyOf"]
                    .as_array()
                    .cloned()
                    .unwrap_or_else(|| vec![property.clone()]);
                let kind = if value.is_null() {
                    "null"
                } else if value.is_boolean() {
                    "boolean"
                } else {
                    "string"
                };
                assert!(
                    branches.iter().any(|branch| branch["type"] == kind),
                    "{name}.{key} changed its type"
                );
            }
            println!(
                "catalog_ok tool={name} argument_keys={:?}",
                arguments.as_object().unwrap().keys().collect::<Vec<_>>()
            );
            if name == "delete_thread" {
                println!("delete_authorization: {}", tool["description"]);
            }
        }
    }

    #[test]
    #[ignore = "read-only action verification; requires CODEX_PANE_VERIFY_THREAD"]
    fn action_readback_uses_only_metadata() {
        let target = std::env::var("CODEX_PANE_VERIFY_THREAD").unwrap();
        let database = crate::source::codex_home().unwrap().join("state_5.sqlite");
        let db = rusqlite::Connection::open_with_flags(
            database,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let archived = db
            .query_row(
                "SELECT archived FROM threads WHERE id=?1",
                [&target],
                |row| row.get::<_, i64>(0),
            )
            .unwrap()
            != 0;
        crate::rollout_log::read_stats(true);
        let started = std::time::Instant::now();
        super::verify_action(&target, "archive", None, Some(archived), None).unwrap();
        let stats = crate::rollout_log::read_stats(false);
        println!(
            "readback_ms={} rollout={stats:?}",
            started.elapsed().as_millis()
        );
        assert_eq!(
            stats.opens, 0,
            "verifying archive state must not open rollouts"
        );
        assert_eq!(stats.bytes, 0);
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "writes only an explicitly designated archived update-check fixture"]
    fn restores_archived_thread_over_external_mcp() {
        let target = std::env::var("CODEX_PANE_ARCHIVE_FIXTURE").unwrap();
        let before = crate::source::scan_catalog(None).unwrap();
        assert_eq!(before.state, "Ready");
        assert!(
            before.chats.iter().any(|chat| chat.id == target
                && chat.archived
                && chat.title == "CodexChatPane 自查 · 归档测试"),
            "the explicit fixture must be archived and have the exact designated title"
        );
        let original = before.source_identity;
        let read_archived = || -> Result<bool, String> {
            let snapshot = crate::source::scan_catalog(None)?;
            if snapshot.source_identity != original {
                return Err("Codex 数据来源已切换".into());
            }
            snapshot
                .chats
                .iter()
                .find(|chat| chat.id == target)
                .map(|chat| chat.archived)
                .ok_or_else(|| "找不到归档测试对话".into())
        };
        let restore = super::run_action(&target, "archive", None, Some(false), None, 1_000);
        let restored = read_archived();
        // A failed request can still have changed the fixture, so always try to restore its original state.
        assert_eq!(
            crate::source::snapshot_identity().ok(),
            original,
            "数据来源已切换，请手动确认测试对话是否归档"
        );
        let cleanup = super::run_action(&target, "archive", None, Some(true), None, 1_000);
        assert_eq!(
            read_archived(),
            Ok(true),
            "测试对话未恢复归档，请手动核对。恢复请求结果 {cleanup:?}"
        );
        cleanup.unwrap();
        restore.unwrap();
        assert_eq!(restored, Ok(false));
    }

    #[test]
    fn parses_runtime_pipe_and_verifies_explicit_states() {
        assert!(renderer_activation_required(
            "Codex MCP -32000: renderer unavailable"
        ));
        assert!(!renderer_activation_required("validation failed"));
        let line =
            r#"env={\"CODEX_APP_TOOLS_PIPE_PATH\"=\"\\\\.\\pipe\\codex-browser-use-1234-abcd\"}"#;
        assert_eq!(
            parse_pipe_path(line).as_deref(),
            Some(r"\\.\pipe\codex-browser-use-1234-abcd")
        );
        let current =
            r#"env={\"CODEX_APP_TOOLS_PIPE_PATH\"=\"\\\\.\\pipe\\codex-app-tools-1234-abcd\"}"#;
        assert_eq!(
            parse_pipe_path(current).as_deref(),
            Some(r"\\.\pipe\codex-app-tools-1234-abcd")
        );
        assert_eq!(
            super::ordered_pipe_paths(
                [
                    "codex-browser-use-z".into(),
                    "codex-computer-use-other".into(),
                    "codex-app-tools-b".into(),
                    "not-codex-app-tools-other".into(),
                    "codex-app-tools-a".into(),
                    "codex-browser-use-a".into(),
                ]
                .into_iter()
            ),
            vec![
                r"\\.\pipe\codex-app-tools-a",
                r"\\.\pipe\codex-app-tools-b",
                r"\\.\pipe\codex-browser-use-a",
                r"\\.\pipe\codex-browser-use-z",
            ]
        );
        let tools =
            json!({"tools": [{"name": "set_thread_title", "namespace": "codex-app-tools"}]});
        assert_eq!(
            tool_namespace(&tools, "set_thread_title").as_deref(),
            Some("codex-app-tools")
        );
        let snapshot =
            json!({"threads": [{"id": "a", "title": "Renamed"}], "pinnedThreads": [{"id": "b"}]});
        assert!(action_verified(
            &snapshot,
            "a",
            "rename",
            Some("Renamed"),
            None
        ));
        assert!(action_verified(&snapshot, "b", "pin", None, Some(true)));
        assert_eq!(
            action_request("a", "archive", None, Some(true), None)
                .unwrap()
                .0,
            "set_thread_archived"
        );
    }
}
