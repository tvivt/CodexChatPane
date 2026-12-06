use super::*;
use crate::rollout_log::{self, Stamp};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex, OnceLock},
};

struct Entry {
    home: PathBuf,
    id: String,
    stamp: Stamp,
    dependencies: Vec<Stamp>,
    offset: u64,
    guard: Vec<u8>,
    parser: Parser,
    snapshot: ChatMetrics,
    recent: Recent,
    forecast_scope: String,
}

#[derive(Default)]
struct Recent {
    config: SpeedConfig,
    previous_turn: Option<PreviousTurnSpeed>,
    changed_known_config: bool,
    requests: Vec<Request>,
    skip: usize,
    excluded: HashSet<String>,
}
impl Recent {
    fn configure(&mut self, config: SpeedConfig, skip: usize) {
        if self.config != config {
            self.changed_known_config |= self.config.model.is_some();
            self.config = config;
            self.requests.clear();
            self.skip = skip;
        }
    }
    fn capture(&mut self, turn: &Turn) {
        for request in turn.requests.iter().skip(self.skip) {
            if !request.included || self.excluded.contains(&request.response_id) {
                self.requests
                    .retain(|old| old.response_id != request.response_id);
                continue;
            }
            if let Some(old) = self
                .requests
                .iter_mut()
                .find(|old| old.response_id == request.response_id)
            {
                *old = request.clone();
            } else {
                self.requests.push(request.clone());
                if self.requests.len() > 3 {
                    self.requests.remove(0);
                }
            }
        }
    }
    fn estimate(&self) -> Option<SpeedEstimate> {
        self.config.model.as_ref()?;
        let summary = summarize(&self.requests);
        if summary.generation_ms == 0 {
            return None;
        }
        Some(SpeedEstimate {
            config: self.config.clone(),
            token_speed: summary.valid_output_tokens as f64 * 1000.0 / summary.generation_ms as f64,
            samples: self.requests.len(),
        })
    }
}

fn forecast_scope(home: &Path) -> String {
    let auth = std::fs::metadata(home.join("auth.json"))
        .ok()
        .map(|m| (m.created().ok(), m.modified().ok(), m.len()));
    let source = std::fs::metadata(home.join("state_5.sqlite"))
        .ok()
        .and_then(|m| m.created().ok());
    format!(
        "{:?}|{auth:?}|{source:?}",
        crate::usage::context::identity(home).ok()
    )
}

pub(super) fn read(home: &Path, id: &str) -> Result<ChatMetrics, String> {
    type Slot = (PathBuf, String, Arc<Mutex<Option<Entry>>>);
    static CACHE: OnceLock<Mutex<Vec<Slot>>> = OnceLock::new();
    let slot = {
        let mut cache = CACHE
            .get_or_init(Default::default)
            .lock()
            .map_err(|e| e.to_string())?;
        let slot = cache
            .iter()
            .position(|(h, i, _)| h == home && i == id)
            .map(|index| cache.remove(index).2)
            .unwrap_or_default();
        cache.push((home.into(), id.into(), slot.clone()));
        if cache.len() > 32 {
            cache.remove(0);
        }
        slot
    };
    let mut entry = slot.lock().map_err(|e| e.to_string())?;
    read_cached(home, id, &mut entry)
}

#[cfg(test)]
fn read_multiple(home: &Path, id: &str, cache: &mut Vec<Entry>) -> Result<ChatMetrics, String> {
    let mut entry = cache
        .iter()
        .position(|entry| entry.home == home && entry.id == id)
        .map(|index| cache.remove(index));
    let result = read_cached(home, id, &mut entry);
    if let Some(entry) = entry {
        cache.push(entry);
    }
    // shortcut: keep 32 recent cursors; prune by active IDs if larger concurrent sets need caching.
    if cache.len() > 32 {
        cache.remove(0);
    }
    result
}

