use super::{Coverage, Reader, Source};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

struct Owner {
    at: OffsetDateTime,
    window: u32,
    chat: Option<String>,
}

fn owner(line: &str) -> Option<Owner> {
    let (prefix, fields) = line.split_once(
        " [electron-message-handler] IAB_LIFECYCLE received browser sidebar owner sync ",
    )?;
    let at = OffsetDateTime::parse(prefix.split_whitespace().next()?, &Rfc3339).ok()?;
    let field = |name: &str| {
        fields
            .split_whitespace()
            .find_map(|part| part.strip_prefix(name))
    };
    let window = field("windowId=")?
        .parse::<u32>()
        .ok()
        .filter(|id| *id != 0)?;
    let id = field("conversationId=")?;
    let route = field("ownerRoutePath=")?;
    if route == "/" {
        return Some(Owner {
            at,
            window,
            chat: None,
        });
    }
    let stable_id = |value: &str| value.len() == 36
        && value.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        });
    let target = route.strip_prefix("/local/")?;
    let pending = id.strip_prefix("client-new-thread:").is_some_and(stable_id);
    (stable_id(target) && (target == id || pending)).then(|| Owner {
        at,
        window,
        chat: Some(target.to_ascii_lowercase()),
    })
}

#[derive(Default)]
struct Selection {
    source: Option<Source>,
    reader: Reader,
    latest: Option<Owner>,
    ambiguous: bool,
}

impl Selection {
    fn read(&mut self, source: &Source) -> Option<(String, String)> {
        if self.source.as_ref() != Some(source) {
            *self = Self {
                source: Some(source.clone()),
                ..Self::default()
            };
        }
        let coverage = self.reader.read(source, true, |line| {
            let Some(event) = owner(line) else {
                return;
            };
            if event.at.unix_timestamp() < source.started() {
                return;
            }
            if let Some(previous) = &self.latest {
                // shortcut: multiple Electron IDs cannot be matched to HWNDs until the desktop exposes a mapping.
                self.ambiguous |= event.window != previous.window;
                if event.at < previous.at {
                    return;
                }
            }
            self.latest = Some(event);
        });
        if coverage == Coverage::Unavailable || self.ambiguous {
            return None;
        }
        let latest = self.latest.as_ref()?;
        let chat = latest.chat.clone()?;
        Some((
            format!("{}:{}", source.pid, latest.at.unix_timestamp_nanos()),
            chat,
        ))
    }
}

#[cfg(windows)]
pub(crate) fn current(app: tauri::AppHandle) -> Option<(String, String)> {
    static SELECTION: std::sync::LazyLock<std::sync::Mutex<Selection>> =
        std::sync::LazyLock::new(|| std::sync::Mutex::new(Selection::default()));
    static WATCHED: std::sync::LazyLock<std::sync::Mutex<std::collections::HashSet<std::path::PathBuf>>> =
        std::sync::LazyLock::new(Default::default);
    let mut selection = SELECTION.lock().ok()?;
    let source = Source::current().ok()?;
    if let Ok(mut roots) = WATCHED.lock() {
        if !roots.contains(&source.root) && crate::source_watch::start_desktop_logs(app, &source.root).is_ok() {
            roots.insert(source.root.clone());
        }
    }
    let window = source.renderer_window()?;
    let target = selection.read(&source);
    (source.renderer_window() == Some(window))
        .then_some(target)
        .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, io::Write, path::Path};

    const A: &str = "01a216de-584d-7332-ab96-ed30a191a8b5";
    const B: &str = "01a23072-1fb6-7382-a00f-ca2a424f73f5";

    fn event(at: OffsetDateTime, chat: &str, route: &str, window: u32) -> String {
        let stamp = at.format(&Rfc3339).unwrap();
        format!("{stamp} info [electron-message-handler] IAB_LIFECYCLE received browser sidebar owner sync conversationId={chat} ownerRoutePath={route} windowId={window}\n")
    }

    fn log(root: &Path, number: u8, at: OffsetDateTime) -> std::path::PathBuf {
        let day = root.join(format!(
            "{:04}/{:02}/{:02}",
            at.year(),
            u8::from(at.month()),
            at.day()
        ));
        fs::create_dir_all(&day).unwrap();
        day.join(format!(
            "codex-desktop-00000000-0000-0000-0000-000000000001-1-t0-i1-000000-{number}.log"
        ))
    }

    #[test]
    fn selection_recovers_and_follows_only_valid_current_window_events() {
        let dir = tempfile::tempdir().unwrap();
        let at = OffsetDateTime::now_utc();
        let path = log(dir.path(), 0, at);
        let source = Source::fixture(dir.path(), at.unix_timestamp() - 1);
        let line = |seconds, chat, route: &str, window| {
            event(at + time::Duration::seconds(seconds), chat, route, window)
        };
        fs::write(&path, line(1, A, &format!("/local/{A}"), 1)).unwrap();
        let mut selection = Selection::default();
        assert_eq!(selection.read(&source).unwrap().1, A);

        let next = log(dir.path(), 1, at);
        let mut writer = fs::File::create(&next).unwrap();
        let record = line(3, B, &format!("/local/{B}"), 1);
        writer.write_all(record.trim_end().as_bytes()).unwrap();
        assert_eq!(selection.read(&source).unwrap().1, A);
        writeln!(writer).unwrap();
        writer
            .write_all(line(4, B, &format!("/local/{A}"), 1).as_bytes())
            .unwrap();
        assert_eq!(selection.read(&source).unwrap().1, B);
        fs::write(&path, line(2, A, &format!("/local/{A}"), 1)).unwrap();
        assert_eq!(selection.read(&source).unwrap().1, B);
        writer
            .write_all(line(5, A, &format!("/local/{A}"), 1).as_bytes())
            .unwrap();
        assert_eq!(selection.read(&source).unwrap().1, A);
        writer
            .write_all(line(6, "null", "/", 1).as_bytes())
            .unwrap();
        assert!(selection.read(&source).is_none());
        writer
            .write_all(line(7, B, &format!("/local/{B}"), 2).as_bytes())
            .unwrap();
        assert!(selection.read(&source).is_none());

        let restarted = tempfile::tempdir().unwrap();
        let new_source = Source::fixture(restarted.path(), source.started());
        fs::write(
            log(restarted.path(), 0, at),
            line(8, B, &format!("/local/{B}"), 1),
        )
        .unwrap();
        assert_eq!(selection.read(&new_source).unwrap().1, B);
    }
}
