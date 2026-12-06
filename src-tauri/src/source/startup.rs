use super::*;
use crate::rollout_log::{self, Stamp};
use std::time::{Duration, SystemTime};

const VERSION: u32 = 2;
const MAX_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Deserialize, Serialize)]
struct Checkpoint {
    version: u32,
    identity: (PathBuf, Option<SystemTime>),
    dates: activity_dates::Dates,
    summaries: HashMap<String, HistorySummary>,
    chats: HashMap<String, SavedChat>,
    #[serde(default)]
    backend: Option<(crate::desktop_logs::AppServerInstance, i64)>,
}

#[derive(Deserialize, Serialize)]
struct SavedChat {
    stamp: Option<Stamp>,
    activity: ThreadActivity,
    input_at: i64,
}

fn path(home: &Path) -> PathBuf {
    home.join(".codex-chat-pane/startup-activity-v1.json")
}

pub(super) fn stamp(path: &Path) -> Option<Stamp> {
    if path.as_os_str().is_empty() {
        return None;
    }
    let plain = rollout_log::logical_path(path);
    for path in [plain.clone(), plain.with_extension("jsonl.zst")] {
        if let Ok(metadata) = fs::metadata(&path) {
            return Some(Stamp {
                path,
                len: metadata.len(),
                modified: metadata.modified().ok(),
                created: metadata.created().ok(),
            });
        }
    }
    None
}

fn load(
    snapshot: &SourceSnapshot,
    home: &Path,
    cache_home: &Path,
) -> Result<(Checkpoint, HashSet<String>), String> {
    use std::io::Read;
    let mut file = fs::File::open(path(cache_home)).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            "missing".into()
        } else {
            format!("open {}", crate::diagnostics::io_error(&error))
        }
    })?;
    let meta = file
        .metadata()
        .map_err(|error| format!("metadata {}", crate::diagnostics::io_error(&error)))?;
    if meta.len() > MAX_BYTES {
        return Err("oversize".into());
    }
    let mut bytes = Vec::new();
    file.by_ref()
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("read {}", crate::diagnostics::io_error(&error)))?;
    let saved: Checkpoint = serde_json::from_slice(&bytes).map_err(|error| {
        #[derive(Deserialize)]
        struct Header {
            version: u32,
        }
        if serde_json::from_slice::<Header>(&bytes).is_ok_and(|header| header.version != VERSION) {
            return "version_mismatch".into();
        }
        format!(
            "corrupt category={:?} line={} column={}",
            error.classify(),
            error.line(),
            error.column()
        )
    })?;
    if saved.version != VERSION {
        return Err("version_mismatch".into());
    }
    if Some(&saved.identity) != snapshot.source_identity.as_ref() {
        return Err("source_identity_mismatch".into());
    }
    let changed = saved
        .dates
        .changes(&home.join("thread_history_1.sqlite"))
        .ok_or("history_checkpoint_unusable")?;
    Ok((saved, changed.into_iter().collect()))
}

pub(super) fn seed(snapshot: &mut SourceSnapshot, home: &Path) {
    seed_using(snapshot, home, home, probe_backend, None);
}

#[cfg(test)]
fn seed_at(snapshot: &mut SourceSnapshot, home: &Path, cache_home: &Path, cutoff: Option<i64>) {
    let probe = snapshot.backend.map(|(instance, _)| AppServerProbe {
        instance,
        exited_desktop: None,
    });
    seed_using(
        snapshot,
        home,
        cache_home,
        |_| probe.ok_or(ProbeFailure::at("fixture_unknown")),
        cutoff.filter(|_| probe.is_none()),
    );
}

