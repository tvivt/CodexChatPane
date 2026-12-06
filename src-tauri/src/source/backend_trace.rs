use super::{
    backend_boundary, AppServerInstance, AppServerProbe, ChatSnapshot, ProbeFailure, SourceSnapshot,
};
use crate::diagnostics::{Level, Logger};
use serde_json::{json, Value};
use std::collections::HashMap;
use time::{OffsetDateTime, UtcOffset};

type Boundary = (AppServerInstance, i64);

#[derive(Clone, Debug)]
pub(crate) struct Observation {
    at: OffsetDateTime,
    phase: &'static str,
    previous: Option<Boundary>,
    seen: Option<AppServerProbe>,
    result: Result<Boundary, ProbeFailure>,
}

impl Observation {
    pub(super) fn capture(
        phase: &'static str,
        previous: Option<Boundary>,
        probe: impl FnOnce(Option<Boundary>) -> Result<AppServerProbe, ProbeFailure>,
        last_run: impl FnOnce() -> Option<i64>,
    ) -> Self {
        let at = OffsetDateTime::now_utc();
        let observed = probe(previous);
        Self {
            at,
            phase,
            previous,
            seen: observed.ok(),
            result: observed.and_then(|probe| {
                backend_boundary(previous, probe, last_run).map(|cutoff| (probe.instance, cutoff))
            }),
        }
    }

    pub(super) fn apply(self, snapshot: &mut SourceSnapshot) -> Option<i64> {
        snapshot.backend = self.result.ok().or(self.previous);
        snapshot.checkpoint_repair_pending |= self.corrected_starts().is_some();
        let cutoff = self.result.ok().map(|(_, cutoff)| cutoff);
        snapshot.backend_observation = Some(self);
        cutoff
    }

    pub(super) fn corrected_starts(&self) -> Option<std::ops::Range<i64>> {
        let (_, old) = self.previous?;
        let (_, current) = self.result.ok()?;
        (current < old).then_some(current..old)
    }

    pub(super) fn recheck_starts(&self) -> Option<std::ops::Range<i64>> {
        if self.previous.is_none() {
            self.result.ok().map(|(_, cutoff)| cutoff..i64::MAX)
        } else {
            self.corrected_starts()
        }
    }
}

struct Outage {
    first_probe: u64,
    reason: ProbeFailure,
    attempts: u64,
    recovery_probe: Option<u64>,
}

#[derive(Default)]
pub(crate) struct Journal {
    sequence: u64,
    outage: Option<Outage>,
}

#[derive(Clone, Copy)]
pub(crate) enum Apply<'a> {
    Catalog,
    Activity(&'a [ChatSnapshot]),
    ReadFailed,
}