fn read_cached(home: &Path, id: &str, cache: &mut Option<Entry>) -> Result<ChatMetrics, String> {
    let (path, data) = catalog(home, id)?;
    let log = match rollout_log::open(Path::new(&path)) {
        Ok(log) => log,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let segments = crate::preview::metrics_segments(home, id, Path::new(&path))?;
            rollout_log::open(&segments.last().ok_or("无法定位对话日志")?.0)
                .map_err(|e| e.to_string())?
        }
        Err(error) => return Err(error.to_string()),
    };
    let stamp = log.stamp.clone();
    let scope = forecast_scope(home);
    if let Some(entry) = cache
        .as_mut()
        .filter(|entry| entry.home == home && entry.id == id && entry.forecast_scope != scope)
    {
        entry.recent.requests.clear();
        entry.recent.excluded.clear();
        entry.recent.skip = entry
            .parser
            .order
            .last()
            .and_then(|id| entry.parser.turns.get(id))
            .map_or(0, |state| state.turn.requests.len());
        entry.snapshot.recent_speed = None;
        entry.forecast_scope = scope.clone();
    }
    let matching = cache
        .as_ref()
        .filter(|entry| entry.id == id && entry.home == home)
        .filter(|entry| {
            entry
                .dependencies
                .iter()
                .all(|stamp| rollout_log::open(&stamp.path).is_ok_and(|log| log.stamp == *stamp))
        });
    if let Some(entry) = matching.filter(|entry| entry.stamp == stamp) {
        let mut snapshot = entry.snapshot.clone();
        snapshot.as_of = data.as_of;
        snapshot.title = data.title;
        super::timing::advance(&mut snapshot.summary, data.as_of);
        for turn in &mut snapshot.turns {
            super::timing::advance(&mut turn.metrics, data.as_of);
        }
        return Ok(snapshot);
    }
    let append = matching.is_some_and(|entry| {
        !log.compressed
            && entry.stamp.path == stamp.path
            && entry.stamp.created == stamp.created
            && stamp.len > entry.stamp.len
            && guard(&stamp.path, entry.offset).is_ok_and(|bytes| bytes == entry.guard)
    });
    let mut entry = if append {
        cache.take().unwrap()
    } else {
        let end = if log.compressed { u64::MAX } else { stamp.len };
        let mut segments = vec![(stamp.path.clone(), end)];
        let mut index = 0;
        let mut window = 64 * 1024;
        let (parser, recent, offset) = loop {
            let (first, limit) = &segments[index];
            let first_log = rollout_log::open(first).map_err(|e| e.to_string())?;
            let from = if first_log.compressed {
                0
            } else {
                limit.saturating_sub(window)
            };
            let mut parser = Parser::new(id);
            let mut recent = Recent::default();
            let mut offset = 0;
            let start = if from == 0 {
                Some(0)
            } else {
                forecast_start(first, from, *limit, id, &mut parser, &mut recent)?
            };
            if let Some(start) = start {
                for (i, (file, end)) in segments[index..].iter().enumerate() {
                    offset = feed(
                        &mut parser,
                        &mut recent,
                        file,
                        if i == 0 { start } else { 0 },
                        *end,
                    )?;
                }
                let turns = parser.clone().finish().0;
                if let Some(turn) = turns.last() {
                    recent.capture(turn);
                }
                if (recent.requests.len() == 3 || recent.changed_known_config)
                    && from != 0
                    && recent.previous_turn.is_some()
                    && turns.last().is_some_and(|turn| turn.started_at.is_some())
                {
                    break (parser, recent, offset);
                }
            }
            if from > 0 {
                window = window.saturating_mul(2);
                continue;
            }
            if index == 0 && segments.len() == 1 {
                let mut header = String::new();
                BufReader::new(first_log.reader_at(0).map_err(|e| e.to_string())?)
                    .read_line(&mut header)
                    .map_err(|e| e.to_string())?;
                let chained = serde_json::from_str::<Value>(&header)
                    .ok()
                    .is_some_and(|v| v["payload"]["history_base"].is_object());
                if chained {
                    match crate::preview::metrics_segments(home, id, Path::new(&path)) {
                        Ok(chain) => {
                            segments = chain;
                            segments.last_mut().unwrap().1 = end;
                            index = segments.len() - 1;
                        }
                        Err(error) if parser.order.is_empty() => return Err(error),
                        Err(_) => {}
                    }
                }
            }
            if index == 0 {
                break (parser, recent, offset);
            }
            index -= 1;
            window = 64 * 1024;
        };
        let dependencies = segments[index..segments.len() - 1]
            .iter()
            .map(|(file, _)| {
                rollout_log::open(file)
                    .map(|log| log.stamp)
                    .map_err(|e| e.to_string())
            })
            .collect::<Result<_, _>>()?;
        Entry {
            home: home.into(),
            id: id.into(),
            stamp: stamp.clone(),
            dependencies,
            offset,
            guard: vec![],
            parser,
            snapshot: data.clone(),
            recent,
            forecast_scope: scope,
        }
    };
    if append {
        entry.offset = feed(
            &mut entry.parser,
            &mut entry.recent,
            &stamp.path,
            entry.offset,
            stamp.len,
        )?;
    }
    entry.stamp = stamp;
    entry.guard = if log.compressed {
        vec![]
    } else {
        guard(&entry.stamp.path, entry.offset)?
    };
    entry.snapshot = snapshot(data, &entry.parser, &mut entry.recent);
    let result = entry.snapshot.clone();
    *cache = Some(entry);
    Ok(result)
}