pub(super) fn seed_using(
    snapshot: &mut SourceSnapshot,
    home: &Path,
    cache_home: &Path,
    probe: impl FnOnce(Option<(AppServerInstance, i64)>) -> Result<AppServerProbe, ProbeFailure>,
    fallback_cutoff: Option<i64>,
) {
    let history = home.join("thread_history_1.sqlite");
    let cached = load(snapshot, home, cache_home);
    snapshot.refresh_reads.checkpoint =
        Some(cached.as_ref().map(|_| ()).map_err(|error| error.clone()));
    let mut cached = cached.ok();
    let previous = cached.as_ref().and_then(|(cache, _)| cache.backend);
    let observation = backend_trace::Observation::capture("startup", previous, probe, || {
        cached
            .as_ref()?
            .0
            .chats
            .values()
            .filter(|chat| chat.activity.working)
            .filter_map(|chat| chat.activity.execution_started_at)
            .max()
    });
    let corrected = observation.corrected_starts();
    let cutoff = observation.apply(snapshot).or(fallback_cutoff);
    let summaries = read_history_summaries(&history).unwrap_or_default();
    for chat in &mut snapshot.chats {
        let chat = Arc::make_mut(chat);
        let owner = rollout_log::fragment_id(&chat.rollout_path).unwrap_or(&chat.id);
        let current_stamp = stamp(&chat.rollout_path);
        let summary = summaries
            .get(owner)
            .map(|summary| (owner, summary))
            .or_else(|| {
                summaries
                    .get(&chat.id)
                    .map(|summary| (chat.id.as_str(), summary))
            });
        let pending = summary
            .filter(|_| cutoff.is_none())
            .map(|(owner, row)| from_summary(owner, row, None))
            .filter(|turn| {
                turn.needs_backend_confirmation(snapshot.backend.map(|(_, floor)| floor))
            });
        if let Some((cache, changed)) = &mut cached {
            if let Some(mut old) = cache.chats.remove(&chat.id) {
                let replaced = match (&old.stamp, &current_stamp) {
                    (Some(old), Some(now)) => {
                        old.path != now.path
                            || old.created != now.created
                            || now.len < old.len
                            || (now.len == old.len && old.modified != now.modified)
                    }
                    (Some(_), None) => true,
                    _ => false,
                };
                let changed = changed.contains(owner)
                    || changed.contains(&chat.id)
                    || summaries.get(owner) != cache.summaries.get(owner)
                    || summaries.get(&chat.id) != cache.summaries.get(&chat.id)
                    || old.stamp != current_stamp;
                let repair = corrected.as_ref().is_some_and(|interval| {
                    summary.is_some_and(|(_, row)| summary_starts_in(row, interval))
                        || old
                            .activity
                            .turn_started_at
                            .is_some_and(|start| interval.contains(&start))
                            && old.activity.turn_ended_at.is_none()
                            && !old.activity.finished()
                });
                if old.activity.working || changed || repair {
                    snapshot.activity_pending.push(chat.id.clone());
                }
                if replaced {
                    continue;
                }
                if old.activity.working || changed || repair {
                    if let Some((owner, summary)) = summary {
                        let current = from_summary(owner, summary, cutoff);
                        if repair
                            && current.working
                            && old.activity.turn_id == current.turn_id
                            && old.activity.turn_owner == current.turn_owner
                            && old.activity.turn_ended_at.is_none()
                            && !old.activity.finished()
                        {
                            old.activity.working = true;
                            old.activity.execution_started_at = current.execution_started_at;
                            old.activity.execution_status = current.execution_status;
                            old.activity.execution_ms = None;
                        } else if activity_is_current(&current, &old.activity)
                            && (current.turn_id != old.activity.turn_id
                                || current.working != old.activity.working
                                || current.execution_status != old.activity.execution_status)
                        {
                            old.activity.turn_id = current.turn_id;
                            old.activity.turn_started_at = current.turn_started_at;
                            old.activity.turn_ended_at = current.turn_ended_at;
                            old.activity.turn_owner = current.turn_owner;
                            old.activity.working = current.working;
                            old.activity.execution_started_at = current.execution_started_at;
                            old.activity.execution_status = current.execution_status;
                            old.activity.execution_ms = current.execution_ms;
                            old.activity.activity_at = current.activity_at;
                            old.activity.date_at = old.activity.date_at.max(current.date_at);
                            old.activity.metrics_revision = None;
                            old.activity.diagnostic = None;
                        }
                    } else if old.activity.working && (changed || old.stamp.is_none()) {
                        old.activity.working = false;
                        old.activity.execution_started_at = None;
                        old.activity.execution_status = None;
                    }
                }
                // A checkpoint by itself cannot authenticate the backend after Pane restarts.
                old.activity.reconcile_working(None, cutoff);
                if old.activity.turn_ended_at.is_none() {
                    old.activity.turn_ended_at = summary
                        .filter(|(_, row)| {
                            old.activity.turn_id.as_ref() == Some(&row.0) && row.1 != "inProgress"
                        })
                        .and_then(|(_, row)| row.3)
                        .filter(|end| *end > 0)
                        .map(seconds_or_millis);
                }
                if pending
                    .as_ref()
                    .is_some_and(|turn| activity_is_current(turn, &old.activity))
                {
                    snapshot.unverified_runs.insert(chat.id.clone());
                }
                chat.last_input_at = old.input_at;
                apply(chat, old.activity);
                if let Some(stamp) = old.stamp {
                    snapshot.startup_stamps.insert(chat.id.clone(), stamp);
                }
                continue;
            }
            snapshot.activity_pending.push(chat.id.clone());
        }
        if pending.is_some() {
            snapshot.unverified_runs.insert(chat.id.clone());
        }
        if let Some((owner, summary)) = summary {
            apply(chat, from_summary(owner, summary, cutoff));
        }
        if let Some(stamp) = current_stamp {
            snapshot.startup_stamps.insert(chat.id.clone(), stamp);
        }
    }
    if let Some((cached, _)) = cached {
        snapshot.activity_dates = Arc::new(cached.dates);
        snapshot.history_summaries = Arc::new(cached.summaries);
        snapshot.history_loaded = true;
    }
}