impl Journal {
    pub(crate) fn record(
        &mut self,
        logger: &Logger,
        before: Option<&SourceSnapshot>,
        after: &mut SourceSnapshot,
        applied: Apply<'_>,
        batch: Option<u64>,
    ) {
        let Some(check) = after.backend_observation.take() else {
            return;
        };
        self.sequence += 1;
        let before = before.filter(|old| old.source_identity == after.source_identity);
        if before.is_none() {
            self.outage = None;
        }
        let failure = check.result.err();
        let replacement = check
            .previous
            .zip(check.result.ok())
            .and_then(|((old, _), (new, _))| {
                if old.desktop.is_some() && old.desktop != new.desktop {
                    Some("desktop_replaced")
                } else if check.corrected_starts().is_some() {
                    Some("backend_binding_corrected")
                } else if !old.same_process(new) {
                    Some("backend_restarted")
                } else {
                    None
                }
            });
        let mut prior_attempts = None;
        let mut recovery_probe = None;
        let (event, outage_id) = if let Some(reason) = failure {
            let mut event = Some("unavailable");
            let gap = self.outage.get_or_insert_with(|| Outage {
                first_probe: self.sequence,
                reason,
                attempts: 0,
                recovery_probe: None,
            });
            if gap.attempts > 0 {
                event = (gap.reason != reason).then_some("reason_changed");
                if gap.recovery_probe.take().is_some() && event.is_none() {
                    event = Some("unavailable_again");
                }
                if event.is_some() {
                    prior_attempts = Some(gap.attempts);
                }
            }
            gap.attempts += 1;
            gap.reason = reason;
            (event, Some(gap.first_probe))
        } else if matches!(applied, Apply::ReadFailed) {
            let Some(gap) = self.outage.as_mut() else {
                return;
            };
            if gap.recovery_probe.is_some() {
                return;
            }
            gap.recovery_probe = Some(self.sequence);
            prior_attempts = Some(gap.attempts);
            (Some("recovery_pending_apply"), Some(gap.first_probe))
        } else if let Some(gap) = self.outage.take() {
            prior_attempts = Some(gap.attempts);
            recovery_probe = gap.recovery_probe;
            (Some("recovered"), Some(gap.first_probe))
        } else {
            let repaired = matches!(applied, Apply::Activity(_))
                && after.checkpoint_repair_pending
                && after.activity_pending.is_empty()
                && before.is_some_and(|old| !old.activity_pending.is_empty());
            (
                replacement.or(repaired.then_some("backend_repair_applied")),
                None,
            )
        };
        if event.is_none() && (failure.is_none() || matches!(applied, Apply::ReadFailed)) {
            return;
        }
        let level = if failure.is_some() {
            Level::Warn
        } else {
            Level::Info
        };
        if !logger.enabled(level) {
            return;
        }
        let process = std::process::id();
        let probe = format!("{process}-{}", self.sequence);
        let outage = outage_id.map(|id| format!("{process}-{id}"));
        let at = check.at.to_offset(UtcOffset::from_hms(8, 0, 0).unwrap());
        let at = format!(
            "{}T{:02}:{:02}:{:02}.{:03}+08:00",
            at.date(),
            at.hour(),
            at.minute(),
            at.second(),
            at.millisecond()
        );
        let cutoff = check.result.ok().map(|(_, cutoff)| cutoff);
        let (all, changed) = match applied {
            Apply::ReadFailed => (&[][..], &[][..]),
            _ if event.is_some() => (after.chats.as_slice(), &[][..]),
            Apply::Activity(changed) => (&[][..], changed),
            Apply::Catalog => (&[][..], &[][..]),
        };
        let old: HashMap<_, _> = before
            .into_iter()
            .flat_map(|snapshot| {
                snapshot
                    .chats
                    .iter()
                    .filter(|chat| chat.working || snapshot.unverified_runs.contains(&chat.id))
                    .map(|chat| (chat.id.as_str(), chat))
            })
            .collect();
        let mut decisions = Vec::new();
        for chat in all.iter().map(std::sync::Arc::as_ref).chain(changed) {
            let previous = old.get(chat.id.as_str()).copied();
            let pending = after.unverified_runs.contains(&chat.id);
            let previous_pending = before.is_some_and(|old| old.unverified_runs.contains(&chat.id));
            let prior = previous.map(|chat| Work::chat(chat, previous_pending));
            if let Some(decision) = decision(
                prior,
                Work::chat(chat, pending),
                cutoff,
                event.is_some(),
                failure.is_some(),
            ) {
                decisions.push(decision);
            }
        }
        let old_agents: HashMap<_, _> = before
            .into_iter()
            .flat_map(|snapshot| {
                snapshot
                    .agent_catalog
                    .iter()
                    .filter(|agent| agent.activity.working || agent.activity.unverified_work)
                    .map(|agent| (agent.id.as_str(), agent))
            })
            .collect();
        let agents = if matches!(applied, Apply::ReadFailed) {
            &[][..]
        } else {
            &after.agent_catalog
        };
        for agent in agents {
            let previous = old_agents
                .get(agent.id.as_str())
                .map(|agent| Work::agent(agent));
            if let Some(decision) = decision(
                previous,
                Work::agent(agent),
                cutoff,
                event.is_some(),
                failure.is_some(),
            ) {
                decisions.push(decision);
            }
        }
        if event.is_none() && decisions.is_empty() {
            return;
        }
        let log = json!({
            "probe": probe, "outage": outage, "at_bjt": at, "phase": check.phase, "batch": batch,
            "activity_read_failed": matches!(applied, Apply::ReadFailed),
            "recovery_probe": recovery_probe.map(|id| format!("{process}-{id}")),
            "result": event.unwrap_or("still_unavailable"), "transition": replacement,
            "prior_attempts": prior_attempts, "cutoff_ms": cutoff,
            "previous": check.previous.map(|(server, cutoff)| json!({"instance": server, "cutoff_ms": cutoff})),
            "observed": check.seen.map(|probe| probe.instance),
            "exited_desktop": check.seen.and_then(|probe| probe.exited_desktop),
            "failure": failure.map(|reason| json!({
                "step": reason.step, "pid": reason.pid, "desktop": reason.desktop,
                "system": reason.system.map(|(kind, code)| json!({"kind": kind, "code": code})),
            })),
            "decisions": decisions,
        });
        logger.log(level, format!("backend_probe {log}"));
    }
}

#[derive(Clone, Copy)]
struct Work<'a> {
    id: &'a str,
    turn: Option<&'a str>,
    status: Option<&'a str>,
    started: Option<i64>,
    working: bool,
    pending: bool,
}

