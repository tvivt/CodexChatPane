use crate::rollout_log::{self, Stamp};
use serde_json::Value;
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};

#[derive(Default)]
struct Entry {
    stamp: Option<Stamp>,
    offset: u64,
    tier: Option<String>,
    known: bool,
}

// Settings are thread-wide: a later default/null must clear a previous fast turn.
fn setting(line: &[u8], id: &str) -> Option<Option<String>> {
    if !std::str::from_utf8(line)
        .ok()?
        .contains("thread_settings_applied")
    {
        return None;
    }
    let record: Value = serde_json::from_slice(line).ok()?;
    Some(
        applied_settings(&record, id)?["service_tier"]
            .as_str()
            .map(str::to_owned),
    )
}

fn applied_settings<'a>(record: &'a Value, id: &str) -> Option<&'a Value> {
    let p = &record["payload"];
    // Only explicit ownership is safe when a rollout contains inherited history.
    (record["type"] == "event_msg"
        && p["type"] == "thread_settings_applied"
        && p["thread_id"].as_str() == Some(id))
    .then_some(&p["thread_settings"])
}

impl Entry {
    fn append(&mut self, reader: impl Read, id: &str) -> std::io::Result<()> {
        let mut reader = BufReader::new(reader);
        let mut line = Vec::new();
        loop {
            line.clear();
            if reader.read_until(b'\n', &mut line)? == 0 || !line.ends_with(b"\n") {
                break;
            }
            self.offset += line.len() as u64;
            if let Some(tier) = setting(&line, id) {
                self.tier = tier;
                self.known = true;
            }
        }
        Ok(())
    }
    fn read(&mut self, path: &Path, id: &str) -> std::io::Result<Option<String>> {
        let log = rollout_log::open(path)?;
        let stamp = log.stamp.clone();
        if self.stamp.as_ref() == Some(&stamp) {
            return Ok(self.tier.clone());
        }
        let appended = !log.compressed
            && self.stamp.as_ref().is_some_and(|old| {
                old.path == stamp.path && old.created == stamp.created && old.len < stamp.len
            });
        if appended {
            self.append(
                log.reader_at(self.offset)?.take(stamp.len - self.offset),
                id,
            )?;
        } else {
            *self = Self::default();
            if log.compressed {
                self.append(log.reader_at(0)?, id)?;
            } else {
                // Most current settings are near the tail; do not deserialize metrics/history.
                let mut window = 65536;
                loop {
                    let start = stamp.len.saturating_sub(window);
                    let mut reader = BufReader::new(
                        rollout_log::open(path)?
                            .reader_at(start)?
                            .take(stamp.len - start),
                    );
                    let mut bytes = Vec::new();
                    let skipped = if start > 0 {
                        reader.read_until(b'\n', &mut bytes)? as u64
                    } else {
                        0
                    };
                    bytes.clear();
                    reader.read_to_end(&mut bytes)?;
                    let complete = bytes
                        .iter()
                        .rposition(|b| *b == b'\n')
                        .map_or(0, |at| at + 1);
                    self.offset = start + skipped + complete as u64;
                    if let Some(tier) = bytes[..complete]
                        .split(|b| *b == b'\n')
                        .rev()
                        .find_map(|line| setting(line, id))
                    {
                        self.tier = tier;
                        self.known = true;
                        break;
                    }
                    if start == 0 {
                        break;
                    }
                    window = window.saturating_mul(2);
                }
            }
        }
        self.stamp = Some(stamp);
        Ok(self.tier.clone())
    }
}

pub(super) fn read(path: &Path, id: &str) -> std::io::Result<Option<Option<String>>> {
    static CACHE: OnceLock<Mutex<HashMap<(PathBuf, String), Entry>>> = OnceLock::new();
    let mut cache = CACHE
        .get_or_init(Default::default)
        .lock()
        .map_err(|e| std::io::Error::other(e.to_string()))?;
    let entry = cache
        .entry((rollout_log::logical_path(path), id.into()))
        .or_default();
    let tier = entry.read(path, id)?;
    Ok(entry.known.then_some(tier))
}