pub(super) fn from_summary(
    owner: &str,
    summary: &HistorySummary,
    cutoff: Option<i64>,
) -> ThreadActivity {
    let (turn, status, start, end, duration, _) = summary;
    let start = start.filter(|start| *start > 0).map(seconds_or_millis);
    let end = end.filter(|end| *end > 0).map(seconds_or_millis);
    let working = status == "inProgress"
        && start
            .zip(cutoff)
            .is_some_and(|(start, cutoff)| start >= seconds_or_millis(cutoff));
    let at = end.or(start).unwrap_or(0);
    ThreadActivity {
        turn_id: Some(turn.clone()),
        turn_started_at: start,
        turn_ended_at: end.filter(|_| status != "inProgress"),
        turn_owner: Some(owner.to_owned()),
        working,
        unverified_work: status == "inProgress" && cutoff.is_none(),
        execution_started_at: start.filter(|_| working),
        execution_ms: if !working && status != "interrupted" && start.is_some() {
            execution_duration(*duration, start, end)
        } else {
            None
        },
        execution_status: (working || status != "inProgress").then(|| status.clone()),
        activity_at: at,
        date_at: at,
        ..Default::default()
    }
}

pub(super) fn apply(chat: &mut ChatSnapshot, mut activity: ThreadActivity) {
    activity.close_finished_questions();
    chat.last_activity_at = activity.last_activity_at();
    chat.last_user_message_at = activity.last_user_message_at;
    chat.last_input_at = chat.last_input_at.max(chat.last_user_message_at);
    chat.turn_id = activity.turn_id;
    chat.turn_started_at = activity.turn_started_at;
    chat.turn_ended_at = activity.turn_ended_at;
    chat.turn_owner = activity.turn_owner;
    chat.metrics_revision = activity.metrics_revision;
    chat.working = activity.working;
    chat.waiting_for_input = activity.questions.is_pending();
    chat.questions = activity.questions;
    chat.execution_status = activity.execution_status;
    chat.execution_started_at = activity.execution_started_at;
    chat.execution_ms = activity.execution_ms;
    chat.activity_at = activity.activity_at;
    chat.diagnostic = activity.diagnostic;
    chat.activity_synced =
        activity.observed || chat.execution_status.is_some() || chat.waiting_for_input;
}

pub(crate) fn recent(
    snapshot: &mut SourceSnapshot,
    home: &Path,
    since: i64,
) -> Result<ActivityUpdate, String> {
    let dates = activity_dates::Dates::recent(&home.join("thread_history_1.sqlite"), since)?;
    let mut chats = Vec::new();
    for chat in &mut snapshot.chats {
        let owner = rollout_log::fragment_id(&chat.rollout_path).unwrap_or(&chat.id);
        let activity_at = dates
            .get(&chat.id)
            .max(dates.get(owner))
            .max(chat.last_activity_at);
        let input_at = dates
            .input_at(&chat.id)
            .max(dates.input_at(owner))
            .max(chat.last_input_at);
        if activity_at != chat.last_activity_at || input_at != chat.last_input_at {
            let chat = Arc::make_mut(chat);
            chat.last_activity_at = activity_at;
            chat.last_input_at = input_at;
            chats.push(chat.clone());
        }
    }
    Ok(ActivityUpdate {
        chats,
        projects: validate_project_paths(snapshot),
        startup_more: true,
        backend_recovery_pending: snapshot.backend_recovery_pending(),
        speed_agents: None,
    })
}

