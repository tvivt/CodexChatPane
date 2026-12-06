use super::*;
use std::collections::VecDeque;

#[derive(Clone, Debug)]
pub(crate) struct Agent {
    pub(super) id: String,
    parent_id: String,
    title: String,
    path: PathBuf,
    updated_at: i64,
    closed: bool,
    pub(super) activity: ThreadActivity,
}

impl Agent {
    pub(super) fn awaiting_backend(&self) -> bool {
        !self.closed && self.activity.unverified_work
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeedAgent {
    id: String,
    parent_id: String,
    title: String,
    turn_id: Option<String>,
    working: bool,
    execution_status: Option<String>,
    metrics_revision: Option<String>,
    generation: Option<rollout::Generation>,
}

pub(super) fn catalog(
    db: &Connection,
    previous: Option<&[Agent]>,
    pending: &mut Vec<String>,
) -> Result<Vec<Agent>, String> {
    let edges = db
        .prepare("SELECT child_thread_id, parent_thread_id, status FROM thread_spawn_edges LIMIT 0")
        .is_ok();
    let source = if db.prepare("SELECT source FROM threads LIMIT 0").is_ok() {
        "t.source"
    } else {
        "NULL"
    };
    let nickname = if db
        .prepare("SELECT agent_nickname FROM threads LIMIT 0")
        .is_ok()
    {
        "t.agent_nickname"
    } else {
        "NULL"
    };
    let (edge_columns, join, candidates) = if edges {
        (
            "e.parent_thread_id, e.status",
            "LEFT JOIN thread_spawn_edges e ON e.child_thread_id=t.id",
            "(t.thread_source='subagent' OR e.child_thread_id IS NOT NULL)",
        )
    } else {
        ("NULL, NULL", "", "t.thread_source='subagent'")
    };
    let mut query = db
        .prepare(&format!(
            "SELECT t.id,t.rollout_path,t.updated_at,t.title,{source},{nickname},{edge_columns}
         FROM threads t {join} WHERE {candidates}
           AND COALESCE(t.thread_source,'')!='guardian_review' ORDER BY t.id"
        ))
        .map_err(|e| e.to_string())?;
    let mut rows = query.query([]).map_err(|e| e.to_string())?;
    let old: HashMap<_, _> = previous
        .unwrap_or_default()
        .iter()
        .map(|agent| (agent.id.as_str(), agent))
        .collect();
    let mut agents = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let read = || -> rusqlite::Result<_> {
            Ok((
                row.get::<_, String>(0)?,
                PathBuf::from(row.get::<_, String>(1)?),
                row.get::<_, i64>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
                row.get::<_, Option<String>>(6)?,
                row.get::<_, Option<String>>(7)?,
            ))
        };
        let (id, path, updated_at, title, source, nickname, edge, status) =
            read().map_err(|e| e.to_string())?;
        let source: serde_json::Value = source
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        let Some(parent_id) = edge
            .or_else(|| crate::metrics::agents::parent(&source).map(str::to_owned))
            .filter(|parent| !parent.is_empty() && parent != &id)
        else {
            continue;
        };
        let spawn = &source["subagent"]["thread_spawn"];
        let title = nickname
            .filter(|name| !name.is_empty())
            .or_else(|| {
                spawn["agent_nickname"]
                    .as_str()
                    .filter(|name| !name.is_empty())
                    .map(str::to_owned)
            })
            .or_else(|| {
                spawn["agent_path"]
                    .as_str()
                    .and_then(|path| path.rsplit('/').next())
                    .filter(|name| !name.is_empty())
                    .map(str::to_owned)
            })
            .unwrap_or(title);
        let closed = status.as_deref() == Some("closed");
        let previous_agent = old
            .get(id.as_str())
            .filter(|agent| agent.path == path && agent.closed == closed);
        if previous.is_some() && previous_agent.is_none() && !closed {
            pending.push(id.clone());
        }
        agents.push(Agent {
            id,
            parent_id,
            title,
            path,
            updated_at: seconds_or_millis(updated_at),
            closed,
            activity: previous_agent
                .map(|agent| agent.activity.clone())
                .unwrap_or_default(),
        });
    }
    Ok(agents)
}

pub(super) fn refresh(
    snapshot: &mut SourceSnapshot,
    cutoff: Option<i64>,
    requested: &HashSet<String>,
    summaries: Option<&HashMap<String, HistorySummary>>,
    history_changes: Option<&HashSet<String>>,
    initial: bool,
) -> bool {
    let history = &snapshot.history_summaries;
    let floor = snapshot.backend.map(|(_, floor)| floor);
    let corrected = snapshot
        .backend_observation
        .as_ref()
        .and_then(backend_trace::Observation::recheck_starts);
    let mut updated = false;
    let mut activities = HashMap::new();
    for agent in &mut snapshot.agent_catalog {
        if agent.closed {
            continue;
        }
        let owner = crate::rollout_log::fragment_id(&agent.path).unwrap_or(&agent.id);
        let latest = |rows: &HashMap<String, HistorySummary>| {
            rows.get(owner).or_else(|| rows.get(&agent.id)).cloned()
        };
        let previous = latest(history);
        let summary = summaries.map_or_else(|| previous.clone(), latest);
        let recent = cutoff.is_some_and(|at| agent.updated_at >= seconds_or_millis(at));
        let projected = summary
            .as_ref()
            .map(|row| startup::from_summary(owner, row, cutoff));
        let explicit = requested.contains(&agent.id) || requested.contains(owner);
        let changed = summaries.is_some()
            && (summary != previous
                || history_changes
                    .is_some_and(|ids| ids.contains(owner) || ids.contains(&agent.id)));
        let candidate = agent.activity.working
            || projected
                .as_ref()
                .is_some_and(|turn| turn.working || turn.needs_backend_confirmation(floor))
            || summary.is_none() && recent;
        let expired = agent.activity.working
            && cutoff.is_some_and(|at| {
                agent
                    .activity
                    .execution_started_at
                    .is_none_or(|start| start < seconds_or_millis(at))
            });
        let recheck = cutoff.is_some() && agent.activity.unverified_work;
        let repair = corrected.as_ref().is_some_and(|range| {
            summary
                .as_ref()
                .is_some_and(|row| summary_starts_in(row, range))
                || agent
                    .activity
                    .turn_started_at
                    .is_some_and(|start| range.contains(&start))
                    && agent.activity.turn_ended_at.is_none()
                    && !agent.activity.finished()
        });
        if !(explicit || expired || recheck || repair || (changed || initial) && candidate) {
            continue;
        }
        updated = true;
        if !initial && (summaries.is_none() || summary.is_some()) {
            activities.insert(agent.id.clone(), agent.activity.clone());
        }
        if let Some(mut turn) = projected {
            if let Some(old) = activities.get(&agent.id) {
                if !activity_is_current(&turn, old) {
                    turn = old.clone();
                } else if turn.turn_id == old.turn_id {
                    turn.metrics_revision = old.metrics_revision.clone();
                    turn.generation = old.generation.clone();
                }
            }
            activities.insert(agent.id.clone(), turn);
        }
        let read = rollout::read_rollout_for_refresh(
            &agent.path,
            cutoff,
            &agent.id,
            &mut snapshot.refresh_reads,
        );
        if let Ok(Some(activity)) = read {
            merge_rollout_activity(&mut activities, &agent.id, activity, summary.as_ref());
        }
        let mut activity = activities.remove(&agent.id).unwrap_or_default();
        activity.reconcile_working(Some(&agent.activity), cutoff);
        activity.unverified_work = cutoff.is_none() && activity.needs_backend_confirmation(floor);
        agent.activity = activity;
    }
    updated
}

pub(super) fn visible(agents: &[Agent]) -> Vec<SpeedAgent> {
    let by_id: HashMap<_, _> = agents
        .iter()
        .map(|agent| (agent.id.as_str(), agent))
        .collect();
    let mut needed = VecDeque::from_iter(
        agents
            .iter()
            .filter(|agent| agent.activity.working && !agent.closed),
    );
    let mut seen = HashSet::new();
    let mut result = Vec::new();
    while let Some(agent) = needed.pop_front() {
        if !seen.insert(agent.id.as_str()) {
            continue;
        }
        if let Some(parent) = by_id.get(agent.parent_id.as_str()) {
            needed.push_back(parent);
        }
        let activity = &agent.activity;
        result.push(SpeedAgent {
            id: agent.id.clone(),
            parent_id: agent.parent_id.clone(),
            title: agent.title.clone(),
            turn_id: activity.turn_id.clone(),
            working: activity.working && !agent.closed,
            execution_status: activity.execution_status.clone(),
            metrics_revision: activity.metrics_revision.clone(),
            generation: activity.generation.clone(),
        });
    }
    result.sort_unstable_by(|a, b| a.id.cmp(&b.id));
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subagents_follow_independent_turns_and_stay_out_of_chat_catalog() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        let db = Connection::open(home.join("state_5.sqlite")).unwrap();
        db.execute_batch(r#"
            CREATE TABLE threads(id TEXT,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,project_id TEXT,thread_source TEXT,source TEXT,agent_nickname TEXT);
            CREATE TABLE thread_spawn_edges(parent_thread_id TEXT,child_thread_id TEXT PRIMARY KEY,status TEXT);
            INSERT INTO threads VALUES
              ('parent','Parent',NULL,1,2,0,'','', 'user','vscode',NULL),
              ('one','One',NULL,1,2,0,'','', 'subagent','{}','First agent'),
              ('nested','Nested',NULL,1,2,0,'','', 'subagent','{"subagent":{"thread_spawn":{"parent_thread_id":"one","agent_path":"/root/one/nested"}}}',NULL),
              ('old','Old',NULL,1,2,0,'','', 'subagent','{}',NULL),
              ('closed','Closed',NULL,1,2,0,'','', 'subagent','{}',NULL);
            INSERT INTO thread_spawn_edges VALUES('parent','one','open'),('parent','old','open'),('parent','closed','closed');
        "#).unwrap();
        fs::write(home.join(".codex-global-state.json"), "{}").unwrap();
        let history = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        history.execute_batch("
            CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,duration_ms INTEGER,first_user_item_id TEXT);
            CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,created_at_ms INTEGER);
            INSERT INTO thread_turns VALUES
              ('parent','p',1,'completed',1796041010,1796041050,NULL,NULL),
              ('one','a',1,'inProgress',1796041030,NULL,NULL,NULL),
              ('nested','b',1,'inProgress',1796041040,NULL,NULL,NULL),
              ('old','c',1,'inProgress',1796040030,NULL,NULL,NULL),
              ('closed','d',1,'inProgress',1796041030,NULL,NULL,NULL);
        ").unwrap();
        let mut snapshot = scan_catalog_at(home).unwrap();
        assert_eq!(
            snapshot
                .chats
                .iter()
                .map(|chat| chat.id.as_str())
                .collect::<Vec<_>>(),
            ["parent"]
        );
        let cutoff = Some(1796041000);
        let boot = refresh_activities_at(&mut snapshot, &[], &[], true, home, cutoff)
            .unwrap()
            .speed_agents
            .unwrap();
        assert_eq!(
            boot.iter()
                .map(|a| (
                    a.id.as_str(),
                    a.parent_id.as_str(),
                    a.title.as_str(),
                    a.working
                ))
                .collect::<Vec<_>>(),
            [
                ("nested", "one", "nested", true),
                ("one", "parent", "First agent", true)
            ]
        );
        history.execute_batch("UPDATE thread_turns SET status='completed',completed_at=1796041080 WHERE thread_id='one';").unwrap();
        let changed = refresh_activities_at(&mut snapshot, &[], &[], true, home, cutoff)
            .unwrap()
            .speed_agents
            .unwrap();
        assert!(changed[0].working && !changed[1].working);
        history.execute_batch("UPDATE thread_turns SET status='interrupted',completed_at=1796041090 WHERE thread_id='nested';
            INSERT INTO thread_turns VALUES('one','a2',2,'inProgress',1796041092,NULL,NULL,NULL);").unwrap();
        let changed = refresh_activities_at(&mut snapshot, &[], &[], true, home, cutoff)
            .unwrap()
            .speed_agents
            .unwrap();
        assert_eq!(changed.len(), 1);
        assert_eq!(changed[0].turn_id.as_deref(), Some("a2"));
        assert!(changed[0].working);
        db.execute(
            "UPDATE thread_spawn_edges SET status='closed' WHERE child_thread_id='one'",
            [],
        )
        .unwrap();
        let reconciled =
            scan_path_mode(&home.join("state_5.sqlite"), home, Some(&snapshot), true).unwrap();
        assert!(reconciled.speed_agents.is_empty());
    }
}