fn guard(path: &Path, offset: u64) -> Result<Vec<u8>, String> {
    let start = offset.saturating_sub(128);
    let mut bytes = vec![];
    rollout_log::open(path)
        .and_then(|log| log.reader_at(start))
        .and_then(|reader| reader.take(offset - start).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn own_start(line: &str, id: &str, active: &mut String) -> bool {
    if !line.contains("task_started") && !line.contains("session_meta") && !line.contains(id) {
        return false;
    }
    let Ok(record) = serde_json::from_str::<Value>(line) else {
        return false;
    };
    let p = &record["payload"];
    if record["type"] == "session_meta" {
        *active = text(&p["id"]).into();
        return false;
    }
    let explicit = p["thread_id"].as_str();
    if explicit == Some(id) {
        *active = id.into();
    }
    record["type"] == "event_msg"
        && p["type"] == "task_started"
        && p["turn_id"].as_str().is_some()
        && (explicit == Some(id) || explicit.is_none() && active == id)
}

// Start at a complete own turn with a known preceding settings event. A tail
// beginning mid-turn cannot establish timing or the effective service tier.
fn forecast_start(
    path: &Path,
    from: u64,
    end: u64,
    id: &str,
    parser: &mut Parser,
    recent: &mut Recent,
) -> Result<Option<u64>, String> {
    let log = rollout_log::open(path).map_err(|e| e.to_string())?;
    let mut reader = BufReader::new(
        log.reader_at(from)
            .map_err(|e| e.to_string())?
            .take(end - from),
    );
    let mut offset = from
        + reader
            .read_until(b'\n', &mut Vec::new())
            .map_err(|e| e.to_string())? as u64;
    let mut line = String::new();
    let mut owner = String::new();
    let mut settings = None;
    loop {
        line.clear();
        let len = reader.read_line(&mut line).map_err(|e| e.to_string())?;
        if len == 0 || !line.ends_with('\n') {
            return Ok(None);
        }
        if own_start(&line, id, &mut owner) {
            if let Some(tier) = settings {
                parser.service_tier = tier;
                recent.config.service_tier = parser.service_tier.clone();
                return Ok(Some(offset));
            }
        } else if line.contains("thread_settings_applied") {
            if let Ok(record) = serde_json::from_str::<Value>(&line) {
                let p = &record["payload"];
                if record["type"] == "event_msg"
                    && p["type"] == "thread_settings_applied"
                    && p["thread_id"]
                        .as_str()
                        .map_or(owner == id, |thread| thread == id)
                {
                    settings = Some(
                        p["thread_settings"]["service_tier"]
                            .as_str()
                            .map(str::to_owned),
                    );
                }
            }
        }
        if owner != id {
            settings = None;
        }
        offset += len as u64;
    }
}

fn feed(
    parser: &mut Parser,
    recent: &mut Recent,
    path: &Path,
    start: u64,
    end: u64,
) -> Result<u64, String> {
    let mut reader = BufReader::new(
        rollout_log::open(path)
            .and_then(|log| log.reader_at(start))
            .map_err(|e| e.to_string())?
            .take(end.saturating_sub(start)),
    );
    let mut offset = start;
    let mut line = String::new();
    loop {
        line.clear();
        let len = reader.read_line(&mut line).map_err(|e| e.to_string())?;
        // Leave partial records for the next append; they must not spoil a settled sample.
        if len == 0 || !line.ends_with('\n') {
            break;
        }
        offset += len as u64;
        match serde_json::from_str::<Value>(&line) {
            Ok(record) => {
                let p = &record["payload"];
                let own = p["thread_id"]
                    .as_str()
                    .map_or(parser.active_thread == parser.id, |id| id == parser.id);
                let boundary = record["type"] == "turn_context"
                    || record["type"] == "event_msg" && p["type"] == "task_started";
                let turn = p["turn_id"].as_str().or_else(|| {
                    p["internal_chat_message_metadata_passthrough"]["turn_id"].as_str()
                });
                if own
                    && !boundary
                    && turn.is_some_and(|turn| {
                        parser.order.last().is_some_and(|current| current != turn)
                    })
                {
                    continue;
                }
                if own && boundary {
                    if let Some(turn) = turn {
                        if parser.order.last().is_some_and(|old| old != turn) {
                            let old = parser.clone().finish().0.pop();
                            recent.previous_turn = old
                                .as_ref()
                                .filter(|turn| turn.started_at.is_some())
                                .map(PreviousTurnSpeed::from);
                            if let Some(old) = &old {
                                recent.capture(old);
                            }
                            recent.skip = 0;
                            recent.excluded.clear();
                            *parser = Parser::new(&parser.id);
                            parser.service_tier = recent.config.service_tier.clone();
                        }
                    }
                }
                if own && record["type"] == "turn_context" {
                    let skip = parser
                        .order
                        .last()
                        .and_then(|id| parser.turns.get(id))
                        .map_or(0, |state| state.turn.requests.len());
                    recent.configure(
                        SpeedConfig {
                            model: p["model"].as_str().map(str::to_owned),
                            effort: p["effort"].as_str().map(str::to_owned),
                            service_tier: recent.config.service_tier.clone(),
                        },
                        skip,
                    );
                }
                if own && record["type"] == "event_msg" && p["type"] == "thread_settings_applied" {
                    let skip = parser
                        .order
                        .last()
                        .and_then(|id| parser.turns.get(id))
                        .map_or(0, |state| state.turn.requests.len());
                    recent.configure(
                        SpeedConfig {
                            service_tier: p["thread_settings"]["service_tier"]
                                .as_str()
                                .map(str::to_owned),
                            ..recent.config.clone()
                        },
                        skip,
                    );
                }
                if own && record["type"] == "compacted" {
                    if let Some(id) = p["compaction_response_id"].as_str() {
                        recent.excluded.insert(id.into());
                        recent.requests.retain(|request| request.response_id != id);
                    }
                }
                parser.apply(record);
            }
            Err(_) => parser.bad_line(),
        }
    }
    Ok(offset)
}

fn snapshot(mut data: ChatMetrics, parser: &Parser, recent: &mut Recent) -> ChatMetrics {
    let (mut turns, _, _, warnings, complete) = parser.clone().finish_at(data.as_of);
    data.usage_batches = turns
        .iter()
        .map(|t| (t.model.clone(), t.service_tier.clone(), t.requests.clone()))
        .collect();
    data.complete = complete;
    data.warnings = warnings;
    if let Some(mut turn) = turns.pop() {
        recent.capture(&turn);
        data.latest_request = turn.latest_request.clone();
        data.recent_speed = recent.estimate();
        data.latest_turn_id = Some(turn.turn_id.clone());
        data.effort = turn.effort.clone();
        turn.previous_turn_speed = recent
            .previous_turn
            .clone()
            .filter(|previous| previous.speed.is_some());
        let metrics = turn.metrics.clone();
        turn.requests = turn.requests.last().cloned().into_iter().collect();
        turn.activities.clear();
        turn.metrics = metrics.clone();
        data.summary = metrics;
        data.turns = vec![turn];
    }
    data
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::Write;

    #[test]
    fn selected_older_turn_keeps_its_settled_request_after_later_turns() {
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            started("earlier"),
        ];
        records.extend(request("earlier", "earlier-response", 2000, 3000, 50));
        records.push(json!({"type":"event_msg","timestamp":"1970-01-01T00:00:04Z","payload":{"type":"task_complete","turn_id":"earlier","duration_ms":2900,"time_to_first_token_ms":1234}}));
        records.push(started("later"));
        records.extend(request("later", "later-response", 5000, 6000, 200));
        let (dir, _) = fixture(&records);
        let data = super::super::read_latest(dir.path(), "main", Some("earlier")).unwrap();
        assert_eq!(data.latest_turn_id.as_deref(), Some("later"));
        let earlier = data
            .turns
            .iter()
            .find(|turn| turn.turn_id == "earlier")
            .unwrap();
        assert_eq!(earlier.metrics.ttft_ms, Some(1234.0));
        assert_eq!(
            earlier.latest_request.as_ref().unwrap().output_tokens,
            Some(50)
        );
        assert_eq!(
            data.latest_request.as_ref().unwrap().output_tokens,
            Some(200)
        );
        let repeated = super::super::read_latest(dir.path(), "main", Some("earlier")).unwrap();
        assert_eq!(
            repeated
                .turns
                .iter()
                .find(|turn| turn.turn_id == "earlier")
                .unwrap()
                .latest_request
                .as_ref()
                .unwrap()
                .output_tokens,
            Some(50)
        );
        let absent = super::super::read_latest(dir.path(), "main", Some("no-such-turn")).unwrap();
        assert!(absent
            .turns
            .iter()
            .all(|turn| turn.turn_id != "no-such-turn"));
    }

    #[test]
    #[ignore = "read-only replay; requires CODEX_PANE_VERIFY_METRICS_THREAD and CODEX_PANE_VERIFY_METRICS_TURN"]
    fn live_selected_turn_with_later_history() {
        let home = crate::source::codex_home().unwrap();
        let id = std::env::var("CODEX_PANE_VERIFY_METRICS_THREAD").unwrap();
        let selected = std::env::var("CODEX_PANE_VERIFY_METRICS_TURN").unwrap();
        let data = super::super::read_latest(&home, &id, Some(&selected)).unwrap();
        let turn = data
            .turns
            .iter()
            .find(|turn| turn.turn_id == selected)
            .unwrap();
        let request = turn.latest_request.as_ref().unwrap();
        println!("selected={} latest={} duration={:?} ttft={:?} count={} last_output={:?} last_input={:?} cache={:?} request_speed={:?}",selected,data.latest_turn_id.as_deref().unwrap_or(""),turn.metrics.duration_ms,turn.metrics.ttft_ms,turn.metrics.request_count,request.output_tokens,request.input_tokens,request.cache_hit_rate,request.request_speed);
        assert_ne!(data.latest_turn_id.as_deref(), Some(selected.as_str()));
        assert_eq!(turn.metrics.duration_ms, Some(17665));
        assert_eq!(turn.metrics.ttft_ms, Some(4264.0));
        println!(
            "model_wait_ms={:?} model_elapsed_ms={:?}",
            turn.metrics.model_wait_ms, turn.metrics.model_elapsed_ms
        );
        assert!(turn.metrics.model_wait_ms.is_some());
        assert!(turn.metrics.model_wait_ms <= turn.metrics.model_elapsed_ms);
        assert_eq!(request.output_tokens, Some(63));
        assert_eq!(request.input_tokens, Some(95320));
        assert!((request.cache_hit_rate.unwrap() - 95104.0 / 95320.0).abs() < 0.0000001);
        assert_eq!(request.request_speed.unwrap().round(), 10.0);
    }

    fn fixture(records: &[Value]) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("sessions")).unwrap();
        let path = dir.path().join("sessions/rollout-main_fragment.jsonl");
        std::fs::write(&path, lines(records)).unwrap();
        let db = Connection::open(dir.path().join("state_5.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE threads(id TEXT,rollout_path TEXT,title TEXT,cwd TEXT,model TEXT,archived INTEGER,created_at INTEGER,updated_at INTEGER)").unwrap();
        db.execute(
            "INSERT INTO threads VALUES('main',?1,'test',NULL,'test-model',0,1,2)",
            [path.to_str().unwrap()],
        )
        .unwrap();
        (dir, path)
    }
    fn lines(records: &[Value]) -> String {
        records.iter().map(|record| format!("{record}\n")).collect()
    }
    fn started(turn: &str) -> Value {
        json!({"type":"event_msg","timestamp":"1970-01-01T00:00:01.100Z","payload":{"type":"task_started","turn_id":turn}})
    }
    fn request(turn: &str, id: &str, start: i64, end: i64, output: u64) -> Vec<Value> {
        vec![
            json!({"type":"event_msg","payload":{"type":"item_completed","thread_id":"main","turn_id":turn,"started_at_ms":start,"completed_at_ms":end,"item":{"type":"AgentMessage","id":id}}}),
            json!({"type":"token_usage_record","payload":{"thread_id":"main","turn_id":turn,"response_id":id,"usage":{"input_tokens":100,"cached_input_tokens":90,"output_tokens":output,"reasoning_output_tokens":0,"total_tokens":100+output}}}),
        ]
    }
    fn append(path: &Path, records: &[Value]) {
        write!(
            std::fs::File::options().append(true).open(path).unwrap(),
            "{}",
            lines(records)
        )
        .unwrap();
    }

    #[test]
    fn latest_status_speed_retains_only_the_adjacent_turn() {
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            started("previous"),
        ];
        records.extend(request("previous", "a", 2000, 3100, 76));
        records.last_mut().unwrap()["timestamp"] = json!("1970-01-01T00:00:03.100Z");
        records.push(json!({"type":"event_msg","timestamp":"1970-01-01T00:00:03.500Z","payload":{"type":"task_complete","turn_id":"previous","completed_at":3}}));
        records.push(json!({"type":"ignored","padding":"x".repeat(80_000)}));
        records.push(json!({"type":"event_msg","timestamp":"1970-01-01T00:00:04.100Z","payload":{"type":"task_started","turn_id":"current"}}));
        let (dir, path) = fixture(&records);
        let mut cache = None;
        let early = read_cached(dir.path(), "main", &mut cache).unwrap();
        let current = &early.turns[0];
        assert_eq!(current.recent_request_speed, None);
        let previous = current.previous_turn_speed.as_ref().unwrap();
        assert_eq!(previous.speed, Some(38.0));
        assert_eq!(previous.ended_at, Some(3500));
        assert_eq!(current.observed_start_at, Some(4100));

        let mut first = request("current", "b", 4500, 5000, 45);
        first.last_mut().unwrap()["timestamp"] = json!("1970-01-01T00:00:05.100Z");
        append(&path, &first);
        let settled = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(settled.turns[0].recent_request_speed, Some(45.0));

        append(
            &path,
            &[
                json!({"type":"event_msg","timestamp":"1970-01-01T00:00:06Z","payload":{"type":"task_started","turn_id":"empty"}}),
                json!({"type":"event_msg","timestamp":"1970-01-01T00:00:07Z","payload":{"type":"task_started","turn_id":"new"}}),
            ],
        );
        let next = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(next.latest_turn_id.as_deref(), Some("new"));
        assert!(next.turns[0].previous_turn_speed.is_none());
    }

    #[test]
    fn unchanged_log_advances_silent_wait_but_not_started_output() {
        let (dir, _) = fixture(&[started("turn")]);
        let mut cache = None;
        read_cached(dir.path(), "main", &mut cache).unwrap();
        let stamp = cache.as_ref().unwrap().stamp.clone();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as i64;
        for waiting in [true, false] {
            let entry = cache.as_mut().unwrap();
            for metrics in std::iter::once(&mut entry.snapshot.summary).chain(
                entry
                    .snapshot
                    .turns
                    .iter_mut()
                    .map(|turn| &mut turn.metrics),
            ) {
                metrics.model_observed_at = Some(now - 19000);
                metrics.model_wait_ms = Some(1000);
                metrics.model_elapsed_ms = Some(1000);
                metrics.model_active = true;
                metrics.model_waiting = waiting;
            }
            let data = read_cached(dir.path(), "main", &mut cache).unwrap();
            for metrics in [&data.summary, &data.turns[0].metrics] {
                if waiting {
                    assert!((20000..21000).contains(&metrics.model_wait_ms.unwrap()));
                } else {
                    assert_eq!(metrics.model_wait_ms, Some(1000));
                }
            }
            assert_eq!(
                cache.as_ref().unwrap().stamp,
                stamp,
                "no log append or parser replay"
            );
        }
    }

    #[test]
    fn cold_forecast_restores_pre_turn_tier_and_switches_to_settled_speed() {
        let settings = |tier| json!({"type":"event_msg","payload":{"thread_id":"main","type":"thread_settings_applied","thread_settings":{"service_tier":tier}}});
        let ctx = |id| json!({"type":"turn_context","payload":{"turn_id":id,"model":"model","effort":"high"}});
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            json!({"type":"ignored","padding":"x".repeat(80000)}),
            settings("default"),
            started("one"),
            ctx("one"),
        ];
        records.extend(request("one", "r1", 2000, 3000, 20));
        records.extend(request("one", "r2", 4000, 5000, 30));
        records.extend(request("one", "r3", 6000, 7000, 40));
        records.extend([settings("default"), started("two"), ctx("two")]);
        let (dir, path) = fixture(&records);
        let mut cache = None;
        let early = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(early.summary.token_speed, None);
        let estimate = early.recent_speed.unwrap();
        assert_eq!(estimate.config.service_tier.as_deref(), Some("default"));
        assert_eq!((estimate.samples, estimate.token_speed), (3, 30.0));
        append(&path, &request("two", "first", 8000, 9000, 81));
        let measured = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(measured.summary.token_speed, Some(80.0));
        append(
            &path,
            &[settings("priority"), started("three"), ctx("three")],
        );
        assert!(read_cached(dir.path(), "main", &mut cache)
            .unwrap()
            .recent_speed
            .is_none());
        assert!(read_cached(dir.path(), "main", &mut None)
            .unwrap()
            .recent_speed
            .is_none());
    }

    #[test]
    fn recent_speed_weights_three_own_samples_without_changing_latest_metrics() {
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            started("turn"),
            json!({"type":"turn_context","payload":{"turn_id":"turn","model":"model","effort":"high"}}),
        ];
        records.extend(request("turn", "a", 2000, 3000, 100));
        records.extend(request("turn", "b", 4000, 13000, 100));
        let (dir, path) = fixture(&records);
        let mut cache = None;
        let data = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(
            data.latest_request.as_ref().unwrap().token_speed,
            Some(11.0)
        );
        assert_eq!(
            data.summary.token_speed,
            Some(19.8),
            "turn statistics keep their whole scope"
        );
        assert_eq!(
            data.recent_speed.unwrap().token_speed,
            20.0,
            "weight valid generation time, not per-request speeds"
        );
        append(&path, &request("turn", "c", 14000, 15000, 41));
        append(&path, &request("turn", "d", 16000, 17000, 101));
        let data = read_cached(dir.path(), "main", &mut cache).unwrap();
        let estimate = data.recent_speed.unwrap();
        assert_eq!(estimate.samples, 3);
        assert_eq!(estimate.token_speed, 22.0);
        let duplicate = request("turn", "d", 16000, 17000, 101).pop().unwrap();
        append(&path, &[duplicate]);
        let repeated = read_cached(dir.path(), "main", &mut cache)
            .unwrap()
            .recent_speed
            .unwrap();
        assert_eq!(repeated.token_speed, estimate.token_speed);
        assert_eq!(repeated.samples, 3);
        append(
            &path,
            &[
                started("next"),
                json!({"type":"turn_context","payload":{"turn_id":"next","model":"model","effort":"high"}}),
            ],
        );
        let next = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert!(
            next.summary.token_speed.is_none(),
            "the selected chat still needs a current-turn settled request"
        );
        assert_eq!(
            next.recent_speed.unwrap().token_speed,
            estimate.token_speed,
            "only the forecast reuses same-configuration samples"
        );
        append(
            &path,
            &[
                json!({"type":"turn_context","payload":{"turn_id":"next","model":"other","effort":"high"}}),
            ],
        );
        assert!(read_cached(dir.path(), "main", &mut cache)
            .unwrap()
            .recent_speed
            .is_none());
        let mut child = request("next", "child", 18000, 19000, 10001);
        for record in &mut child {
            record["payload"]["thread_id"] = json!("child");
        }
        append(&path, &child);
        assert!(read_cached(dir.path(), "main", &mut cache)
            .unwrap()
            .recent_speed
            .is_none());
        append(&path, &request("next", "new-model", 20000, 21000, 21));
        assert_eq!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .recent_speed
                .unwrap()
                .token_speed,
            21.0
        );
        append(
            &path,
            &[
                json!({"type":"event_msg","payload":{"type":"thread_settings_applied","thread_settings":{"service_tier":"priority"}}}),
            ],
        );
        assert!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .recent_speed
                .is_none(),
            "Fast settings cannot reuse Standard samples"
        );
    }
    #[test]
    fn compaction_mirrors_inheritance_and_format_changes_preserve_only_normal_samples() {
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            started("turn"),
            json!({"type":"turn_context","payload":{"turn_id":"turn","model":"model"}}),
        ];
        records.extend(request("turn", "a", 2000, 3000, 100));
        records.extend(request("turn", "b", 4000, 13000, 100));
        let (dir, path) = fixture(&records);
        let mut cache = None;
        assert_eq!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .recent_speed
                .unwrap()
                .token_speed,
            20.0
        );
        let compact = request("turn", "compaction-request", 14000, 16000, 900);
        append(&path, &compact);
        append(
            &path,
            &[
                json!({"type":"compacted","payload":{"compaction_response_id":"compaction-request"}}),
                compact.last().unwrap().clone(),
            ],
        );
        let mut foreign = request("turn", "child", 17000, 18000, 10000);
        for value in &mut foreign {
            value["payload"]["thread_id"] = json!("child");
        }
        append(&path, &foreign);
        append(
            &path,
            &[json!({"type":"session_meta","payload":{"id":"ancestor"}})],
        );
        let mut inherited = request("turn", "inherited", 19000, 20000, 10000);
        for value in &mut inherited {
            value["payload"]
                .as_object_mut()
                .unwrap()
                .remove("thread_id");
        }
        append(&path, &inherited);
        append(
            &path,
            &[json!({"type":"session_meta","payload":{"id":"main"}})],
        );
        let before = read_cached(dir.path(), "main", &mut cache)
            .unwrap()
            .recent_speed
            .unwrap();
        assert_eq!(before.samples, 2);
        assert_eq!(before.token_speed, 20.0);
        crate::rollout_log::compress_fixture(&path);
        let after = read_cached(dir.path(), "main", &mut cache)
            .unwrap()
            .recent_speed
            .unwrap();
        assert_eq!(after.samples, 2);
        assert_eq!(
            after.token_speed, 20.0,
            "completed compaction and JSONL/ZST replay restore the pre-compaction normal samples"
        );
        rollout_log::read_stats(true);
        read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(rollout_log::read_stats(false).bytes, 0);
    }
    #[test]
    fn account_and_auth_changes_clear_forecasts_without_changing_measured_requests() {
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            started("turn"),
            json!({"type":"turn_context","payload":{"turn_id":"turn","model":"model"}}),
        ];
        records.extend(request("turn", "before", 2000, 3000, 100));
        let (dir, path) = fixture(&records);
        let mut cache = None;
        let first = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(first.recent_speed.unwrap().token_speed, 100.0);
        crate::usage::context::confirm(dir.path(), Some("account-a")).unwrap();
        let changed = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert!(changed.recent_speed.is_none());
        assert_eq!(changed.summary.token_speed, first.summary.token_speed);
        let a = request("turn", "account-a-request", 4000, 5000, 31);
        append(&path, &a);
        assert_eq!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .recent_speed
                .unwrap()
                .token_speed,
            31.0
        );
        crate::usage::context::confirm(dir.path(), Some("account-b")).unwrap();
        assert!(read_cached(dir.path(), "main", &mut cache)
            .unwrap()
            .recent_speed
            .is_none());
        append(&path, &[a.last().unwrap().clone()]);
        assert!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .recent_speed
                .is_none(),
            "a previous-account mirror is not a new forecast sample"
        );
        append(&path, &request("turn", "account-b-request", 6000, 7000, 41));
        assert_eq!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .recent_speed
                .unwrap()
                .token_speed,
            41.0
        );
        std::fs::write(dir.path().join("auth.json"), "{}").unwrap();
        assert!(read_cached(dir.path(), "main", &mut cache)
            .unwrap()
            .recent_speed
            .is_none());
    }
    #[test]
    fn latest_valid_request_follows_appends_interruptions_and_new_turns() {
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            started("old"),
        ];
        records.extend(request("old", "history", 1200, 1300, 1001));
        records.push(started("turn"));
        records.extend(request("turn", "first", 2000, 3000, 31));
        let (dir, path) = fixture(&records);
        let mut cache = None;
        let first = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(first.turns.len(), 1);
        assert_eq!(first.summary.token_speed, Some(30.0));
        assert_eq!(first.summary.ttft_ms, Some(900.0));
        append(&path, &request("turn", "latest", 9000, 10000, 101));
        let mut foreign = request("turn", "child", 11000, 12000, 9001);
        for record in &mut foreign {
            record["payload"]["thread_id"] = json!("child");
        }
        append(&path, &foreign);
        // A usage record without output timing is not a substitute for a valid sample.
        append(&path, &request("turn", "invalid", 0, 0, 301));
        append(
            &path,
            &[
                json!({"type":"event_msg","payload":{"type":"turn_aborted","turn_id":"turn","time_to_first_token_ms":800}}),
            ],
        );
        let latest = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(latest.summary.token_speed, Some(65.0));
        assert_eq!(latest.summary.output_tokens, Some(433));
        assert_eq!(
            latest.latest_request.as_ref().unwrap().token_speed,
            None,
            "latest settled request with missing timing remains unknown"
        );
        assert_eq!(latest.summary.cache_hit_rate, Some(0.9));
        assert_eq!(
            latest.summary.ttft_ms,
            Some(800.0),
            "turn TTFT stays attached to the turn, not a later request"
        );
        assert_eq!(latest.turns[0].requests[0].response_id, "invalid");
        assert_eq!(latest.turns[0].status, "interrupted");
        assert!(
            latest
                .usage_batches
                .iter()
                .map(|(_, _, r)| r.len())
                .sum::<usize>()
                >= 2,
            "usage reuse must retain all settled requests even though the speed UI selects one"
        );
        assert!(latest.subagents.is_empty() && latest.tools.is_empty());
        crate::usage::context::confirm(dir.path(), Some("reuse-test")).unwrap();
        crate::usage::costs::reuse(dir.path(), &latest).unwrap();
        let usage = serde_json::to_value(
            crate::usage::costs::report(dir.path(), Default::default()).unwrap(),
        )
        .unwrap();
        assert!(
            usage["totals"]["requests"].as_u64().unwrap() >= 2,
            "the single-request speed view must not truncate persisted consumption"
        );
        assert_eq!(cache.as_ref().unwrap().parser.order, vec!["turn"]);
        append(
            &path,
            &request("old", "late-old-response", 11000, 12000, 901),
        );
        append(
            &path,
            &[json!({"type":"event_msg","payload":{"type":"task_complete","turn_id":"old"}})],
        );
        let late_old = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(late_old.latest_turn_id.as_deref(), Some("turn"));
        assert_eq!(late_old.turns[0].status, "interrupted");
        assert_eq!(late_old.summary.output_tokens, Some(433));
        let offset = cache.as_ref().unwrap().offset;
        write!(
            std::fs::File::options().append(true).open(&path).unwrap(),
            "{{\"type\":"
        )
        .unwrap();
        let partial = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(partial.summary.token_speed, Some(65.0));
        assert_eq!(cache.as_ref().unwrap().offset, offset);
        writeln!(
            std::fs::File::options().append(true).open(&path).unwrap(),
            "\"ignored\"}}"
        )
        .unwrap();
        append(&path, &[started("new-without-samples")]);
        assert_eq!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .summary
                .token_speed,
            None
        );
        // Replacing the rollout must invalidate the old request even if it was cached.
        std::fs::write(&path, lines(&[started("next")])).unwrap();
        let next = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(next.latest_turn_id.as_deref(), Some("next"));
        assert_eq!(next.summary.token_speed, None);
        append(&path, &request("next", "new", 20000, 21000, 51));
        assert_eq!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .summary
                .token_speed,
            Some(50.0)
        );
        crate::rollout_log::compress_fixture(&path);
        let compressed = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(compressed.summary.token_speed, Some(50.0));
        assert_eq!(
            read_cached(dir.path(), "main", &mut cache)
                .unwrap()
                .summary
                .token_speed,
            Some(50.0)
        );
    }

    #[test]
    fn interleaved_conversations_retain_their_cursors_and_current_titles() {
        let mut records = vec![started("turn")];
        records.extend(request("turn", "first", 2000, 3000, 31));
        let (first, first_path) = fixture(&records);
        let (second, _) = fixture(&records);
        let mut cache = vec![];
        read_multiple(first.path(), "main", &mut cache).unwrap();
        let first_offset = cache[0].offset;
        read_multiple(second.path(), "main", &mut cache).unwrap();
        assert_eq!(cache.len(), 2);
        assert_eq!(cache[0].offset, first_offset);
        append(&first_path, &request("turn", "next", 4000, 5000, 101));
        assert_eq!(
            read_multiple(first.path(), "main", &mut cache)
                .unwrap()
                .summary
                .token_speed,
            Some(65.0)
        );
        assert_eq!(
            read_multiple(second.path(), "main", &mut cache)
                .unwrap()
                .summary
                .token_speed,
            Some(30.0)
        );
        let catalog = Connection::open(first.path().join("state_5.sqlite")).unwrap();
        catalog
            .execute_batch(
                "ALTER TABLE threads ADD COLUMN name TEXT; UPDATE threads SET name='Renamed chat';",
            )
            .unwrap();
        assert_eq!(
            read_multiple(first.path(), "main", &mut cache)
                .unwrap()
                .title,
            "Renamed chat"
        );
        assert_eq!(cache.len(), 2);
    }

    #[test]
    fn continuation_keeps_tool_wait_and_inherited_usage_out() {
        let mut parent = vec![
            json!({"type":"session_meta","payload":{"id":"parent"}}),
            started("inherited"),
        ];
        parent.extend(request("inherited", "inherited-response", 1200, 1300, 9001));
        parent.push(json!({"type":"event_msg","payload":{"type":"thread_settings_applied","thread_id":"main"}}));
        parent.push(started("turn"));
        parent.extend(request("turn", "first", 2000, 3000, 31));
        parent.push(json!({"type":"response_item","timestamp":"1970-01-01T00:00:04Z","payload":{"type":"function_call","call_id":"tool","name":"tool"}}));
        parent.push(json!({"type":"token_usage_record","payload":{"thread_id":"main","turn_id":"turn","response_id":"tool-request","usage":{"input_tokens":100,"cached_input_tokens":90,"output_tokens":10,"reasoning_output_tokens":0,"total_tokens":110}}}));
        let (dir, path) = fixture(&parent);
        let end = std::fs::metadata(&path).unwrap().len();
        crate::rollout_log::compress_fixture(&path);
        let current = dir.path().join("sessions/rollout-main_next.jsonl");
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main","history_base":{"thread_id":"fragment","end_byte_offset":end,"end_ordinal_exclusive":100}}}),
            json!({"type":"turn_context","payload":{"turn_id":"turn"}}),
            json!({"type":"response_item","timestamp":"1970-01-01T00:00:08Z","payload":{"type":"function_call_output","turn_id":"turn","call_id":"tool"}}),
        ];
        records.extend(request("turn", "after-tool", 9000, 10000, 101));
        std::fs::write(&current, lines(&records)).unwrap();
        Connection::open(dir.path().join("state_5.sqlite"))
            .unwrap()
            .execute(
                "UPDATE threads SET rollout_path=?1",
                [current.to_str().unwrap()],
            )
            .unwrap();
        let mut cache = None;
        let latest = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(latest.summary.output_tokens, Some(142));
        assert_eq!(
            latest.latest_request.as_ref().unwrap().output_tokens,
            Some(101)
        );
        assert_eq!(
            latest.latest_request.as_ref().unwrap().token_speed,
            Some(100.0)
        );
        assert_eq!(latest.latest_request.as_ref().unwrap().ttft_ms, None);
        assert_eq!(latest.turns.len(), 1);
        assert_eq!(latest.turns[0].turn_id, "turn");
        assert_eq!(
            cache.as_ref().unwrap().parser.turns["turn"]
                .turn
                .requests
                .len(),
            3
        );
        assert!(cache.as_ref().unwrap().parser.calls["tool"].end.is_some());
        // A new turn appended to a continuation no longer needs old turn statistics.
        append(&current, &[started("next")]);
        let next = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(next.summary.token_speed, None);
        assert_eq!(cache.as_ref().unwrap().parser.order, vec!["next"]);
    }

    #[test]
    fn larger_replacement_is_not_treated_as_an_append() {
        let mut records = vec![started("old")];
        records.extend(request("old", "old-response", 2000, 3000, 31));
        let (dir, path) = fixture(&records);
        let mut cache = None;
        read_cached(dir.path(), "main", &mut cache).unwrap();
        let mut replacement = vec![started("replacement")];
        replacement.extend(request("replacement", "fresh", 4000, 5000, 201));
        replacement.push(json!({"type":"response_item","payload":{"type":"message","content":[{"text":"task_started 归档对话 ".repeat(5000)}]}}));
        std::fs::write(&path, lines(&replacement)).unwrap();
        let latest = read_cached(dir.path(), "main", &mut cache).unwrap();
        assert_eq!(latest.latest_turn_id.as_deref(), Some("replacement"));
        assert_eq!(latest.summary.token_speed, Some(200.0));
        assert_eq!(latest.turns[0].requests[0].response_id, "fresh");
        assert_eq!(cache.as_ref().unwrap().parser.order, vec!["replacement"]);
        assert!(
            latest.recent_speed.is_none(),
            "a reset log cannot inherit the previous forecast window"
        );
    }

    #[test]
    #[ignore = "reads local metrics; requires CODEX_PANE_VERIFY_METRICS_THREAD"]
    fn local_latest_request_matches_full_history() {
        let id = std::env::var("CODEX_PANE_VERIFY_METRICS_THREAD").unwrap();
        let home = crate::source::codex_home().unwrap();
        let mut cursor = None;
        let latest = read_cached(&home, &id, &mut cursor).unwrap();
        let full = read_at(&home, &id, false).unwrap();
        if let Some(estimate) = &latest.recent_speed {
            let requests = &cursor.as_ref().unwrap().recent.requests;
            assert!(requests.len() <= 3);
            assert_eq!(
                requests
                    .iter()
                    .map(|r| &r.response_id)
                    .collect::<HashSet<_>>()
                    .len(),
                requests.len()
            );
            let mut output = 0;
            let mut duration = 0;
            for request in requests {
                let expected = full
                    .turns
                    .iter()
                    .flat_map(|t| &t.requests)
                    .find(|r| r.response_id == request.response_id)
                    .unwrap();
                assert!(expected.included);
                assert_eq!(
                    (request.output_tokens, request.start_ms, request.end_ms),
                    (expected.output_tokens, expected.start_ms, expected.end_ms)
                );
                output += expected.output_tokens.unwrap();
                duration += expected.end_ms.unwrap() - expected.start_ms.unwrap();
            }
            assert_eq!(
                estimate.token_speed,
                output as f64 * 1000.0 / duration as f64
            );
            println!(
                "forecast_samples={} output={} generation_ms={} forecast_tps={} config={:?}",
                requests.len(),
                output,
                duration,
                estimate.token_speed,
                estimate.config
            );
        }
        assert!(latest.turns.len() <= 1 && latest.subagents.is_empty());
        if let Some(turn) = latest.turns.first() {
            let full_turn = full
                .turns
                .iter()
                .find(|t| t.turn_id == turn.turn_id)
                .unwrap();
            if let Some(request) = turn.requests.first() {
                let (index, expected) = full_turn
                    .requests
                    .iter()
                    .enumerate()
                    .find(|(_, r)| r.response_id == request.response_id)
                    .unwrap();
                assert!(expected.included);
                let metrics = summarize(std::slice::from_ref(expected));
                assert_eq!(latest.summary.token_speed, metrics.token_speed);
                assert_eq!(latest.summary.input_tokens, metrics.input_tokens);
                assert_eq!(latest.summary.cache_hit_rate, metrics.cache_hit_rate);
                if index != 0 {
                    assert_eq!(latest.summary.ttft_ms, None);
                }
                println!(
                    "turn={} response={} metrics={}",
                    turn.turn_id,
                    request.response_id,
                    serde_json::to_string(&latest.summary).unwrap()
                );
            } else {
                assert_eq!(latest.summary.token_speed, None);
                println!("turn={} settled_speed=none", turn.turn_id);
            }
        }
    }
}