fn supported_tier(settings: &Value, catalog: &Value) -> Option<String> {
    let tier = match settings.get("service_tier")? {
        Value::Null => "default",
        value => value.as_str()?,
    };
    if tier == "default" {
        return Some("default".into());
    }
    if !matches!(tier, "fast" | "priority" | "ultrafast") {
        return None;
    }
    let wire_tier = if tier == "fast" { "priority" } else { tier };
    let slug = settings["model"].as_str()?;
    let models = catalog["models"].as_array()?;
    let model = models.iter().find(|model| model["slug"] == slug)?;
    // The model catalog gates the recorded setting. It never supplies a speed tier by itself.
    let supported = model["service_tiers"]
        .as_array()?
        .iter()
        .any(|entry| entry["id"] == wire_tier);
    Some(if supported { wire_tier } else { "default" }.into())
}

pub(super) fn for_turn(
    path: &Path,
    owner: &str,
    turn: &str,
    offset: u64,
    catalog: &Value,
) -> Option<String> {
    const WINDOW: u64 = 256 * 1024;
    let log = rollout_log::open(path).ok()?;
    // shortcut: leave older/compressed history unmarked until it exposes a seekable turn boundary.
    if log.compressed || offset >= log.stamp.len {
        return None;
    }
    let start = offset.saturating_sub(WINDOW);
    let mut reader = BufReader::new(log.reader_at(start).ok()?);
    let mut before = Vec::new();
    reader
        .by_ref()
        .take(offset - start)
        .read_to_end(&mut before)
        .ok()?;
    let mut anchor = String::new();
    reader.by_ref().take(16384).read_line(&mut anchor).ok()?;
    let event: Value = serde_json::from_str(&anchor).ok()?;
    let payload = &event["payload"];
    // Desktop composer and cross-chat messages use the destination's applied opening settings.
    if event["type"] != "event_msg"
        || payload["type"] != "task_started"
        || payload["turn_id"] != turn
        || !matches!(
            payload["turn_attribution"]["turn_trigger"].as_str(),
            Some("composer" | "app_tool_send_message")
        )
        || payload["thread_id"].as_str().is_some_and(|id| id != owner)
    {
        return None;
    }

    let before = if start == 0 {
        &before[..]
    } else {
        &before[before.iter().position(|b| *b == b'\n')? + 1..]
    };
    for line in before.split(|b| *b == b'\n').rev() {
        let Ok(text) = std::str::from_utf8(line) else {
            continue;
        };
        if ![
            "thread_settings_applied",
            "task_started",
            "task_complete",
            "turn_aborted",
            "session_meta",
        ]
        .iter()
        .any(|kind| text.contains(kind))
        {
            continue;
        }
        let Ok(record) = serde_json::from_str::<Value>(text) else {
            continue;
        };
        if let Some(settings) = applied_settings(&record, owner) {
            return supported_tier(settings, catalog);
        }
        if record["type"] == "session_meta"
            || (record["type"] == "event_msg"
                && matches!(
                    record["payload"]["type"].as_str(),
                    Some("task_started" | "task_complete" | "turn_aborted")
                ))
        {
            break;
        }
    }

    // Initial context is persisted together with a settings checkpoint. Read only that pair.
    let mut lines = BufReader::new(reader.take(WINDOW)).split(b'\n');
    while let Some(line) = lines.next() {
        let line = line.ok()?;
        let record: Value = serde_json::from_slice(&line).ok()?;
        let p = &record["payload"];
        if record["type"] == "turn_context" && p["turn_id"] == turn {
            let checkpoint: Value = serde_json::from_slice(&lines.next()?.ok()?).ok()?;
            let settings = applied_settings(&checkpoint, owner)?;
            if record["timestamp"].as_str().is_some()
                && record["timestamp"] == checkpoint["timestamp"]
                && p["model"].as_str().is_some()
                && p["model"] == settings["model"]
            {
                return supported_tier(settings, catalog);
            }
            break;
        }
        if matches!(
            record["type"].as_str(),
            Some("session_meta" | "token_usage_record")
        ) || (record["type"] == "event_msg"
            && matches!(
                p["type"].as_str(),
                Some("thread_settings_applied" | "task_started" | "task_complete" | "turn_aborted")
            ))
        {
            break;
        }
    }
    None
}