impl<'a> Work<'a> {
    fn chat(chat: &'a ChatSnapshot, pending: bool) -> Self {
        Self {
            id: &chat.id,
            turn: chat.turn_id.as_deref(),
            status: chat.execution_status.as_deref(),
            started: chat.execution_started_at.or(chat.turn_started_at),
            working: chat.working,
            pending,
        }
    }

    fn agent(agent: &'a super::speed_agents::Agent) -> Self {
        let activity = &agent.activity;
        Self {
            id: &agent.id,
            turn: activity.turn_id.as_deref(),
            status: activity.execution_status.as_deref(),
            started: activity.execution_started_at.or(activity.turn_started_at),
            working: activity.working,
            pending: activity.unverified_work,
        }
    }
}

fn decision(
    old: Option<Work<'_>>,
    now: Work<'_>,
    cutoff: Option<i64>,
    report_stable: bool,
    unavailable: bool,
) -> Option<Value> {
    let same = old.filter(|old| old.turn.is_some() && old.turn == now.turn);
    let (item, action, reason) = if now.working {
        if same.is_some_and(|old| old.working) {
            if !report_stable {
                return None;
            }
            (
                now,
                "kept_working",
                if unavailable {
                    "confirmed_same_turn_probe_unavailable"
                } else {
                    "backend_verified_same_turn"
                },
            )
        } else {
            (now, "confirmed_working", "verified_backend_boundary")
        }
    } else if let Some(old) =
        same.filter(|_| matches!(now.status, Some("completed" | "interrupted" | "failed")))
    {
        (old, "cleared", now.status.unwrap())
    } else if let Some(old) = old.filter(|_| !now.pending || same.is_none()) {
        let reason = if same.is_none() && now.turn.is_some() {
            "turn_replaced"
        } else if cutoff
            .zip(old.started)
            .is_some_and(|(cutoff, started)| started < cutoff)
        {
            "before_backend_boundary"
        } else {
            "no_current_work_evidence"
        };
        (old, "cleared", reason)
    } else if now.pending && (report_stable || same.is_none_or(|old| !old.pending)) {
        (now, "deferred", "await_verified_backend")
    } else {
        return None;
    };
    Some(
        json!({"chat": item.id, "turn": item.turn, "started_ms": item.started, "action": action, "reason": reason}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        desktop_logs::DesktopInstance,
        source::{refresh_activities_at, refresh_trace, scan_catalog_at},
    };
    use rusqlite::Connection;
    use std::{fs, path::Path};

    #[test]
    fn default_log_correlates_real_refresh_decisions_and_deduplicates_an_outage() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        let log = home.join("pane.log");
        let logger = Logger::new(log.clone(), Level::Info);
        let catalog = Connection::open(home.join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,project_id TEXT,thread_source TEXT,source TEXT);
            INSERT INTO threads VALUES('a','private-title',NULL,1,2,0,'','', 'agent_created_thread','vscode'),('b','Private',NULL,1,2,0,'','', 'agent_created_thread','vscode');").unwrap();
        let rollout = home.join("a.jsonl");
        fs::write(
            rollout.with_extension("jsonl.zst"),
            b"corrupt compressed fixture",
        )
        .unwrap();
        catalog
            .execute(
                "UPDATE threads SET rollout_path=?1 WHERE id='a'",
                [rollout.to_str().unwrap()],
            )
            .unwrap();
        fs::write(home.join(".codex-global-state.json"), "{}").unwrap();
        let db = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,duration_ms INTEGER,first_user_item_id TEXT); CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,created_at_ms INTEGER);
            INSERT INTO thread_turns VALUES('a','run-a',1,'inProgress',1796042000,NULL,NULL,NULL);").unwrap();
        let mut snapshot = scan_catalog_at(home).unwrap();
        let mut journal = Journal::default();
        let instance = AppServerInstance {
            pid: 20,
            started_at: 1796041000,
            desktop: Some(DesktopInstance {
                pid: 10,
                started_ms: 1796040800000,
            }),
        };
        let checked = |instance| {
            Ok(AppServerProbe {
                instance,
                exited_desktop: None,
            })
        };
        let failure = Err(ProbeFailure {
            pid: Some(20),
            system: Some(("win32", 5)),
            ..ProbeFailure::at("app_server_started")
        });
        let read = |journal: &mut Journal, snapshot: &mut SourceSnapshot, probe, batch| {
            let before = snapshot.clone();
            let observation = Observation::capture(
                "refresh",
                before.backend,
                |_| probe,
                || {
                    before
                        .chats
                        .iter()
                        .filter(|chat| chat.working)
                        .filter_map(|chat| chat.execution_started_at)
                        .max()
                },
            );
            let cutoff = observation.apply(snapshot);
            let update =
                refresh_activities_at(snapshot, &["a".into()], &["a".into()], true, home, cutoff)
                    .unwrap();
            journal.record(
                &logger,
                Some(&before),
                snapshot,
                Apply::Activity(&update.chats),
                Some(batch),
            );
            refresh_trace::Reads::record(&logger, snapshot, Some(batch));
        };
        read(&mut journal, &mut snapshot, checked(instance), 1);
        for batch in 2..102 {
            read(&mut journal, &mut snapshot, failure, batch);
        }
        db.execute_batch("INSERT INTO thread_turns VALUES('b','run-b',1,'inProgress',1796042100,NULL,NULL,NULL);").unwrap();
        read(
            &mut journal,
            &mut snapshot,
            Err(ProbeFailure::at("desktop_ambiguous")),
            102,
        );
        db.execute_batch("UPDATE thread_turns SET status='completed',completed_at=1796042200 WHERE thread_id='a';").unwrap();
        read(
            &mut journal,
            &mut snapshot,
            Err(ProbeFailure::at("desktop_ambiguous")),
            103,
        );
        for batch in 104..108 {
            let mut rejected = snapshot.clone();
            Observation::capture("refresh", snapshot.backend, |_| checked(instance), || None)
                .apply(&mut rejected);
            journal.record(
                &logger,
                Some(&snapshot),
                &mut rejected,
                Apply::ReadFailed,
                Some(batch),
            );
        }
        fs::write(&rollout, "").unwrap();
        read(&mut journal, &mut snapshot, checked(instance), 108);
        read(
            &mut journal,
            &mut snapshot,
            checked(AppServerInstance {
                pid: 21,
                started_at: 1796042300,
                ..instance
            }),
            109,
        );
        let output = fs::read_to_string(&log).unwrap();
        let probes: Vec<Value> = output
            .lines()
            .filter_map(|line| line.split_once("backend_probe "))
            .map(|(_, json)| serde_json::from_str(json).unwrap())
            .collect();
        assert_eq!(probes.len(), 6, "{output}");
        assert_eq!(probes[0]["result"], "unavailable");
        assert_eq!(probes[0]["failure"]["system"]["code"], 5);
        assert_eq!(
            probes[0]["decisions"][0]["reason"],
            "confirmed_same_turn_probe_unavailable"
        );
        assert_eq!(probes[1]["result"], "reason_changed");
        assert_eq!(probes[1]["prior_attempts"], 100);
        assert!(probes[1]["decisions"]
            .as_array()
            .unwrap()
            .iter()
            .any(|row| row["turn"] == "run-b" && row["action"] == "deferred"));
        assert_eq!(probes[2]["decisions"][0]["turn"], "run-a");
        assert_eq!(probes[2]["decisions"][0]["reason"], "completed");
        assert_eq!(probes[3]["result"], "recovery_pending_apply");
        assert_eq!(probes[3]["activity_read_failed"], true);
        assert_eq!(probes[3]["outage"], probes[0]["outage"]);
        assert_eq!(probes[4]["result"], "recovered");
        assert_eq!(probes[4]["outage"], probes[0]["outage"]);
        assert_eq!(probes[4]["recovery_probe"], probes[3]["probe"]);
        assert_eq!(probes[4]["prior_attempts"], 102);
        assert_eq!(probes[4]["decisions"][0]["turn"], "run-b");
        assert_eq!(probes[4]["decisions"][0]["started_ms"], 1796042100000_i64);
        assert_eq!(
            probes[5]["decisions"][0]["reason"],
            "before_backend_boundary"
        );
        assert!(probes
            .iter()
            .all(|entry| entry["at_bjt"].as_str().unwrap().ends_with("+08:00")));
        let rollout_lines = output
            .lines()
            .filter(|line| line.contains("rollout_read"))
            .collect::<Vec<_>>();
        assert_eq!(rollout_lines.len(), 3);
        assert!(
            rollout_lines[0].contains("\"source\":\"rollout_zst\"")
                && rollout_lines[0].contains("\"fallback\":\"working\""),
            "{output}"
        );
        assert!(rollout_lines[1].contains("\"fallback\":\"completed\""));
        assert!(rollout_lines[2].contains("result=recovered"));
        assert!(
            !output.contains("private-title") && !output.contains("corrupt compressed fixture")
        );
        if let Some(path) = std::env::var_os("PANE_DIAGNOSTICS_SAMPLE") {
            fs::write(Path::new(&path), &output).unwrap();
        }
    }
}
