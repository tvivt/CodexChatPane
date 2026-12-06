use std::{
    collections::{HashMap, HashSet},
    fs::{self, File},
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::SystemTime,
};
use time::{Date, OffsetDateTime};

const HISTORY_LIMIT: u64 = 512 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
pub(crate) struct AppServerInstance {
    pub pid: u32,
    pub started_at: i64,
    #[serde(default)]
    pub desktop: Option<DesktopInstance>,
}

impl AppServerInstance {
    pub(crate) fn has_precise_start(self) -> bool {
        self.started_at > 10_000_000_000
    }

    pub(crate) fn start_second_ms(self) -> i64 {
        if self.has_precise_start() {
            self.started_at / 1000 * 1000
        } else {
            self.started_at.saturating_mul(1000)
        }
    }

    pub(crate) fn same_process(self, other: Self) -> bool {
        self.pid == other.pid
            && if self.has_precise_start() && other.has_precise_start() {
                self.started_at == other.started_at
            } else {
                self.start_second_ms() == other.start_second_ms()
            }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
pub(crate) struct DesktopInstance {
    pub pid: u32,
    pub started_ms: i64,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct AppServerProbe {
    pub instance: AppServerInstance,
    pub exited_desktop: Option<DesktopInstance>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ProbeFailure {
    pub step: &'static str,
    pub pid: Option<u32>,
    pub desktop: Option<DesktopInstance>,
    pub system: Option<(&'static str, i32)>,
}

impl ProbeFailure {
    pub(crate) fn at(step: &'static str) -> Self {
        Self {
            step,
            pid: None,
            desktop: None,
            system: None,
        }
    }

    #[cfg(windows)]
    fn win32(step: &'static str) -> Self {
        Self {
            system: io::Error::last_os_error()
                .raw_os_error()
                .map(|code| ("win32", code)),
            ..Self::at(step)
        }
    }

    #[cfg(windows)]
    fn for_pid(mut self, pid: u32) -> Self {
        self.pid = Some(pid);
        self
    }
}

impl std::fmt::Display for ProbeFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "step={}", self.step)?;
        if let Some(pid) = self.pid {
            write!(f, " pid={pid}")?;
        }
        if let Some((kind, code)) = self.system {
            write!(f, " {kind}={code}")?;
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Source {
    root: PathBuf,
    pid: u32,
    started: i64,
}

impl Source {
    #[cfg(windows)]
    pub(crate) fn pid(&self) -> u32 {
        self.pid
    }

    #[cfg(test)]
    pub(crate) fn fixture(root: &Path, started: i64) -> Self {
        Self {
            root: root.to_owned(),
            pid: 1,
            started,
        }
    }

    pub(crate) fn current() -> Result<Self, String> {
        #[cfg(windows)]
        return windows::locate(None);
        #[cfg(not(windows))]
        Err("此平台没有 Codex 桌面日志".into())
    }

    pub(crate) fn for_activity(desktop: Option<DesktopInstance>) -> Result<Self, String> {
        #[cfg(windows)]
        if let Some(desktop) = desktop {
            return windows::locate_bound(desktop);
        }
        let _ = desktop;
        Self::current()
    }

    pub(crate) fn for_pipe(pipe: &File) -> Result<Self, String> {
        #[cfg(windows)]
        return windows::locate(Some(windows::pipe_owner(pipe)?));
        #[cfg(not(windows))]
        {
            let _ = pipe;
            Self::current()
        }
    }

    pub(crate) fn started(&self) -> i64 {
        self.started
    }

    pub(crate) fn renderer_window(&self) -> Option<usize> {
        #[cfg(windows)]
        return windows::renderer_window(self.pid);
        #[cfg(not(windows))]
        None
    }

    pub(crate) fn renderer_focused(&self, window: usize) -> bool {
        #[cfg(windows)]
        return windows::focused(window);
        #[cfg(not(windows))]
        {
            let _ = window;
            false
        }
    }

    fn files(&self, sessions: &mut HashSet<String>) -> io::Result<(Vec<PathBuf>, bool)> {
        let since = OffsetDateTime::from_unix_timestamp(self.started)
            .unwrap_or(OffsetDateTime::UNIX_EPOCH)
            .date();
        let today = OffsetDateTime::now_utc().date();
        let mut all = Vec::new();
        let mut incomplete = false;
        dated_logs(
            &self.root,
            0,
            (0, 1, 1),
            since,
            today,
            &mut all,
            &mut incomplete,
        )?;
        // The root process identifies the desktop session shared by its utility and renderer logs.
        let current: HashSet<_> = all
            .iter()
            .filter_map(|path| {
                let (session, pid) = log_name(path)?;
                (pid == self.pid
                    && fs::metadata(path)
                        .and_then(|meta| meta.created())
                        .ok()
                        .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
                        .is_none_or(|at| at.as_secs() as i64 >= self.started))
                .then_some(session.to_owned())
            })
            .collect();
        let missing_root = current.is_empty();
        sessions.extend(current);
        all.retain(|path| log_name(path).is_some_and(|(session, _)| sessions.contains(session)));
        Ok((all, incomplete || missing_root))
    }
}

fn dated_logs(
    path: &Path,
    depth: usize,
    parts: (i32, u8, u8),
    since: Date,
    today: Date,
    files: &mut Vec<PathBuf>,
    incomplete: &mut bool,
) -> io::Result<()> {
    for entry in fs::read_dir(path)? {
        let Ok(entry) = entry else {
            *incomplete = true;
            continue;
        };
        let path = entry.path();
        if depth == 3 {
            if path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("log"))
            {
                files.push(path);
            }
            continue;
        }
        let name = entry.file_name();
        let Some(value) = name
            .to_str()
            .filter(|name| name.len() == if depth == 0 { 4 } else { 2 })
            .and_then(|name| name.parse::<i32>().ok())
        else {
            continue;
        };
        let (y, m, d) = match depth {
            0 => (value, 1, 1),
            1 => (parts.0, value as u8, 1),
            _ => (parts.0, parts.1, value as u8),
        };
        if (
            y,
            if depth == 0 { 12 } else { m },
            if depth < 2 { 31 } else { d },
        ) < date_key(since)
            || (y, m, d) > date_key(today)
        {
            continue;
        }
        if dated_logs(&path, depth + 1, (y, m, d), since, today, files, incomplete).is_err() {
            *incomplete = true;
        }
    }
    Ok(())
}

fn date_key(date: Date) -> (i32, u8, u8) {
    (date.year(), date.month() as u8, date.day())
}

fn log_name(path: &Path) -> Option<(&str, u32)> {
    let name = path.file_name()?.to_str()?.strip_prefix("codex-desktop-")?;
    let session = name.get(..36)?;
    let pid = name
        .get(36..)?
        .strip_prefix('-')?
        .split('-')
        .next()?
        .parse()
        .ok()?;
    Some((session, pid))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Stamp {
    length: u64,
    modified: Option<SystemTime>,
    created: Option<SystemTime>,
    #[cfg(windows)]
    identity: Option<(u32, u64)>,
}

impl Stamp {
    fn read(file: &File) -> io::Result<Self> {
        let meta = file.metadata()?;
        Ok(Self {
            length: meta.len(),
            modified: meta.modified().ok(),
            created: meta.created().ok(),
            #[cfg(windows)]
            identity: windows::file_identity(file),
        })
    }

    fn restarted(self, next: Self) -> bool {
        #[cfg(windows)]
        if self.identity != next.identity {
            return true;
        }
        self.created != next.created
            || next.length < self.length
            || (self.length == next.length && self.modified != next.modified)
    }
}

#[derive(Default)]
struct Cursor {
    stamp: Option<Stamp>,
    offset: u64,
    anchor: Vec<u8>,
    skip_partial: bool,
}

impl Cursor {
    fn set_offset(&mut self, file: &mut File, offset: u64) -> io::Result<()> {
        self.anchor = read_anchor(file, offset)?;
        self.offset = offset;
        Ok(())
    }

    fn read(
        &mut self,
        mut file: File,
        from_tail: bool,
        line: &mut impl FnMut(&str),
    ) -> io::Result<bool> {
        let stamp = Stamp::read(&file)?;
        if self.stamp == Some(stamp) {
            return Ok(false);
        }
        let restart = self.stamp.is_none_or(|old| old.restarted(stamp))
            || read_anchor(&mut file, self.offset)? != self.anchor;
        let mut truncated = false;
        if restart {
            self.offset = if from_tail {
                stamp.length.saturating_sub(HISTORY_LIMIT)
            } else {
                0
            };
            self.skip_partial =
                self.offset != 0 && read_anchor(&mut file, self.offset)?.last() != Some(&b'\n');
            truncated = self.offset != 0;
        }
        file.seek(SeekFrom::Start(self.offset))?;
        let mut reader = BufReader::new((&mut file).take(stamp.length.saturating_sub(self.offset)));
        let mut bytes = Vec::new();
        loop {
            bytes.clear();
            if reader.read_until(b'\n', &mut bytes)? == 0 || bytes.last() != Some(&b'\n') {
                break;
            }
            self.offset += bytes.len() as u64;
            if !self.skip_partial {
                if let Ok(text) = std::str::from_utf8(&bytes) {
                    line(text);
                }
            }
            self.skip_partial = false;
        }
        self.set_offset(&mut file, self.offset)?;
        self.stamp = Some(stamp);
        Ok(truncated)
    }
}

fn read_anchor(file: &mut File, offset: u64) -> io::Result<Vec<u8>> {
    let length = offset.min(64);
    file.seek(SeekFrom::Start(offset - length))?;
    let mut bytes = vec![0; length as usize];
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Coverage {
    Complete,
    Partial,
    Unavailable,
}

#[derive(Default)]
pub(crate) struct Reader {
    files: HashMap<PathBuf, Cursor>,
    sessions: HashSet<String>,
    truncated: bool,
}

impl Reader {
    pub(crate) fn baseline(source: &Source) -> io::Result<Self> {
        let mut reader = Self::default();
        let (files, partial) = source.files(&mut reader.sessions)?;
        reader.truncated = partial;
        for path in files {
            if let Ok(mut file) = File::open(&path) {
                let cursor = reader.files.entry(path).or_default();
                let stamp = Stamp::read(&file)?;
                cursor.set_offset(&mut file, stamp.length)?;
                cursor.skip_partial = cursor.anchor.last().is_some_and(|byte| *byte != b'\n');
                cursor.stamp = Some(stamp);
            } else {
                reader.truncated = true;
            }
        }
        Ok(reader)
    }

    pub(crate) fn read(
        &mut self,
        source: &Source,
        from_tail: bool,
        mut line: impl FnMut(&str),
    ) -> Coverage {
        let Ok((files, mut partial)) = source.files(&mut self.sessions) else {
            return Coverage::Unavailable;
        };
        if self.files.keys().any(|path| !files.contains(path)) {
            self.truncated = true;
        }
        for path in files {
            let result = File::open(&path).and_then(|file| {
                self.files
                    .entry(path)
                    .or_default()
                    .read(file, from_tail, &mut line)
            });
            match result {
                Ok(truncated) => self.truncated |= truncated,
                Err(_) => partial = true,
            }
        }
        if partial || self.truncated {
            Coverage::Partial
        } else {
            Coverage::Complete
        }
    }
}

#[cfg(windows)]
mod windows;
#[cfg(all(test, windows))]
pub(crate) use windows::select_app_server;
#[cfg(windows)]
pub(crate) use windows::{app_server, app_server_for, follow_owner};

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn file_at(root: &Path, date: Date, session: u8, pid: u32, index: u8) -> PathBuf {
        let (y, m, d) = date_key(date);
        let day = root.join(format!("{y:04}/{m:02}/{d:02}"));
        fs::create_dir_all(&day).unwrap();
        day.join(format!("codex-desktop-00000000-0000-0000-0000-0000000000{session:02}-{pid}-t0-i1-000000-{index}.log"))
    }

    #[test]
    fn session_tail_tracks_both_days_and_never_consumes_a_half_line() {
        let root = tempfile::tempdir().unwrap();
        let now = OffsetDateTime::now_utc();
        let yesterday = now.date().previous_day().unwrap();
        let source = Source::fixture(root.path(), now.unix_timestamp() - 86_400);
        let older = file_at(root.path(), yesterday, 1, 1, 0);
        let foreign = file_at(root.path(), now.date(), 2, 2, 0);
        let mut startup = vec![b'x'; HISTORY_LIMIT as usize];
        startup.extend_from_slice(b"\nboot\npartial");
        fs::write(&older, startup).unwrap();
        fs::write(foreign, "unrelated\n").unwrap();

        let mut reader = Reader::default();
        let mut lines = Vec::new();
        assert_eq!(
            reader.read(&source, true, |line| lines.push(line.to_owned())),
            Coverage::Partial
        );
        assert_eq!(std::mem::take(&mut lines), ["boot\n"]);
        writeln!(
            File::options().append(true).open(&older).unwrap(),
            " record"
        )
        .unwrap();
        let current = file_at(root.path(), now.date(), 1, 3, 0);
        fs::write(&current, "new day\n").unwrap();
        reader.read(&source, true, |line| lines.push(line.to_owned()));
        lines.sort();
        assert_eq!(
            std::mem::take(&mut lines),
            ["new day\n", "partial record\n"]
        );
        assert_eq!(
            reader.read(&source, true, |line| lines.push(line.to_owned())),
            Coverage::Partial
        );
        assert!(lines.is_empty());
    }

    #[test]
    fn bridge_reads_append_rotation_replacement_and_truncation_after_baseline() {
        let root = tempfile::tempdir().unwrap();
        let now = OffsetDateTime::now_utc();
        let source = Source::fixture(root.path(), now.unix_timestamp() - 1);
        let first = file_at(root.path(), now.date(), 1, 1, 0);
        fs::write(&first, "old\n").unwrap();
        for i in 1..=20 {
            fs::write(file_at(root.path(), now.date(), 1, 1, i), "old\n").unwrap();
        }
        let mut reader = Reader::baseline(&source).unwrap();
        let read = |reader: &mut Reader| {
            let mut lines = Vec::new();
            let coverage = reader.read(&source, false, |line| lines.push(line.to_owned()));
            (lines, coverage)
        };
        assert_eq!(read(&mut reader), (vec![], Coverage::Complete));
        let mut file = File::options().append(true).open(&first).unwrap();
        write!(file, "app").unwrap();
        assert!(read(&mut reader).0.is_empty());
        writeln!(file, "ended").unwrap();
        drop(file);
        assert_eq!(read(&mut reader).0, ["appended\n"]);
        let next = file_at(root.path(), now.date(), 1, 1, 21);
        fs::rename(&first, &next).unwrap();
        fs::write(&first, "replacement!\n").unwrap();
        let lines = read(&mut reader).0;
        assert!(lines.contains(&"replacement!\n".to_owned()));
        fs::write(&first, "cut\n").unwrap();
        assert_eq!(read(&mut reader).0, ["cut\n"]);
        assert!(read(&mut reader).0.is_empty());
        let missing = Source::fixture(&root.path().join("missing"), now.unix_timestamp());
        assert_eq!(
            Reader::default().read(&missing, false, |_| {}),
            Coverage::Unavailable
        );
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "read-only probe of the current Windows desktop"]
    fn live_desktop_log_source() {
        let source = Source::current().unwrap();
        let (files, partial) = source.files(&mut HashSet::new()).unwrap();
        println!(
            "{source:?}, {} matching log files, inventory partial: {partial}",
            files.len()
        );
        assert!(!files.is_empty());
    }
}