pub(super) fn context_for_turn(
    path: &Path,
    owner: &str,
    turn: &str,
    offset: u64,
) -> Option<crate::metrics::SpeedConfig> {
    const WINDOW: u64 = 256 * 1024;
    let read_context = |record: &Value| {
        let p = &record["payload"];
        (record["type"] == "turn_context"
            && p["turn_id"] == turn
            && p["thread_id"].as_str().is_none_or(|id| id == owner))
        .then(|| crate::metrics::SpeedConfig {
            model: p["model"]
                .as_str()
                .filter(|text| !text.trim().is_empty())
                .map(str::to_owned),
            effort: p["effort"].as_str().map(str::to_owned),
            service_tier: None,
        })
    };
    let log = rollout_log::open(path).ok()?;
    let mut lines = BufReader::new(log.reader_at(offset).ok()?.take(WINDOW)).split(b'\n');
    let start: Value = serde_json::from_slice(&lines.next()?.ok()?).ok()?;
    if let Some(config) = read_context(&start) {
        return Some(config);
    }
    let payload = &start["payload"];
    if start["type"] != "event_msg"
        || payload["type"] != "task_started"
        || payload["turn_id"] != turn
        || payload["thread_id"].as_str().is_some_and(|id| id != owner)
    {
        return None;
    }
    for line in lines {
        let line = line.ok()?;
        let text = std::str::from_utf8(&line).ok()?;
        if ![
            "turn_context",
            "task_started",
            "task_complete",
            "turn_aborted",
            "session_meta",
            "token_usage_record",
        ]
        .iter()
        .any(|kind| text.contains(kind))
        {
            continue;
        }
        let Ok(record) = serde_json::from_slice::<Value>(&line) else {
            continue;
        };
        let p = &record["payload"];
        if let Some(config) = read_context(&record) {
            return Some(config);
        }
        if matches!(
            record["type"].as_str(),
            Some("token_usage_record" | "session_meta")
        ) || (record["type"] == "event_msg"
            && matches!(
                p["type"].as_str(),
                Some("task_started" | "task_complete" | "turn_aborted")
            ))
        {
            break;
        }
    }
    // Older rollouts can write the context before the start marker for the same turn.
    let start = offset.saturating_sub(WINDOW);
    let mut before = Vec::new();
    rollout_log::open(path)
        .ok()?
        .reader_at(start)
        .ok()?
        .take(offset - start)
        .read_to_end(&mut before)
        .ok()?;
    let before = if start == 0 {
        &before[..]
    } else {
        &before[before.iter().position(|byte| *byte == b'\n')? + 1..]
    };
    before
        .split(|byte| *byte == b'\n')
        .rev()
        .filter(|line| std::str::from_utf8(line).is_ok_and(|text| text.contains("turn_context")))
        .find_map(|line| read_context(&serde_json::from_slice::<Value>(line).ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn event(id: &str, tier: Value) -> String {
        format!(
            "{}\n",
            serde_json::json!({"type":"event_msg","payload":{"type":"thread_settings_applied","thread_id":id,"thread_settings":{"service_tier":tier}}})
        )
    }

    #[test]
    fn badges_use_only_the_supported_setting_at_the_composer_turn_boundary() {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("turns.jsonl");
        let line = |kind, payload: Value| {
            json!({"timestamp":"2026-12-01T16:30:23.249Z", "type":kind,"payload":payload})
                .to_string()
                + "\n"
        };
        let setting = |model, tier| {
            line(
                "event_msg",
                json!({"type":"thread_settings_applied","thread_id":"main","thread_settings":{"model":model,"service_tier":tier}}),
            )
        };
        let start = |id, trigger| {
            line(
                "event_msg",
                json!({"type":"task_started","turn_id":id,"turn_attribution":{"turn_trigger":trigger}}),
            )
        };
        let end = |id| line("event_msg", json!({"type":"task_complete","turn_id":id}));
        let catalog = json!({"models":[
            {"slug":"astra","service_tiers":[{"id":"priority"}]},
            {"slug":"sol","service_tiers":[{"id":"priority"},{"id":"ultrafast"}]}
        ]});
        let lookup = |turn, offset| for_turn(&path, "main", turn, offset, &catalog);

        let mut log = start("first", "composer");
        log.push_str(&line(
            "turn_context",
            json!({"turn_id":"first","model":"sol","effort":"high"}),
        ));
        log.push_str(&setting("sol", "priority"));
        log.push_str(&end("first"));
        log.push_str(&setting("sol", "ultrafast"));
        std::fs::write(&path, &log).unwrap();
        assert_eq!(lookup("first", 0).as_deref(), Some("priority"));
        let context = context_for_turn(&path, "main", "first", 0).unwrap();
        assert_eq!(context.model.as_deref(), Some("sol"));
        assert_eq!(context.effort.as_deref(), Some("high"));
        assert!(context_for_turn(&path, "main", "not-first", 0).is_none());
        let early = line(
            "turn_context",
            json!({"turn_id":"older","model":"sol","effort":"medium"}),
        );
        std::fs::write(&path, early.clone() + &start("older", "composer")).unwrap();
        assert_eq!(
            context_for_turn(&path, "main", "older", early.len() as u64)
                .unwrap()
                .effort
                .as_deref(),
            Some("medium")
        );
        let ultra = log.len() as u64;
        log.push_str(&start("ultra", "composer"));
        log.push_str(&end("ultra"));
        log.push_str(&setting("astra", "ultrafast"));
        let astra = log.len() as u64;
        log.push_str(&start("astra", "composer"));
        log.push_str(&end("astra"));
        let unknown = log.len() as u64;
        log.push_str(&start("unknown", "composer"));
        log.push_str(&setting("sol", "priority")); // A standalone update made after the start.
        let automation = log.len() as u64;
        log.push_str(&start("automation", "automation"));
        log.push_str(&end("automation"));
        log.push_str(&setting("astra", "priority"));
        let received = log.len() as u64;
        log.push_str(&start("received", "app_tool_send_message"));
        log.push_str(&end("received"));
        log.push_str(&setting("astra", "unrecognized"));
        let unrecognized = log.len() as u64;
        log.push_str(&start("unrecognized", "app_tool_send_message"));
        log.push_str(&end("unrecognized"));
        log.push_str(&setting("astra", "default"));
        let standard = log.len() as u64;
        log.push_str(&start("standard", "app_tool_send_message"));
        std::fs::write(&path, &log).unwrap();

        assert_eq!(lookup("first", 0).as_deref(), Some("priority"));
        assert_eq!(lookup("ultra", ultra).as_deref(), Some("ultrafast"));
        assert_eq!(lookup("astra", astra).as_deref(), Some("default"));
        assert_eq!(lookup("wrong-id", astra), None);
        assert_eq!(lookup("unknown", unknown), None);
        assert_eq!(lookup("automation", automation), None);
        assert_eq!(lookup("received", received).as_deref(), Some("priority"));
        assert_eq!(lookup("unrecognized", unrecognized), None);
        assert_eq!(
            for_turn(&path, "main", "standard", standard, &Value::Null).as_deref(),
            Some("default")
        );
    }

    #[test]
    #[ignore = "read-only replay of a named local Codex turn"]
    fn replays_local_composer_badge() {
        use rusqlite::{Connection, OpenFlags};
        let home = super::super::codex_home().unwrap();
        let thread = std::env::var("PANE_TEST_TIER_THREAD").unwrap();
        let turn = std::env::var("PANE_TEST_TIER_TURN").unwrap();
        let expected = std::env::var("PANE_TEST_EXPECTED_TIER").unwrap();
        let state = Connection::open_with_flags(
            home.join("state_5.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let path: String = state
            .query_row(
                "SELECT rollout_path FROM threads WHERE id=?1",
                [&thread],
                |r| r.get(0),
            )
            .unwrap();
        let history = Connection::open_with_flags(
            home.join("thread_history_1.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let offset = history
            .query_row(
                "SELECT rollout_byte_offset FROM thread_turns WHERE thread_id=?1 AND turn_id=?2",
                [&thread, &turn],
                |r| r.get(0),
            )
            .unwrap();
        let catalog = serde_json::from_reader(BufReader::new(
            std::fs::File::open(home.join("models_cache.json")).unwrap(),
        ))
        .unwrap();
        assert_eq!(
            for_turn(Path::new(&path), &thread, &turn, offset, &catalog).as_deref(),
            Some(expected.as_str())
        );
    }
    #[test]
    fn latest_explicit_settings_survive_cold_tail_appends_and_compression_without_a_turn() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.jsonl");
        std::fs::write(
            &path,
            event("main", Value::from("priority"))
                + &"{}\n".repeat(30000)
                + &event("child", Value::from("ultrafast")),
        )
        .unwrap();
        let mut entry = Entry::default();
        assert_eq!(
            entry.read(&path, "main").unwrap().as_deref(),
            Some("priority")
        );
        let offset = entry.offset;
        assert_eq!(
            entry.read(&path, "main").unwrap().as_deref(),
            Some("priority")
        );
        assert_eq!(entry.offset, offset);
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap();
        let ultra = event("main", Value::from("ultrafast"));
        file.write_all(ultra.trim_end().as_bytes()).unwrap();
        assert_eq!(
            entry.read(&path, "main").unwrap().as_deref(),
            Some("priority"),
            "partial settings are not confirmed"
        );
        file.write_all(b"\n").unwrap();
        assert_eq!(
            entry.read(&path, "main").unwrap().as_deref(),
            Some("ultrafast")
        );
        file.write_all(event("main", Value::from("default")).as_bytes())
            .unwrap();
        assert_eq!(
            entry.read(&path, "main").unwrap().as_deref(),
            Some("default")
        );
        file.write_all(event("main", Value::Null).as_bytes())
            .unwrap();
        assert!(entry.read(&path, "main").unwrap().is_none());
        drop(file);
        crate::rollout_log::compress_fixture(&path);
        assert!(entry.read(&path, "main").unwrap().is_none());
        std::fs::write(&path, event("main", Value::from("fast"))).unwrap();
        assert_eq!(entry.read(&path, "main").unwrap().as_deref(), Some("fast"));
        assert!(read(&path, "other").unwrap().is_none());
    }
    #[test]
    fn catalog_and_settings_only_updates_do_not_require_a_new_turn_or_reuse_its_tier() {
        use super::super::{read_chat_service_tier, refresh_activities_at, scan_path_mode};
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        let path = home.join("main.jsonl");
        std::fs::write(&path, event("main", Value::from("priority"))).unwrap();
        std::fs::write(home.join(".codex-global-state.json"), "{}").unwrap();
        let database = home.join("state_5.sqlite");
        let db = rusqlite::Connection::open(&database).unwrap();
        db.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,project_id TEXT,thread_source TEXT,source TEXT);").unwrap();
        db.execute(
            "INSERT INTO threads VALUES('main','Title',NULL,1,2,0,?1,NULL,'user','vscode')",
            [path.to_str().unwrap()],
        )
        .unwrap();
        let mut snapshot = scan_path_mode(&database, home, None, true).unwrap();
        let ids = vec!["main".into()];
        let first = refresh_activities_at(&mut snapshot, &ids, &[], false, home, None).unwrap();
        assert!(
            first.chats[0].service_tier.is_none(),
            "activity results do not wait for tier reads"
        );
        assert_eq!(
            read_chat_service_tier(&first.chats[0]).as_deref(),
            Some("priority")
        );
        assert!(first.chats[0].turn_id.is_none());
        for tier in ["ultrafast", "default"] {
            std::fs::OpenOptions::new()
                .append(true)
                .open(&path)
                .unwrap()
                .write_all(event("main", Value::from(tier)).as_bytes())
                .unwrap();
            let next = refresh_activities_at(&mut snapshot, &ids, &[], false, home, None).unwrap();
            assert!(next.chats[0].service_tier.is_none());
            assert_eq!(
                read_chat_service_tier(&next.chats[0]).as_deref(),
                Some(tier)
            );
            assert!(!next.chats[0].working);
            assert!(next.chats[0].last_activity_at == 0);
            snapshot = scan_path_mode(&database, home, Some(&snapshot), true).unwrap();
            assert_eq!(
                read_chat_service_tier(&snapshot.chats[0]).as_deref(),
                Some(tier),
                "catalog refresh cannot restore an older turn"
            );
        }
        assert_eq!(
            scan_path_mode(&database, home, None, false).unwrap().chats[0]
                .service_tier
                .as_deref(),
            Some("default")
        );
    }
    #[test]
    #[ignore = "reads only local rollout settings and measures cold/cache batch cost"]
    fn live_service_tiers() {
        let home = crate::source::codex_home().unwrap();
        let db = rusqlite::Connection::open_with_flags(
            home.join("state_5.sqlite"),
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let mut stmt = db.prepare("SELECT id,rollout_path FROM threads WHERE COALESCE(thread_source,'') NOT IN ('guardian_review','subagent')").unwrap();
        let rows: Vec<(String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        for pass in ["cold", "cached"] {
            let start = std::time::Instant::now();
            let mut counts = std::collections::BTreeMap::new();
            for (id, path) in &rows {
                let tier = read(Path::new(path), id).ok().flatten().flatten();
                *counts
                    .entry(tier.unwrap_or_else(|| "unknown".into()))
                    .or_insert(0) += 1;
            }
            println!(
                "service tiers {pass}: {} chats, {:?}, {:?}",
                rows.len(),
                start.elapsed(),
                counts
            );
        }
    }
}