pub(crate) fn save(snapshot: &SourceSnapshot, home: &Path) -> Result<bool, String> {
    let Some(identity) = &snapshot.source_identity else {
        return Ok(false);
    };
    let path = path(home);
    if !snapshot.history_loaded {
        return Ok(false);
    }
    let defer = if snapshot.checkpoint_repair_pending {
        !snapshot.activity_pending.is_empty()
    } else {
        fs::metadata(&path)
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|m| m.elapsed().ok())
            .is_some_and(|age| age < Duration::from_secs(3))
    };
    if defer {
        return Ok(false);
    }
    let chats = snapshot
        .chats
        .iter()
        .map(|chat| {
            (
                chat.id.clone(),
                SavedChat {
                    stamp: snapshot.startup_stamps.get(&chat.id).cloned(),
                    input_at: chat.last_input_at,
                    activity: ThreadActivity {
                        turn_id: chat.turn_id.clone(),
                        turn_started_at: chat.turn_started_at,
                        turn_ended_at: chat.turn_ended_at,
                        turn_owner: chat.turn_owner.clone(),
                        metrics_revision: chat.metrics_revision.clone(),
                        working: chat.working,
                        questions: chat.questions.clone(),
                        last_user_message_at: chat.last_user_message_at,
                        execution_started_at: chat.execution_started_at,
                        execution_ms: chat.execution_ms,
                        execution_status: chat.execution_status.clone(),
                        activity_at: chat.activity_at,
                        date_at: chat.last_activity_at,
                        diagnostic: chat.diagnostic.clone().map(|mut diagnostic| {
                            diagnostic.message = "Codex 已记录异常".into();
                            diagnostic
                        }),
                        observed: chat.activity_synced,
                        ..Default::default()
                    },
                },
            )
        })
        .collect();
    let checkpoint = Checkpoint {
        version: VERSION,
        identity: identity.clone(),
        dates: snapshot.activity_dates.as_ref().clone(),
        summaries: snapshot.history_summaries.as_ref().clone(),
        chats,
        backend: snapshot.backend,
    };
    let bytes = serde_json::to_vec(&checkpoint)
        .map_err(|error| format!("serialize category={:?}", error.classify()))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("oversize".into());
    }
    let io_error = |step| {
        move |error: std::io::Error| format!("{step} {}", crate::diagnostics::io_error(&error))
    };
    fs::create_dir_all(path.parent().expect("checkpoint parent"))
        .map_err(io_error("create_directory"))?;
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes).map_err(io_error("write"))?;
    fs::rename(tmp, path).map_err(io_error("replace"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checkpoint_restores_unchanged_state_and_projects_only_new_receipts() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        let catalog = Connection::open(home.join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,project_id TEXT,thread_source TEXT,source TEXT); INSERT INTO threads VALUES('sender','Sender',NULL,1,2,0,'',NULL,'user','vscode'), ('receiver','Receiver',NULL,1,2,0,'',NULL,'agent_created_thread','vscode');").unwrap();
        fs::write(home.join(".codex-global-state.json"), "{}").unwrap();
        let db = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,duration_ms INTEGER,first_user_item_id TEXT); CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,rollout_ordinal INTEGER,updated_at_ordinal INTEGER,created_at_ms INTEGER,completed_at_ms INTEGER,item_json TEXT); CREATE TABLE thread_history_projection_state(thread_id TEXT,next_rollout_ordinal INTEGER,next_rollout_byte_offset INTEGER); INSERT INTO thread_history_projection_state VALUES('sender',4,800); INSERT INTO thread_turns VALUES('sender','work',1,'completed',10,20,10000,'input'); INSERT INTO thread_items VALUES('sender','work','userMessage',2,2,10000,NULL,'{\"type\":\"userMessage\",\"content\":[{\"type\":\"text\",\"text\":\"PRIVATE_FIXTURE_CONTENT\"}]}');").unwrap();
        let catalog_path = home.join("state_5.sqlite");
        let cold = || scan_path_mode(&catalog_path, home, None, true).unwrap();
        let mut original = cold();
        seed_at(&mut original, home, home, Some(1));
        assert_eq!(
            original.refresh_reads.checkpoint,
            Some(Err("missing".into()))
        );
        assert_eq!(
            original
                .chats
                .iter()
                .find(|c| c.id == "sender")
                .unwrap()
                .last_activity_at,
            20000
        );
        assert!(!original.history_loaded);
        refresh_activities_at(&mut original, &[], &[], true, home, Some(1)).unwrap();
        let sender = Arc::make_mut(
            original
                .chats
                .iter_mut()
                .find(|c| c.id == "sender")
                .unwrap(),
        );
        sender.questions.add("q1", 2, Some(21000));
        sender.waiting_for_input = true;
        save(&original, home).unwrap();
        let saved = fs::read_to_string(path(home)).unwrap();
        assert!(!saved.contains("PRIVATE_FIXTURE_CONTENT"));
        let mut warm = cold();
        seed_at(&mut warm, home, home, Some(1));
        assert_eq!(warm.refresh_reads.checkpoint, Some(Ok(())));
        assert!(warm.history_loaded && warm.activity_pending.is_empty());
        assert!(!warm
            .chats
            .iter()
            .find(|c| c.id == "sender")
            .unwrap()
            .questions
            .is_pending());
        let receipt = serde_json::json!({"server":"codex_app","tool":"send_message_to_thread","status":"completed","arguments":{"threadId":"receiver"},"result":{"content":[{"text":"{\"threadId\":\"receiver\"}"}]}});
        db.execute(
            "INSERT INTO thread_items VALUES('sender','work','mcpToolCall',4,4,22000,23000,?1)",
            [receipt.to_string()],
        )
        .unwrap();
        db.execute("UPDATE thread_history_projection_state SET next_rollout_ordinal=5,next_rollout_byte_offset=1000",[]).unwrap();
        let mut restarted = cold();
        seed_at(&mut restarted, home, home, Some(1));
        assert_eq!(restarted.activity_pending, ["sender"]);
        let out = refresh_activities_at(
            &mut restarted,
            &["sender".into()],
            &["sender".into()],
            true,
            home,
            Some(1),
        )
        .unwrap();
        let receiver = out.chats.iter().find(|chat| chat.id == "receiver").unwrap();
        assert_eq!(
            (
                receiver.last_activity_at,
                receiver.last_input_at,
                receiver.last_user_message_at
            ),
            (23000, 23000, 0)
        );
        let mut fresh = cold();
        seed_at(&mut fresh, home, &home.join("uncached"), Some(1));
        let early = recent(&mut fresh, home, 21000).unwrap();
        assert!(
            early.startup_more
                && early
                    .chats
                    .iter()
                    .any(|c| c.id == "receiver" && c.last_activity_at == 23000)
        );
        db.execute_batch("DELETE FROM thread_items WHERE item_type='mcpToolCall'; UPDATE thread_history_projection_state SET next_rollout_ordinal=4,next_rollout_byte_offset=700;").unwrap();
        let mut rewind = cold();
        seed_at(&mut rewind, home, home, Some(1));
        assert!(!rewind.history_loaded);
        let reset = refresh_activities_at(&mut restarted, &[], &[], true, home, Some(1)).unwrap();
        assert_eq!(
            reset
                .chats
                .iter()
                .find(|c| c.id == "receiver")
                .unwrap()
                .last_activity_at,
            0
        );
        use crate::desktop_logs::AppServerInstance;
        let active_cache = home.join("active-checkpoint");
        db.execute_batch("INSERT INTO thread_turns VALUES('receiver','active',1,'inProgress',1796042000,NULL,NULL,NULL); INSERT INTO thread_history_projection_state VALUES('receiver',2,200);").unwrap();
        let desktop = crate::desktop_logs::DesktopInstance {
            pid: 40,
            started_ms: 1796041800000,
        };
        let server = AppServerInstance {
            pid: 50,
            started_at: 1796041900,
            desktop: Some(desktop),
        };
        let probe = |instance| AppServerProbe {
            instance,
            exited_desktop: None,
        };
        let boundary = observe_backend(&mut restarted, Some(probe(server)));
        refresh_activities_at(&mut restarted, &[], &[], true, home, boundary).unwrap();
        assert!(restarted
            .chats
            .iter()
            .any(|chat| chat.id == "receiver" && chat.working));
        save(&restarted, &active_cache).unwrap();
        let known_restart = AppServerInstance {
            pid: 51,
            started_at: 1796042000,
            ..server
        };
        let foreign = AppServerInstance {
            desktop: Some(crate::desktop_logs::DesktopInstance {
                pid: 60,
                started_ms: 1796041950000,
            }),
            ..known_restart
        };
        for (observed, working) in [
            (Some(server), true),
            (None, false),
            (Some(known_restart), false),
            (Some(foreign), false),
        ] {
            let mut warm = cold();
            seed_using(
                &mut warm,
                home,
                &active_cache,
                |previous| {
                    assert_eq!(previous.map(|(instance, _)| instance), Some(server));
                    observed
                        .map(probe)
                        .ok_or(ProbeFailure::at("fixture_unknown"))
                },
                None,
            );
            assert!(warm.history_loaded);
            let receiver = warm
                .chats
                .iter()
                .find(|chat| chat.id == "receiver")
                .unwrap();
            assert_eq!(
                (receiver.working, receiver.execution_started_at),
                (working, working.then_some(1796042000000))
            );
            if observed.is_none() || observed == Some(foreign) {
                assert_eq!(warm.backend.map(|(instance, _)| instance), Some(server));
                assert!(warm.unverified_runs.contains("receiver"));
                let cutoff = observe_backend(&mut warm, Some(probe(server)));
                let recovered =
                    refresh_activities_at(&mut warm, &[], &[], false, home, cutoff).unwrap();
                assert!(recovered.chats.iter().any(|chat| chat.id == "receiver"
                    && chat.execution_started_at == Some(1796042000000)));
            }
        }
        let log = home.join("checkpoint-test.log");
        let logger = crate::diagnostics::Logger::new(log.clone(), crate::diagnostics::Level::Debug);
        let mut missing = cold();
        seed_at(&mut missing, home, &home.join("uncached"), Some(1));
        refresh_trace::Reads::record(&logger, &mut missing, Some(1));
        fs::write(path(home), "{broken").unwrap();
        for batch in 2..5 {
            let mut corrupt = cold();
            seed_at(&mut corrupt, home, home, Some(1));
            assert!(!corrupt.history_loaded);
            refresh_trace::Reads::record(&logger, &mut corrupt, Some(batch));
        }
        fs::write(path(home), r#"{"version":1}"#).unwrap();
        let mut outdated = cold();
        seed_at(&mut outdated, home, home, Some(1));
        assert_eq!(
            outdated.refresh_reads.checkpoint,
            Some(Err("version_mismatch".into()))
        );
        refresh_trace::Reads::record(&logger, &mut outdated, Some(5));
        let mut foreign: serde_json::Value = serde_json::from_str(&saved).unwrap();
        foreign["identity"][0] = serde_json::Value::String("different".into());
        fs::write(path(home), foreign.to_string()).unwrap();
        let mut other = cold();
        seed_at(&mut other, home, home, Some(1));
        assert_eq!(
            other.refresh_reads.checkpoint,
            Some(Err("source_identity_mismatch".into()))
        );
        refresh_trace::Reads::record(&logger, &mut other, Some(6));
        let unwritable = home.join("invalid-save-parent");
        fs::create_dir_all(&unwritable).unwrap();
        fs::write(unwritable.join(".codex-chat-pane"), "not a directory").unwrap();
        for batch in 7..10 {
            refresh_trace::checkpoint_saved(&logger, Some(batch), save(&restarted, &unwritable));
        }
        refresh_trace::checkpoint_saved(
            &logger,
            Some(10),
            save(&restarted, &home.join("new-valid-cache")),
        );
        let written = fs::read_to_string(log).unwrap();
        assert_eq!(written.lines().count(), 6, "{written}");
        assert!(
            written.contains("result=missing fallback=read_history")
                && written.contains("error=corrupt")
                && written.contains("result=version_mismatch")
                && written.contains("result=source_identity_mismatch")
                && written.contains("operation=save result=failed")
                && written.contains("operation=save result=recovered failed_attempts=3")
        );
    }

    #[test]
    #[ignore = "benchmarks real Codex history read-only with the checkpoint in a temp dir"]
    fn live_startup_checkpoint_profile() {
        let source = codex_home().unwrap();
        let scratch = tempfile::tempdir().unwrap();
        let cutoff = desktop_app_server_started_at();
        let now =
            time::OffsetDateTime::now_utc().to_offset(time::UtcOffset::from_hms(8, 0, 0).unwrap());
        let since = (now
            .date()
            .midnight()
            .assume_offset(now.offset())
            .unix_timestamp()
            - 2 * 86400)
            * 1000;
        let until = since + 3 * 86400000;
        let visible = |s: &SourceSnapshot| {
            s.chats
                .iter()
                .filter(|c| !c.archived && (since..until).contains(&c.last_activity_at))
                .map(|c| {
                    (
                        c.id.clone(),
                        c.working,
                        c.waiting_for_input,
                        c.execution_status.clone(),
                    )
                })
                .collect::<HashSet<_>>()
        };
        let read_catalog =
            || scan_path_mode(&source.join("state_5.sqlite"), &source, None, true).unwrap();
        let start = std::time::Instant::now();
        let mut baseline = read_catalog();
        refresh_activities_at(&mut baseline, &[], &[], true, &source, cutoff).unwrap();
        let baseline_ms = start.elapsed();
        let expected = visible(&baseline);
        let start = std::time::Instant::now();
        let mut cold = read_catalog();
        seed_at(&mut cold, &source, scratch.path(), cutoff);
        let first_rows = visible(&cold);
        let first = (start.elapsed(), first_rows.len(), first_rows == expected);
        recent(&mut cold, &source, since).unwrap();
        let staged_rows = visible(&cold);
        let staged = (start.elapsed(), staged_rows.len(), staged_rows == expected);
        refresh_activities_at(&mut cold, &[], &[], true, &source, cutoff).unwrap();
        let final_time = start.elapsed();
        save(&cold, scratch.path()).unwrap();
        let start = std::time::Instant::now();
        let mut warm = read_catalog();
        seed_at(&mut warm, &source, scratch.path(), cutoff);
        let warm_rows = visible(&warm);
        let warm_first = (start.elapsed(), warm_rows.len(), warm_rows == expected);
        let pending = warm.activity_pending.clone();
        refresh_activities_at(&mut warm, &pending, &pending, true, &source, cutoff).unwrap();
        let warm_final = start.elapsed();
        let cold_set = visible(&cold);
        let warm_set = visible(&warm);
        println!("3D catalog={}, baseline={baseline_ms:?}/{}; cold first {first:?}, recent {staged:?}, full {final_time:?}; warm first {warm_first:?}, final {warm_final:?}, rechecked {}; checkpoint {} bytes; same IDs+states cold={}, warm={}",warm.chats.len(),expected.len(),pending.len(),fs::metadata(path(scratch.path())).unwrap().len(),expected==cold_set,expected==warm_set);
        if expected != warm_set {
            println!(
                "warm difference {:?}",
                expected.symmetric_difference(&warm_set).collect::<Vec<_>>()
            );
        }
    }

    #[test]
    fn actual_end_is_available_only_for_finished_turns() {
        let start = 1_796_400_000;
        let completed = (
            "one".into(),
            "completed".into(),
            Some(start),
            Some(start + 162),
            None,
            None,
        );
        let activity = from_summary("main", &completed, Some(start));
        assert_eq!(activity.turn_ended_at, Some((start + 162) * 1000));
        assert_eq!(activity.execution_ms, Some(162_000));
        let missing_end = (
            "one".into(),
            "completed".into(),
            Some(start),
            None,
            None,
            None,
        );
        let activity = from_summary("main", &missing_end, Some(start));
        assert_eq!(activity.activity_at, start * 1000);
        assert_eq!(activity.turn_ended_at, None);
        let next = (
            "two".into(),
            "inProgress".into(),
            Some(start + 200),
            None,
            None,
            None,
        );
        let activity = from_summary("main", &next, Some(start));
        assert!(activity.working);
        assert_eq!(activity.turn_ended_at, None);
        assert_eq!(activity.execution_ms, None);
    }
}
