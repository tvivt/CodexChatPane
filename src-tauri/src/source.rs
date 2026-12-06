use crate::desktop_logs::{AppServerInstance, AppServerProbe, ProbeFailure};
use rusqlite::{Connection, OpenFlags};
pub(crate) mod backend_trace;
pub(crate) mod refresh_trace;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    env, fs,
    path::{Path, PathBuf},
    sync::Arc,
};

#[cfg(test)]
mod catalog_tests;
mod diagnostics;
mod questions;
mod rate_limits;
mod rollout;
mod service_tiers;
mod startup;
use diagnostics::Diagnostic;
pub(crate) use rate_limits::RateLimits;
use rollout::read_rollout_snapshot;
mod activity_dates;
mod speed_agents;

pub fn read_live_rate_limits(thread_id: Option<&str>) -> Result<RateLimits, String> {
    rate_limits::read(thread_id)
}

const REQUIRED_THREAD_COLUMNS: &[&str] = &[
    "id",
    "created_at",
    "updated_at",
    "title",
    "name",
    "archived",
    "rollout_path",
    "source",
    "thread_source",
    "project_id",
];

// A thread-owned lifecycle also exists when an agent, rather than a user message, starts the turn.
const OBSERVED_TURN: &str = "(first_user_item_id IS NOT NULL OR started_at > 0 OR (completed_at > 0 AND status IN ('completed','failed','interrupted')))";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSnapshot {
    pub state: String,
    pub error: Option<String>,
    pub projects: Vec<ProjectSnapshot>,
    #[serde(serialize_with = "serialize_chat_rows")]
    pub chats: Vec<Arc<ChatSnapshot>>,
    pub speed_agents: Vec<speed_agents::SpeedAgent>,
    pub speed_agent_ids: Vec<String>,
    #[serde(skip)]
    pub(crate) agent_catalog: Vec<speed_agents::Agent>,
    #[serde(skip)]
    pub(crate) speed_agents_initialized: bool,
    #[serde(skip)]
    pub(crate) history_summaries: Arc<HashMap<String, HistorySummary>>,
    #[serde(skip)]
    pub(crate) history_loaded: bool,
    pub activity_pending: Vec<String>,
    #[serde(skip)]
    pub(crate) source_identity: Option<(PathBuf, Option<std::time::SystemTime>)>,
    #[serde(skip)]
    pub(crate) backend: Option<(crate::desktop_logs::AppServerInstance, i64)>,
    #[serde(skip)]
    pub(crate) backend_observation: Option<backend_trace::Observation>,
    #[serde(skip)]
    pub(crate) checkpoint_repair_pending: bool,
    #[serde(skip)]
    pub(crate) refresh_reads: refresh_trace::Reads,
    #[serde(skip)]
    pub(crate) unverified_runs: HashSet<String>,
    #[serde(skip)]
    pub(crate) title_sources: Arc<HashMap<String, (String, Option<IndexTitle>)>>,
    #[serde(skip)]
    pub(crate) activity_dates: Arc<activity_dates::Dates>,
    #[serde(skip)]
    pub(crate) startup_stamps: HashMap<String, crate::rollout_log::Stamp>,
}

fn serialize_chat_rows<S: serde::Serializer>(
    rows: &[Arc<ChatSnapshot>],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(rows.iter().map(Arc::as_ref))
}

pub(crate) type HistorySummary = (
    String,
    String,
    Option<i64>,
    Option<i64>,
    Option<i64>,
    Option<u64>,
);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityUpdate {
    pub chats: Vec<ChatSnapshot>,
    pub projects: Vec<ProjectSnapshot>,
    pub startup_more: bool,
    pub backend_recovery_pending: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speed_agents: Option<Vec<speed_agents::SpeedAgent>>,
}

impl SourceSnapshot {
    fn backend_recovery_pending(&self) -> bool {
        !self.unverified_runs.is_empty()
            || self
                .agent_catalog
                .iter()
                .any(speed_agents::Agent::awaiting_backend)
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSnapshot {
    pub id: String,
    pub name: String,
    pub path: Option<String>,
    pub error: Option<String>,
    pub count: usize,
    pub latest: i64,
    pub synthetic: bool,
    pub path_valid: bool,
    pub codex_pinned: bool,
    pub path_checked: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSnapshot {
    pub id: String,
    pub rollout_path: PathBuf,
    pub turn_id: Option<String>,
    turn_started_at: Option<i64>,
    turn_ended_at: Option<i64>,
    #[serde(skip)]
    turn_owner: Option<String>,
    pub metrics_revision: Option<String>,
    pub usage_source_revision: u64,
    pub generation: Option<rollout::Generation>,
    pub service_tier: Option<String>,
    pub project_id: String,
    pub project_membership: Option<String>,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub archived: bool,
    pub codex_pinned: bool,
    pub codex_unread: Option<bool>,
    pub working: bool,
    pub waiting_for_input: bool,
    pub waiting_for_input_at: Option<i64>,
    #[serde(skip)]
    questions: questions::Questions,
    pub last_user_message_at: i64,
    pub last_input_at: i64,
    pub execution_started_at: Option<i64>,
    pub execution_ms: Option<i64>,
    pub execution_status: Option<String>,
    pub activity_at: i64,
    pub last_activity_at: i64,
    pub diagnostic: Option<Diagnostic>,
    pub activity_synced: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct ThreadActivity {
    turn_id: Option<String>,
    turn_started_at: Option<i64>,
    turn_ended_at: Option<i64>,
    turn_owner: Option<String>,
    metrics_revision: Option<String>,
    #[serde(skip)]
    generation: Option<rollout::Generation>,
    working: bool,
    #[serde(skip)]
    unverified_work: bool,
    last_user_message_at: i64,
    execution_started_at: Option<i64>,
    execution_ms: Option<i64>,
    execution_status: Option<String>,
    activity_at: i64,
    date_at: i64,
    diagnostic: Option<Diagnostic>,
    last_response_at: i64,
    observed: bool,
    waiting_for_tool: bool,
    questions: questions::Questions,
}
impl ThreadActivity {
    fn last_activity_at(&self) -> i64 {
        self.date_at
            .max(self.last_response_at)
            .max(self.last_user_message_at)
    }

    fn finished(&self) -> bool {
        matches!(
            self.execution_status.as_deref(),
            Some("completed" | "failed" | "interrupted")
        )
    }

    fn needs_backend_confirmation(&self, floor: Option<i64>) -> bool {
        self.unverified_work
            && !self.working
            && !self.finished()
            && self.turn_id.is_some()
            && self.turn_owner.is_some()
            && self
                .turn_started_at
                .zip(floor)
                .is_some_and(|(start, floor)| start >= floor)
    }

    fn from_chat(chat: &ChatSnapshot) -> Self {
        Self {
            turn_id: chat.turn_id.clone(),
            turn_owner: chat.turn_owner.clone(),
            turn_started_at: chat.turn_started_at,
            turn_ended_at: chat.turn_ended_at,
            metrics_revision: chat.metrics_revision.clone(),
            generation: chat.generation.clone(),
            working: chat.working,
            questions: chat.questions.clone(),
            last_user_message_at: chat.last_user_message_at,
            execution_started_at: chat.execution_started_at,
            execution_ms: chat.execution_ms,
            execution_status: chat.execution_status.clone(),
            activity_at: chat.activity_at,
            date_at: chat.last_activity_at,
            diagnostic: chat.diagnostic.clone(),
            observed: chat.activity_synced,
            ..Default::default()
        }
    }

    fn reconcile_working(&mut self, previous: Option<&Self>, cutoff: Option<i64>) {
        let same_run = previous.filter(|old| {
            old.working
                && old.execution_started_at.is_some()
                && old.turn_id.is_some()
                && old.turn_id == self.turn_id
                && old.turn_owner.is_some()
                && old.turn_owner == self.turn_owner
                && self.turn_ended_at.is_none()
                && !self.finished()
        });
        if let Some(old) = same_run.filter(|_| cutoff.is_none() || self.working) {
            self.working = true;
            self.execution_started_at = old.execution_started_at;
            self.execution_status = self
                .execution_status
                .take()
                .or_else(|| old.execution_status.clone());
            self.execution_ms = None;
        }
        let keep = cutoff.map_or(same_run.is_some(), |at| {
            self.execution_started_at
                .is_some_and(|start| start >= seconds_or_millis(at))
        });
        if self.working && !keep {
            self.working = false;
            self.execution_started_at = None;
            self.execution_status = None;
        }
    }
}

fn execution_duration(
    explicit: Option<i64>,
    started_at: Option<i64>,
    completed_at: Option<i64>,
) -> Option<i64> {
    explicit.filter(|duration| *duration >= 0).or_else(|| {
        completed_at?
            .checked_sub(started_at?)
            .filter(|duration| *duration >= 0)
    })
}

impl ThreadActivity {
    fn close_finished_questions(&mut self) {
        if self.finished() {
            self.questions.finish(Some(self.activity_at));
        }
    }

    fn update_diagnostic(&mut self, retry: Option<&Diagnostic>, now: i64) {
        self.close_finished_questions();
        if self
            .diagnostic
            .as_ref()
            .is_some_and(|issue| issue.severity == "warning")
        {
            self.diagnostic = None;
        }
        let last_progress_at = self.last_response_at.max(if self.last_user_message_at > 0 {
            self.last_user_message_at
        } else {
            self.execution_started_at.unwrap_or(0)
        });
        if self.diagnostic.as_ref().is_some_and(|issue| {
            issue.kind == "noResponse" && last_progress_at > issue.at.saturating_sub(120_000)
        }) {
            self.diagnostic = None;
        }
        if !self.working {
            if self
                .diagnostic
                .as_ref()
                .is_some_and(|issue| issue.kind == "noResponse")
            {
                self.diagnostic = None;
            }
            return;
        }
        if self.questions.is_pending() {
            if self
                .diagnostic
                .as_ref()
                .is_some_and(|issue| issue.kind == "noResponse")
            {
                self.diagnostic = None;
            }
            return;
        }
        if self.waiting_for_tool {
            return;
        }
        if self.observed && last_progress_at > 0 && now.saturating_sub(last_progress_at) >= 120_000
        {
            self.diagnostic = Some(Diagnostic::no_response(last_progress_at));
        } else if self.diagnostic.is_none() {
            if let Some(retry) = retry.filter(|retry| retry.at > last_progress_at) {
                self.diagnostic = Some(retry.clone());
            }
        }
    }
}

#[derive(Debug)]
struct ProjectRow {
    id: String,
    name: String,
    path: Option<String>,
}

#[derive(Debug)]
struct ThreadRow {
    id: String,
    title: String,
    name: Option<String>,
    created_at: i64,
    updated_at: i64,
    archived: bool,
    rollout_path: PathBuf,
    project_id: Option<String>,
}

#[derive(Deserialize)]
struct GlobalState {
    #[serde(rename = "local-projects", default)]
    local_projects: HashMap<String, LocalProject>,
    #[serde(rename = "project-order", default)]
    project_order: Vec<String>,
    #[serde(rename = "thread-project-assignments", default)]
    thread_project_assignments: HashMap<String, ThreadProjectAssignment>,
    #[serde(rename = "pinned-thread-ids", default)]
    pinned_thread_ids: HashSet<String>,
    #[serde(rename = "pinned-project-ids", default)]
    pinned_project_ids: HashSet<String>,
    #[serde(rename = "projectless-thread-ids", default)]
    projectless_thread_ids: HashSet<String>,
    #[serde(rename = "electron-thread-read-state-v1", default)]
    thread_read_state: ThreadReadState,
}

#[derive(Default, Deserialize)]
struct ThreadReadState {
    #[serde(rename = "unreadByIdentity", default)]
    unread_by_identity: Option<HashMap<String, HashMap<String, HashSet<String>>>>,
}

impl ThreadReadState {
    fn local_unread(&self) -> Option<HashSet<String>> {
        let by_identity = self.unread_by_identity.as_ref()?;
        let mut unread = HashSet::new();
        for hosts in by_identity.values() {
            for (host, ids) in hosts {
                if host == "local" || host.starts_with("local:") {
                    unread.extend(ids.iter().cloned());
                }
            }
        }
        Some(unread)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalProject {
    name: String,
    #[serde(default)]
    root_paths: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadProjectAssignment {
    project_id: String,
}

pub fn codex_home() -> Result<PathBuf, String> {
    if let Some(path) = env::var_os("CODEX_HOME").filter(|value| !value.is_empty()) {
        return Ok(PathBuf::from(path));
    }
    env::var_os("USERPROFILE")
        .map(PathBuf::from)
        .map(|path| path.join(".codex"))
        .ok_or_else(|| "无法确定 Codex home：CODEX_HOME 和 USERPROFILE 均未设置".to_string())
}

#[cfg(test)]
pub fn scan() -> Result<SourceSnapshot, String> {
    let home = codex_home()?;
    scan_path(&home.join("state_5.sqlite"), &home)
}

pub(crate) fn snapshot_identity() -> Result<(PathBuf, Option<std::time::SystemTime>), String> {
    let home = codex_home()?;
    snapshot_identity_at(&home.join("state_5.sqlite"), &home)
}

pub(crate) fn snapshot_identity_at(
    database: &Path,
    home: &Path,
) -> Result<(PathBuf, Option<std::time::SystemTime>), String> {
    Ok((
        home.canonicalize().map_err(|e| e.to_string())?,
        fs::metadata(database)
            .map_err(|e| e.to_string())?
            .created()
            .ok(),
    ))
}

pub fn scan_catalog(previous: Option<&SourceSnapshot>) -> Result<SourceSnapshot, String> {
    let home = codex_home()?;
    let mut snapshot = scan_path_mode(&home.join("state_5.sqlite"), &home, previous, true)?;
    if previous.is_none_or(|old| old.source_identity != snapshot.source_identity) {
        startup::seed(&mut snapshot, &home);
    }
    Ok(snapshot)
}

pub(crate) use startup::{recent as read_startup_recent, save as save_startup_checkpoint};

#[cfg(test)]
pub(crate) fn scan_catalog_at(home: &Path) -> Result<SourceSnapshot, String> {
    scan_path_mode(&home.join("state_5.sqlite"), home, None, true)
}

#[cfg(test)]
fn scan_path(database: &Path, home: &Path) -> Result<SourceSnapshot, String> {
    scan_path_with_previous(database, home, None)
}

#[cfg(test)]
fn scan_path_with_previous(
    database: &Path,
    home: &Path,
    previous: Option<&SourceSnapshot>,
) -> Result<SourceSnapshot, String> {
    scan_path_mode(database, home, previous, false)
}

fn scan_path_mode(
    database: &Path,
    home: &Path,
    previous: Option<&SourceSnapshot>,
    catalog_only: bool,
) -> Result<SourceSnapshot, String> {
    let identity = snapshot_identity_at(database, home)?;
    let previous = previous.filter(|p| p.source_identity.as_ref() == Some(&identity));
    if !database.is_file() {
        return Err(format!("Codex 状态库不存在：{}", database.display()));
    }

    let connection = Connection::open_with_flags(
        database,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|error| format!("无法只读打开 Codex 状态库：{error}"))?;

    require_table(&connection, "threads", REQUIRED_THREAD_COLUMNS)?;
    let (
        mut projects,
        assignments,
        projectless_thread_ids,
        pinned_thread_ids,
        pinned_project_ids,
        unread_thread_ids,
    ) = read_global_state(&home.join(".codex-global-state.json"))?;
    let threads = read_threads(&connection)?;
    let indexed_titles = read_index_titles(&home.join("session_index.jsonl"))?;
    let mut title_sources = HashMap::new();
    let history_summaries = previous
        .map(|snapshot| snapshot.history_summaries.clone())
        .unwrap_or_else(|| {
            Arc::new({
                if catalog_only {
                    HashMap::new()
                } else {
                    read_history_summaries(&home.join("thread_history_1.sqlite"))
                        .unwrap_or_default()
                }
            })
        });
    let app_server_started_at = (!catalog_only)
        .then(desktop_app_server_started_at)
        .flatten();
    let mut activity_dates = previous
        .map(|s| s.activity_dates.clone())
        .unwrap_or_default();
    if !catalog_only {
        Arc::make_mut(&mut activity_dates).refresh(&home.join("thread_history_1.sqlite"))?;
    }
    let mut thread_activity = if let Some(previous) = previous {
        previous
            .chats
            .iter()
            .map(|chat| {
                (
                    chat.id.clone(),
                    ThreadActivity {
                        turn_id: chat.turn_id.clone(),
                        turn_started_at: chat.turn_started_at,
                        turn_ended_at: chat.turn_ended_at,
                        turn_owner: chat.turn_owner.clone(),
                        metrics_revision: chat.metrics_revision.clone(),
                        generation: chat.generation.clone(),
                        working: chat.working,
                        questions: chat.questions.clone(),
                        last_user_message_at: chat.last_user_message_at,
                        execution_started_at: chat.execution_started_at,
                        execution_ms: chat.execution_ms,
                        execution_status: chat.execution_status.clone(),
                        activity_at: chat.activity_at,
                        date_at: chat.last_activity_at,
                        diagnostic: chat.diagnostic.clone(),
                        ..Default::default()
                    },
                )
            })
            .collect()
    } else {
        if catalog_only {
            HashMap::new()
        } else {
            read_thread_activity(&home.join("thread_history_1.sqlite"), app_server_started_at)
                .unwrap_or_default()
        }
    };
    let previous_paths: HashMap<&str, &Path> = previous
        .map(|snapshot| {
            snapshot
                .chats
                .iter()
                .map(|chat| (chat.id.as_str(), chat.rollout_path.as_path()))
                .collect()
        })
        .unwrap_or_default();
    let history = (!catalog_only)
        .then(|| {
            Connection::open_with_flags(
                home.join("thread_history_1.sqlite"),
                OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
            )
            .ok()
        })
        .flatten();
    let has_error = history.as_ref().is_some_and(|connection| {
        connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('thread_turns') WHERE name='error_json')",
                [],
                |row| row.get::<_, bool>(0),
            )
            .unwrap_or(false)
    });
    {
        for thread in &threads {
            if catalog_only {
                continue;
            }
            if previous_paths.get(thread.id.as_str()) == Some(&thread.rollout_path.as_path()) {
                continue;
            }
            let projected = history.as_ref().and_then(|connection| {
                read_thread_activity_for(
                    connection,
                    &thread.id,
                    &thread.rollout_path,
                    app_server_started_at,
                    has_error,
                )
                .ok()
                .flatten()
            });
            let closed = projected.as_ref().is_some_and(|activity| {
                matches!(
                    activity.execution_status.as_deref(),
                    Some("completed" | "failed" | "interrupted")
                )
            });
            if let Some(activity) = projected {
                let mut activity = activity;
                if let Some(previous) = thread_activity.get(&thread.id) {
                    activity.questions.merge(&previous.questions);
                    activity.last_user_message_at = activity
                        .last_user_message_at
                        .max(previous.last_user_message_at);
                    if activity.turn_id == previous.turn_id {
                        activity.metrics_revision = previous.metrics_revision.clone();
                        activity.turn_ended_at = activity.turn_ended_at.or(previous.turn_ended_at);
                    }
                }
                thread_activity.insert(thread.id.clone(), activity);
            }
            // Closed compressed logs already have a projection; avoid decoding the whole archive at startup.
            if closed
                && crate::rollout_log::open(&thread.rollout_path).is_ok_and(|log| log.compressed)
            {
                continue;
            }
            let Ok(rollout) =
                read_rollout_snapshot(&thread.rollout_path, app_server_started_at, &thread.id)
            else {
                continue;
            };
            if let Some(activity) = rollout {
                let owner =
                    crate::rollout_log::fragment_id(&thread.rollout_path).unwrap_or(&thread.id);
                merge_rollout_activity(
                    &mut thread_activity,
                    &thread.id,
                    activity,
                    history_summaries
                        .get(owner)
                        .or_else(|| history_summaries.get(&thread.id)),
                );
            }
        }
    }
    if previous.is_none() && !catalog_only {
        let active_turns = thread_activity
            .values()
            .filter(|activity| activity.working)
            .filter_map(|activity| activity.turn_id.clone())
            .collect();
        let retries = diagnostics::read_retries(home, &active_turns, app_server_started_at, None);
        let now = (time::OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000) as i64;
        for activity in thread_activity
            .values_mut()
            .filter(|activity| activity.working)
        {
            activity.update_diagnostic(
                activity.turn_id.as_ref().and_then(|turn| retries.get(turn)),
                now,
            );
        }
    }
    let known_project_ids: HashSet<String> = projects.iter().map(|row| row.id.clone()).collect();
    let mut chats = Vec::with_capacity(threads.len());
    let mut activity_pending = if catalog_only && previous.is_some() {
        threads
            .iter()
            .filter(|thread| {
                previous_paths.get(thread.id.as_str()) != Some(&thread.rollout_path.as_path())
            })
            .map(|thread| thread.id.clone())
            .collect()
    } else {
        Vec::new()
    };
    let agent_catalog = speed_agents::catalog(
        &connection,
        previous.map(|s| s.agent_catalog.as_slice()),
        &mut activity_pending,
    )?;
    let speed_agents = speed_agents::visible(&agent_catalog);
    let speed_agent_ids: HashSet<_> = agent_catalog
        .iter()
        .map(|agent| agent.id.as_str())
        .collect();

    for thread in threads {
        if speed_agent_ids.contains(thread.id.as_str()) {
            continue;
        }
        let project_membership = explicit_project_membership(
            &thread,
            &assignments,
            &projectless_thread_ids,
            &known_project_ids,
        );
        let database_title = thread
            .name
            .filter(|name| !name.trim().is_empty())
            .unwrap_or(thread.title);
        let old_sources = previous.and_then(|p| p.title_sources.get(&thread.id));
        let index = indexed_titles
            .get(&thread.id)
            .cloned()
            .or_else(|| old_sources.and_then(|(_, index)| index.clone()));
        let old_chat = previous.and_then(|p| p.chats.iter().find(|c| c.id == thread.id));
        let title = match (old_sources, old_chat) {
            // A rename need not advance the message timestamp. Observe changes in each source.
            (Some((old_database, old_index)), Some(old_chat))
                if old_database == &database_title =>
            {
                if index.as_ref().map(|i| &i.title) != old_index.as_ref().map(|i| &i.title) {
                    index
                        .as_ref()
                        .map(|i| i.title.clone())
                        .unwrap_or(database_title.clone())
                } else {
                    old_chat.title.clone()
                }
            }
            (Some(_), Some(_)) => database_title.clone(),
            _ => index
                .as_ref()
                .filter(|i| i.at >= seconds_or_millis(thread.updated_at))
                .map(|i| i.title.clone())
                .unwrap_or(database_title.clone()),
        };
        title_sources.insert(thread.id.clone(), (database_title, index));
        let project_id = (!projectless_thread_ids.contains(&thread.id))
            .then(|| {
                assignments
                    .get(&thread.id)
                    .filter(|id| known_project_ids.contains(*id))
                    .cloned()
                    .or_else(|| {
                        thread
                            .project_id
                            .as_ref()
                            .filter(|id| known_project_ids.contains(*id))
                            .cloned()
                    })
            })
            .flatten()
            .unwrap_or_else(|| "synthetic:uncategorized".to_string());
        let updated_at = seconds_or_millis(thread.updated_at);
        let codex_pinned = pinned_thread_ids.contains(&thread.id);
        let codex_unread = unread_thread_ids
            .as_ref()
            .map(|ids| ids.contains(&thread.id));
        if let Some(activity) = thread_activity.get_mut(&thread.id) {
            activity.close_finished_questions();
        }
        let activity = thread_activity.get(&thread.id);
        let activity_synced = if catalog_only {
            previous
                .and_then(|p| p.chats.iter().find(|c| c.id == thread.id))
                .is_some_and(|c| c.activity_synced)
        } else {
            activity.is_some()
        };

        let last_activity_at = activity
            .map_or(0, ThreadActivity::last_activity_at)
            .max(activity_dates.get(&thread.id))
            .max(
                previous
                    .and_then(|s| s.chats.iter().find(|c| c.id == thread.id))
                    .map_or(0, |c| c.last_activity_at),
            );
        let owner = crate::rollout_log::fragment_id(&thread.rollout_path).unwrap_or(&thread.id);
        let last_input_at = activity_dates
            .input_at(&thread.id)
            .max(activity_dates.input_at(owner))
            .max(activity.map_or(0, |a| a.last_user_message_at))
            .max(
                previous
                    .and_then(|s| s.chats.iter().find(|c| c.id == thread.id))
                    .map_or(0, |c| c.last_input_at),
            );
        let service_tier = if catalog_only {
            old_chat.and_then(|c| c.service_tier.clone())
        } else {
            match service_tiers::read(&thread.rollout_path, &thread.id) {
                Ok(Some(tier)) => tier,
                Ok(None) => activity
                    .and_then(|a| a.generation.as_ref())
                    .and_then(|g| g.config.service_tier.clone()),
                Err(_) => old_chat.and_then(|c| c.service_tier.clone()),
            }
        };
        chats.push(Arc::new(ChatSnapshot {
            id: thread.id,
            rollout_path: thread.rollout_path,
            turn_id: activity.and_then(|activity| activity.turn_id.clone()),
            turn_started_at: activity.and_then(|activity| activity.turn_started_at),
            turn_ended_at: activity.and_then(|activity| activity.turn_ended_at),
            turn_owner: activity.and_then(|activity| activity.turn_owner.clone()),
            metrics_revision: activity.and_then(|activity| activity.metrics_revision.clone()),
            usage_source_revision: old_chat.map_or(0, |c| c.usage_source_revision),
            generation: activity.and_then(|activity| activity.generation.clone()),
            service_tier,
            project_id,
            project_membership,
            title,
            created_at: seconds_or_millis(thread.created_at),
            updated_at,
            archived: thread.archived,
            codex_pinned,
            codex_unread,
            working: activity.is_some_and(|activity| activity.working),
            waiting_for_input: activity.is_some_and(|activity| activity.questions.is_pending()),
            waiting_for_input_at: activity.and_then(|activity| activity.questions.pending_since()),
            questions: activity
                .map(|activity| activity.questions.clone())
                .unwrap_or_default(),
            last_user_message_at: activity
                .map(|activity| activity.last_user_message_at)
                .filter(|value| *value > 0)
                .unwrap_or(0),
            last_input_at,
            execution_started_at: activity.and_then(|activity| activity.execution_started_at),
            execution_ms: activity.and_then(|activity| activity.execution_ms),
            execution_status: activity.and_then(|activity| activity.execution_status.clone()),
            activity_at: activity.map_or(updated_at, |activity| activity.activity_at),
            last_activity_at,
            diagnostic: activity.and_then(|activity| activity.diagnostic.clone()),
            activity_synced,
        }));
    }

    if chats
        .iter()
        .any(|chat| chat.project_id == "synthetic:uncategorized")
    {
        projects.push(ProjectRow {
            id: "synthetic:uncategorized".to_string(),
            name: "无项目对话".to_string(),
            path: None,
        });
    }

    let mut aggregates = HashMap::<String, (usize, i64)>::new();
    for chat in &chats {
        let aggregate = aggregates.entry(chat.project_id.clone()).or_default();
        aggregate.0 += 1;
        aggregate.1 = aggregate.1.max(chat.last_user_message_at);
    }

    let projects = projects
        .into_iter()
        .map(|project| {
            let (count, latest) = aggregates.get(&project.id).copied().unwrap_or_default();
            let codex_pinned = pinned_project_ids.contains(&project.id);
            let synthetic = project.id == "synthetic:uncategorized";
            let missing_path = !synthetic
                && project
                    .path
                    .as_deref()
                    .is_none_or(|path| path.trim().is_empty());
            let saved = previous.and_then(|p| {
                p.projects
                    .iter()
                    .find(|old| old.id == project.id && old.path == project.path)
            });
            let error = if catalog_only {
                if missing_path {
                    Some("未配置项目文件夹".into())
                } else {
                    saved.and_then(|old| old.error.clone())
                }
            } else {
                (!synthetic)
                    .then(|| project_path_error(project.path.as_deref()))
                    .flatten()
            };
            ProjectSnapshot {
                synthetic,
                id: project.id,
                name: project.name,
                path: project.path,
                path_valid: error.is_none(),
                error,
                count,
                latest,
                codex_pinned,
                path_checked: synthetic
                    || missing_path
                    || !catalog_only
                    || saved.is_some_and(|old| old.path_checked),
            }
        })
        .collect();

    Ok(SourceSnapshot {
        state: "Ready".to_string(),
        error: None,
        projects,
        chats,
        speed_agent_ids: agent_catalog.iter().map(|agent| agent.id.clone()).collect(),
        speed_agents,
        agent_catalog,
        speed_agents_initialized: previous.is_some_and(|s| s.speed_agents_initialized),
        history_summaries,
        history_loaded: !catalog_only || previous.is_some_and(|p| p.history_loaded),
        activity_pending,
        source_identity: Some(identity),
        backend: previous.and_then(|snapshot| snapshot.backend),
        backend_observation: None,
        checkpoint_repair_pending: previous
            .is_some_and(|snapshot| snapshot.checkpoint_repair_pending),
        refresh_reads: Default::default(),
        unverified_runs: previous
            .map(|snapshot| snapshot.unverified_runs.clone())
            .unwrap_or_default(),
        title_sources: Arc::new(title_sources),
        activity_dates,
        startup_stamps: previous
            .map(|snapshot| snapshot.startup_stamps.clone())
            .unwrap_or_default(),
    })
}

fn read_history_summaries(database: &Path) -> Result<HashMap<String, HistorySummary>, String> {
    if !database.is_file() {
        return Ok(HashMap::new());
    }
    let connection = Connection::open_with_flags(
        database,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|error| error.to_string())?;
    let has_error: bool = connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('thread_turns') WHERE name='error_json')",
        [], |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    let error_column = if has_error {
        "turns.error_json"
    } else {
        "NULL"
    };
    // Compare status only: tool output and projection writes must not reread every rollout.
    let mut statement = connection.prepare(&format!(
        "WITH latest AS (SELECT thread_id, MAX(rollout_ordinal) AS ordinal FROM thread_turns \
         WHERE {OBSERVED_TURN} GROUP BY thread_id) \
         SELECT turns.thread_id, turns.turn_id, turns.status, turns.started_at, \
         turns.completed_at, turns.duration_ms, {error_column} FROM latest \
         JOIN thread_turns turns ON turns.thread_id=latest.thread_id AND turns.rollout_ordinal=latest.ordinal"
    )).map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| {
            use std::hash::{Hash, Hasher};
            let error_digest = row.get::<_, Option<String>>(6)?.map(|error| {
                let mut digest = std::hash::DefaultHasher::new();
                error.hash(&mut digest);
                digest.finish()
            });
            Ok((
                row.get(0)?,
                (
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    error_digest,
                ),
            ))
        })
        .map_err(|error| error.to_string())?;
    rows.collect::<Result<_, _>>()
        .map_err(|error| error.to_string())
}

fn activity_is_current(candidate: &ThreadActivity, current: &ThreadActivity) -> bool {
    // Catalog metadata can be newer than the first verified event of the actual turn.
    if current.turn_id.is_none()
        && !current.finished()
        && candidate.turn_id.is_some()
        && candidate.turn_started_at.is_some()
    {
        return true;
    }
    if candidate.turn_id.is_some() && candidate.turn_id == current.turn_id {
        if candidate.finished() != current.finished() {
            return candidate.finished();
        }
        if candidate.working
            && !current.working
            && !current.finished()
            && current.turn_ended_at.is_none()
            && candidate.turn_owner.is_some()
            && candidate.turn_owner == current.turn_owner
        {
            return true;
        }
    }
    if current.working && current.turn_id.is_some() && candidate.turn_id.is_none() {
        return false;
    }
    if candidate.turn_id != current.turn_id
        && (candidate.turn_owner == current.turn_owner || candidate.working || current.working)
    {
        if let Some((candidate_start, current_start)) =
            candidate.turn_started_at.zip(current.turn_started_at)
        {
            if candidate_start != current_start {
                return candidate_start > current_start;
            }
            if current.working && candidate.finished() {
                return false; // A different turn with the same coarse start time cannot end this run.
            }
        }
    } else if candidate.working
        && matches!(
            current.execution_status.as_deref(),
            Some("completed" | "failed" | "interrupted")
        )
    {
        return false;
    }
    candidate.activity_at >= current.activity_at
}

fn summary_starts_in(summary: &HistorySummary, interval: &std::ops::Range<i64>) -> bool {
    summary.1 == "inProgress"
        && summary
            .2
            .is_some_and(|start| interval.contains(&seconds_or_millis(start)))
}

fn merge_rollout_activity(
    activities: &mut HashMap<String, ThreadActivity>,
    id: &str,
    mut activity: ThreadActivity,
    history: Option<&HistorySummary>,
) {
    if let Some(current) = activities.get_mut(id) {
        current.questions.merge(&activity.questions);
        activity.questions.merge(&current.questions);
        activity.last_user_message_at = activity
            .last_user_message_at
            .max(current.last_user_message_at);
        if current.turn_id.is_some() && current.turn_id == activity.turn_id {
            activity.metrics_revision = activity
                .metrics_revision
                .or_else(|| current.metrics_revision.clone());
            // Older task_complete records do not carry failure details.
            if current.execution_status.as_deref() == Some("failed")
                && activity.execution_status.as_deref() == Some("completed")
            {
                activity.execution_status = current.execution_status.clone();
            }
            activity.execution_ms = activity.execution_ms.or(current.execution_ms);
            activity.turn_ended_at = activity.turn_ended_at.or(current.turn_ended_at);
            activity.last_response_at = activity.last_response_at.max(current.last_response_at);
            if activity.diagnostic.is_none()
                && activity.execution_status.as_deref() == Some("failed")
            {
                activity.diagnostic = current.diagnostic.clone();
            }
        }
    }
    if activities
        .get(id)
        .is_none_or(|current| activity_is_current(&activity, current))
    {
        activities.insert(id.to_string(), activity);
    }
    if let Some(current) = activities.get_mut(id) {
        // Old rollout durations must not revive elapsed time or activity without a start boundary.
        if let Some(summary) = history
            .filter(|summary| summary.2.is_none() && current.turn_id.as_ref() == Some(&summary.0))
        {
            current.execution_status = (summary.1 != "inProgress").then(|| summary.1.clone());
            current.working = false;
            current.execution_started_at = None;
            current.execution_ms = None;
        }
    }
}

pub fn refresh_activities(
    snapshot: &mut SourceSnapshot,
    ids: &[String],
    history_ids: &[String],
    history_changed: bool,
) -> Result<ActivityUpdate, String> {
    let observation =
        backend_trace::Observation::capture("refresh", snapshot.backend, probe_backend, || {
            snapshot
                .chats
                .iter()
                .filter(|chat| chat.working)
                .filter_map(|chat| chat.execution_started_at)
                .max()
        });
    let cutoff = observation.apply(snapshot);
    refresh_activities_at(
        snapshot,
        ids,
        history_ids,
        history_changed,
        &codex_home()?,
        cutoff,
    )
}

fn probe_backend(
    previous: Option<(AppServerInstance, i64)>,
) -> Result<AppServerProbe, ProbeFailure> {
    #[cfg(windows)]
    return crate::desktop_logs::app_server_for(previous.map(|(instance, _)| instance))
        .map(|(probe, _)| probe);
    #[cfg(not(windows))]
    {
        let _ = previous;
        Err(ProbeFailure::at("platform_unsupported"))
    }
}

#[cfg(test)]
fn observe_backend(snapshot: &mut SourceSnapshot, probe: Option<AppServerProbe>) -> Option<i64> {
    backend_trace::Observation::capture(
        "refresh",
        snapshot.backend,
        |_| probe.ok_or(ProbeFailure::at("fixture_unknown")),
        || {
            snapshot
                .chats
                .iter()
                .filter(|chat| chat.working)
                .filter_map(|chat| chat.execution_started_at)
                .max()
        },
    )
    .apply(snapshot)
}

fn backend_boundary(
    previous: Option<(AppServerInstance, i64)>,
    probe: AppServerProbe,
    last_run: impl FnOnce() -> Option<i64>,
) -> Result<i64, ProbeFailure> {
    let backend = probe.instance;
    let started = backend.start_second_ms();
    let Some((old, floor)) = previous else {
        return Ok(started);
    };
    let switched_desktop = old.desktop.is_some() && old.desktop != backend.desktop;
    if switched_desktop && (probe.exited_desktop != old.desktop || backend.desktop.is_none()) {
        return Err(ProbeFailure::at("foreign_desktop_unconfirmed"));
    }
    if !switched_desktop {
        if old.same_process(backend) {
            return Ok(floor.max(started));
        }
        if started < old.start_second_ms() {
            // The old selector could persist a short-lived candidate as the backend.
            if !old.has_precise_start() && backend.has_precise_start() {
                return Ok(started);
            }
            return Err(ProbeFailure::at("backend_older_than_bound"));
        }
    }
    // A replacement can overlap the old backend's last confirmed run.
    Ok(started
        .max(floor)
        .max(last_run().map_or(0, |at| at.saturating_add(1))))
}

#[cfg(test)]
fn read_chat_service_tier(chat: &ChatSnapshot) -> Option<String> {
    match service_tiers::read(&chat.rollout_path, &chat.id) {
        Ok(Some(tier)) => tier,
        _ => chat
            .generation
            .as_ref()
            .and_then(|generation| generation.config.service_tier.clone()),
    }
}

pub(crate) fn report_desktop_log_coverage(logger: &crate::diagnostics::Logger) {
    diagnostics::report_desktop_coverage(logger);
}

pub(crate) type ChatTurnConfigReply = (
    String,
    Option<String>,
    Option<String>,
    Option<crate::metrics::SpeedConfig>,
);

pub(crate) fn read_chat_turn_tiers(
    home: &Path,
    chats: &[ChatSnapshot],
    include_details: bool,
    include_tier: bool,
) -> Vec<ChatTurnConfigReply> {
    let db = Connection::open_with_flags(
        home.join("thread_history_1.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .ok();
    let mut starts = db.as_ref().and_then(|db| {
        db.prepare("SELECT rollout_byte_offset FROM thread_turns WHERE thread_id=?1 AND turn_id=?2")
            .ok()
    });
    let mut latest = chats.iter().any(|chat| chat.turn_id.is_none() && !chat.working).then(|| db.as_ref()?.prepare(&format!(
        "SELECT turns.turn_id FROM thread_turns AS turns WHERE turns.thread_id=?1 AND {OBSERVED_TURN} ORDER BY turns.rollout_ordinal DESC LIMIT 1"
    )).ok()).flatten();
    let catalog = std::fs::File::open(home.join("models_cache.json"))
        .ok()
        .and_then(|file| {
            serde_json::from_reader::<_, serde_json::Value>(std::io::BufReader::new(file)).ok()
        })
        .unwrap_or_default();
    chats
        .iter()
        .map(|chat| {
            let owner = crate::rollout_log::fragment_id(&chat.rollout_path).unwrap_or(&chat.id);
            let turn = chat.turn_id.clone().or_else(|| {
                if chat.working {
                    return None;
                }
                latest.as_mut()?.query_row([owner], |r| r.get(0)).ok()
            });
            let offset = turn.as_deref().and_then(|turn| {
                starts
                    .as_mut()?
                    .query_row([owner, turn], |r| r.get::<_, Option<u64>>(0))
                    .ok()
                    .flatten()
            });
            let tier = include_tier
                .then(|| {
                    service_tiers::for_turn(
                        &chat.rollout_path,
                        owner,
                        turn.as_deref()?,
                        offset?,
                        &catalog,
                    )
                })
                .flatten();
            let config = include_details
                .then(|| {
                    let turn = turn.as_deref()?;
                    let mut config = chat
                        .generation
                        .as_ref()
                        .filter(|generation| generation.turn_id == turn)
                        .map(|generation| generation.config.clone())
                        .unwrap_or_default();
                    if config.model.is_none() || config.effort.is_none() {
                        if let Some(opening) = offset.and_then(|offset| {
                            service_tiers::context_for_turn(&chat.rollout_path, owner, turn, offset)
                        }) {
                            if config.effort.is_none()
                                && (config.model.is_none()
                                    || opening.model.is_none()
                                    || config.model == opening.model)
                            {
                                config.effort = opening.effort;
                            }
                            config.model = config.model.or(opening.model);
                        }
                    }
                    config.service_tier = tier.clone();
                    if let Some(display) = config
                        .model
                        .as_deref()
                        .and_then(|model| {
                            catalog["models"]
                                .as_array()?
                                .iter()
                                .find(|item| item["slug"] == model)?["display_name"]
                                .as_str()
                        })
                        .filter(|text| !text.trim().is_empty())
                    {
                        config.model = Some(display.to_owned());
                    }
                    Some(config)
                })
                .flatten();
            (chat.id.clone(), turn, tier, config)
        })
        .collect()
}

fn refresh_activities_at(
    snapshot: &mut SourceSnapshot,
    ids: &[String],
    history_ids: &[String],
    history_changed: bool,
    home: &Path,
    cutoff: Option<i64>,
) -> Result<ActivityUpdate, String> {
    refresh_activities_at_clock(
        snapshot,
        ids,
        history_ids,
        history_changed,
        home,
        cutoff,
        || (time::OffsetDateTime::now_utc().unix_timestamp_nanos() / 1_000_000) as i64,
    )
}

fn refresh_activities_at_clock(
    snapshot: &mut SourceSnapshot,
    ids: &[String],
    history_ids: &[String],
    history_changed: bool,
    home: &Path,
    cutoff: Option<i64>,
    clock: impl FnOnce() -> i64,
) -> Result<ActivityUpdate, String> {
    let mut metadata_changed = HashSet::new();
    let history_changes = history_changed
        .then(|| {
            snapshot
                .activity_dates
                .changes(&home.join("thread_history_1.sqlite"))
        })
        .flatten()
        .map(|rows| rows.into_iter().collect::<HashSet<_>>());
    if history_changed {
        let invalidated = Arc::make_mut(&mut snapshot.activity_dates)
            .refresh(&home.join("thread_history_1.sqlite"))?;
        if invalidated {
            snapshot.history_loaded = false;
            snapshot.history_summaries = Arc::default();
            snapshot.unverified_runs.clear();
        }
        for chat in &mut snapshot.chats {
            if invalidated {
                let chat = Arc::make_mut(chat);
                chat.last_input_at = 0;
                chat.generation = None;
                startup::apply(chat, ThreadActivity::default());
                metadata_changed.insert(chat.id.clone());
            }
            let owner = crate::rollout_log::fragment_id(&chat.rollout_path).unwrap_or(&chat.id);
            let at = snapshot
                .activity_dates
                .get(&chat.id)
                .max(snapshot.activity_dates.get(owner));
            let input = snapshot
                .activity_dates
                .input_at(&chat.id)
                .max(snapshot.activity_dates.input_at(owner))
                .max(chat.last_user_message_at);
            if at > chat.last_activity_at || input > chat.last_input_at {
                let chat = Arc::make_mut(chat);
                chat.last_activity_at = chat.last_activity_at.max(at);
                chat.last_input_at = chat.last_input_at.max(input);
                metadata_changed.insert(chat.id.clone());
            }
        }
    }
    let initial = history_changed && !snapshot.history_loaded;
    let requested: HashSet<_> = ids.iter().cloned().collect();
    let mut bootstrap = if initial {
        read_thread_activity(&home.join("thread_history_1.sqlite"), cutoff)?
    } else {
        HashMap::new()
    };
    if initial && home.join("thread_history_1.sqlite").is_file() {
        let db = Connection::open_with_flags(
            home.join("thread_history_1.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .map_err(|e| e.to_string())?;
        for (id, questions) in questions::Questions::read_all(&db)? {
            if let Some(activity) = bootstrap.get_mut(&id) {
                activity.questions = questions;
            }
        }
    }
    let mut ids: HashSet<String> = ids.iter().cloned().collect();
    let mut history_ids: HashSet<String> = history_ids.iter().cloned().collect();
    if let Some(cutoff) = cutoff.map(seconds_or_millis) {
        for chat in snapshot.chats.iter().filter(|chat| {
            chat.working && chat.execution_started_at.is_none_or(|start| start < cutoff)
        }) {
            ids.insert(chat.id.clone());
            history_ids.insert(chat.id.clone());
        }
    }
    let mut questions_only = HashSet::new();
    if initial {
        for chat in &snapshot.chats {
            let owner = crate::rollout_log::fragment_id(&chat.rollout_path).unwrap_or(&chat.id);
            if let Some(activity) = bootstrap.get(owner).or_else(|| bootstrap.get(&chat.id)) {
                ids.insert(chat.id.clone());
                if !requested.contains(&chat.id)
                    && !activity.working
                    && !activity.questions.is_pending()
                {
                    questions_only.insert(chat.id.clone());
                }
            }
        }
    }
    if history_changed {
        // Async answers can arrive after turn completion without changing its status.
        for chat in snapshot.chats.iter().filter(|chat| {
            chat.waiting_for_input
                && history_changes.as_ref().is_none_or(|changed| {
                    changed.contains(&chat.id)
                        || crate::rollout_log::fragment_id(&chat.rollout_path)
                            .is_some_and(|owner| changed.contains(owner))
                })
        }) {
            if ids.insert(chat.id.clone()) {
                questions_only.insert(chat.id.clone());
            }
            history_ids.insert(chat.id.clone());
        }
    }
    if cutoff.is_some() {
        for id in &snapshot.unverified_runs {
            ids.insert(id.clone());
            history_ids.insert(id.clone());
            questions_only.remove(id);
        }
    }
    let summaries = if history_changed {
        let summaries = read_history_summaries(&home.join("thread_history_1.sqlite"))?;
        let owners: HashMap<_, _> = snapshot
            .chats
            .iter()
            .flat_map(|chat| {
                [
                    (chat.id.as_str(), &chat.id),
                    (
                        crate::rollout_log::fragment_id(&chat.rollout_path).unwrap_or(&chat.id),
                        &chat.id,
                    ),
                ]
            })
            .collect();
        for (id, summary) in &summaries {
            if !initial && snapshot.history_summaries.get(id) != Some(summary) {
                if let Some(owner) = owners.get(id.as_str()) {
                    ids.insert((*owner).clone());
                    history_ids.insert((*owner).clone());
                    questions_only.remove(*owner);
                }
            }
        }
        Some(summaries)
    } else {
        None
    };
    if let Some(interval) = snapshot
        .backend_observation
        .as_ref()
        .and_then(backend_trace::Observation::recheck_starts)
    {
        let known = summaries.as_ref().unwrap_or(&snapshot.history_summaries);
        for chat in &snapshot.chats {
            let owner = crate::rollout_log::fragment_id(&chat.rollout_path).unwrap_or(&chat.id);
            let projected = known.get(owner).or_else(|| known.get(&chat.id));
            if projected.is_some_and(|row| summary_starts_in(row, &interval))
                || chat
                    .turn_started_at
                    .is_some_and(|start| interval.contains(&start))
                    && chat.turn_ended_at.is_none()
                    && !matches!(
                        chat.execution_status.as_deref(),
                        Some("completed" | "failed" | "interrupted")
                    )
            {
                ids.insert(chat.id.clone());
                history_ids.insert(chat.id.clone());
                questions_only.remove(&chat.id);
            }
        }
    }
    let seed_agents = history_changed && (initial || !snapshot.speed_agents_initialized);
    if speed_agents::refresh(
        snapshot,
        cutoff,
        &requested,
        summaries.as_ref(),
        history_changes.as_ref(),
        seed_agents,
    ) {
        snapshot.speed_agents = speed_agents::visible(&snapshot.agent_catalog);
    }
    snapshot.speed_agents_initialized |= history_changed;
    let speed_agents = Some(snapshot.speed_agents.clone());
    if ids.is_empty() {
        if let Some(summaries) = summaries {
            snapshot.history_summaries = Arc::new(summaries);
        }
        snapshot.history_loaded |= initial;
        let projects = validate_project_paths(snapshot);
        return Ok(ActivityUpdate {
            chats: snapshot
                .chats
                .iter()
                .filter(|c| metadata_changed.contains(&c.id))
                .map(|chat| chat.as_ref().clone())
                .collect(),
            projects,
            startup_more: false,
            backend_recovery_pending: snapshot.backend_recovery_pending(),
            speed_agents,
        });
    }
    let database = home.join("thread_history_1.sqlite");
    let history = if !history_ids.is_empty() && database.is_file() {
        Some(
            Connection::open_with_flags(
                database,
                OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
            )
            .map_err(|error| error.to_string())?,
        )
    } else {
        None
    };
    let has_error = match history.as_ref() {
        Some(connection) => connection.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('thread_turns') WHERE name='error_json')",
            [],
            |row| row.get::<_, bool>(0),
        ).map_err(|error| error.to_string())?,
        None => false,
    };
    let mut activities = HashMap::new();
    for id in &ids {
        let Some(chat) = snapshot.chats.iter_mut().find(|chat| &chat.id == id) else {
            continue;
        };
        activities.insert(
            id.clone(),
            bootstrap
                .remove(crate::rollout_log::fragment_id(&chat.rollout_path).unwrap_or(id))
                .or_else(|| bootstrap.remove(id))
                .filter(|activity| activity_is_current(activity, &ThreadActivity::from_chat(chat)))
                .unwrap_or_else(|| ThreadActivity::from_chat(chat)),
        );
        if history_ids.contains(id) {
            if let Some(connection) = history.as_ref() {
                if let Some(activity) =
                    read_thread_activity_for(connection, id, &chat.rollout_path, cutoff, has_error)?
                {
                    let mut activity = activity;
                    activity.questions.merge(&chat.questions);
                    activity.last_user_message_at =
                        activity.last_user_message_at.max(chat.last_user_message_at);
                    if activity.turn_id == chat.turn_id {
                        activity.metrics_revision = chat.metrics_revision.clone();
                        activity.turn_ended_at = activity.turn_ended_at.or(chat.turn_ended_at);
                    }
                    if activities
                        .get(id)
                        .is_none_or(|current| activity_is_current(&activity, current))
                    {
                        activities.insert(id.clone(), activity);
                    }
                }
            }
        }
        // An answer-only history notification must not decode unrelated compressed archives.
        if !questions_only.contains(id) {
            let stamp = startup::stamp(&chat.rollout_path);
            let read = rollout::read_rollout_for_refresh(
                &chat.rollout_path,
                cutoff,
                id,
                &mut snapshot.refresh_reads,
            );
            if let Ok(activity) = read {
                if let Some(stamp) = stamp {
                    if snapshot.startup_stamps.get(id).is_some_and(|old| {
                        old.path != stamp.path
                            || old.created != stamp.created
                            || stamp.len < old.len
                            || (stamp.len == old.len && stamp.modified != old.modified)
                    }) {
                        Arc::make_mut(chat).usage_source_revision += 1;
                    }
                    snapshot.startup_stamps.insert(id.clone(), stamp);
                } else if snapshot.startup_stamps.remove(id).is_some() {
                    Arc::make_mut(chat).usage_source_revision += 1;
                }
                if let Some(activity) = activity {
                    let owner = crate::rollout_log::fragment_id(&chat.rollout_path).unwrap_or(id);
                    let summaries = summaries.as_ref().unwrap_or(&snapshot.history_summaries);
                    merge_rollout_activity(
                        &mut activities,
                        id,
                        activity,
                        summaries.get(owner).or_else(|| summaries.get(id)),
                    );
                }
            }
        }
    }
    let active_turns = snapshot
        .chats
        .iter()
        .filter(|chat| chat.working)
        .filter_map(|chat| chat.turn_id.clone())
        .chain(
            activities
                .values()
                .filter(|activity| activity.working)
                .filter_map(|activity| activity.turn_id.clone()),
        )
        .collect();
    let retries = diagnostics::read_retries(
        home,
        &active_turns,
        cutoff,
        snapshot.backend.and_then(|(instance, _)| instance.desktop),
    );
    let now = clock();
    let mut changed = Vec::new();
    for chat in &mut snapshot.chats {
        if !ids.contains(&chat.id) {
            continue;
        }
        if let Some(mut activity) = activities.remove(&chat.id) {
            let chat = Arc::make_mut(chat);
            chat.last_activity_at = chat.last_activity_at.max(activity.last_activity_at());
            let previous = chat.working.then(|| ThreadActivity::from_chat(chat));
            activity.reconcile_working(previous.as_ref(), cutoff);
            if cutoff.is_none()
                && activity.needs_backend_confirmation(snapshot.backend.map(|(_, floor)| floor))
            {
                snapshot.unverified_runs.insert(chat.id.clone());
            } else if cutoff.is_some()
                || activity.working
                || activity.finished()
                || chat.turn_id != activity.turn_id
            {
                snapshot.unverified_runs.remove(&chat.id);
            }
            activity.update_diagnostic(
                activity.turn_id.as_ref().and_then(|turn| retries.get(turn)),
                now,
            );
            chat.turn_id = activity.turn_id;
            chat.turn_started_at = activity.turn_started_at;
            chat.turn_ended_at = activity.turn_ended_at;
            chat.turn_owner = activity.turn_owner;
            chat.metrics_revision = activity.metrics_revision;
            chat.generation = activity.generation;
            chat.working = activity.working;
            chat.waiting_for_input = activity.questions.is_pending();
            chat.waiting_for_input_at = activity.questions.pending_since();
            chat.questions = activity.questions;
            chat.last_user_message_at = activity.last_user_message_at;
            chat.last_input_at = chat.last_input_at.max(chat.last_user_message_at);
            chat.execution_started_at = activity.execution_started_at;
            chat.execution_ms = activity.execution_ms;
            chat.execution_status = activity.execution_status;
            chat.activity_at = activity.activity_at;
            chat.diagnostic = activity.diagnostic;
            chat.activity_synced =
                activity.observed || chat.execution_status.is_some() || chat.waiting_for_input;
        }
        changed.push(chat.as_ref().clone());
    }
    changed.extend(
        snapshot
            .chats
            .iter()
            .filter(|chat| metadata_changed.contains(&chat.id) && !ids.contains(&chat.id))
            .map(|chat| chat.as_ref().clone()),
    );
    for chat in &changed {
        if let Some(project) = snapshot
            .projects
            .iter_mut()
            .find(|project| project.id == chat.project_id)
        {
            project.latest = project.latest.max(chat.last_user_message_at);
        }
    }
    if let Some(summaries) = summaries {
        snapshot.history_summaries = Arc::new(summaries);
    }
    snapshot.history_loaded |= initial;
    snapshot.activity_pending.retain(|id| !ids.contains(id));
    if cutoff.is_some() {
        snapshot.unverified_runs.clear();
    }
    let projects = validate_project_paths(snapshot);
    Ok(ActivityUpdate {
        chats: changed,
        projects,
        startup_more: false,
        backend_recovery_pending: snapshot.backend_recovery_pending(),
        speed_agents,
    })
}

fn validate_project_paths(snapshot: &mut SourceSnapshot) -> Vec<ProjectSnapshot> {
    let mut changed = Vec::new();
    for project in snapshot.projects.iter_mut().filter(|p| !p.path_checked) {
        project.error = project_path_error(project.path.as_deref());
        project.path_valid = project.error.is_none();
        project.path_checked = true;
        changed.push(project.clone());
    }
    changed
}

fn read_thread_activity_for(
    connection: &Connection,
    id: &str,
    rollout_path: &Path,
    cutoff: Option<i64>,
    has_error: bool,
) -> Result<Option<ThreadActivity>, String> {
    let fragment = crate::rollout_log::fragment_id(rollout_path).unwrap_or(id);
    let error_column = if has_error {
        "turns.error_json"
    } else {
        "NULL"
    };
    let sql = format!(
        "SELECT turns.thread_id, turns.status, turns.started_at, turns.completed_at, \
         turns.duration_ms, (SELECT MAX(created_at_ms) FROM thread_items WHERE thread_id IN (?1,?2) AND item_type='userMessage'), \
         turns.turn_id, {error_column}, \
         (SELECT MAX(created_at_ms) FROM thread_items WHERE thread_id=?1 AND turn_id=turns.turn_id AND item_type='contextCompaction') \
         FROM thread_turns AS turns WHERE turns.thread_id=?1 \
         AND {OBSERVED_TURN} \
         ORDER BY turns.rollout_ordinal DESC LIMIT 1"
    );
    let mut statement = connection
        .prepare(&sql)
        .map_err(|error| error.to_string())?;
    for owner in std::iter::once(fragment).chain((fragment != id).then_some(id)) {
        let mut rows = statement
            .query(rusqlite::params![owner, id])
            .map_err(|error| error.to_string())?;
        let activity = rows
            .next()
            .map_err(|error| error.to_string())?
            .map(|row| activity_from_row(row, cutoff).map(|(_, activity)| activity))
            .transpose()
            .map_err(|error| error.to_string())?;
        if let Some(mut activity) = activity {
            activity.questions = questions::Questions::read(connection, owner)?;
            return Ok(Some(activity));
        }
    }
    Ok(None)
}

fn read_thread_activity(
    database: &Path,
    app_server_started_at: Option<i64>,
) -> Result<HashMap<String, ThreadActivity>, String> {
    if !database.is_file() {
        return Ok(HashMap::new());
    }
    let connection = Connection::open_with_flags(
        database,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|error| format!("无法只读打开 Codex 历史库：{error}"))?;
    // Older history schemas still provide status, even without detailed errors.
    let has_error: bool = connection.query_row("SELECT EXISTS(SELECT 1 FROM pragma_table_info('thread_turns') WHERE name='error_json')", [], |row| row.get(0)).map_err(|error| error.to_string())?;
    let error_column = if has_error {
        "turns.error_json"
    } else {
        "NULL"
    };
    let mut statement = connection
        .prepare(
            &format!("WITH latest_turn AS (
               SELECT thread_id, MAX(rollout_ordinal) AS rollout_ordinal
               FROM thread_turns
               WHERE {OBSERVED_TURN}
               GROUP BY thread_id
             ), latest_message AS (
               SELECT thread_id, MAX(created_at_ms) AS created_at_ms
               FROM thread_items
               WHERE item_type = 'userMessage'
               GROUP BY thread_id
             )
             SELECT turns.thread_id, turns.status, turns.started_at, turns.completed_at,
                    turns.duration_ms, messages.created_at_ms, turns.turn_id, {error_column},
                    (SELECT MAX(created_at_ms) FROM thread_items WHERE thread_id=turns.thread_id AND turn_id=turns.turn_id AND item_type='contextCompaction')
             FROM latest_turn
             JOIN thread_turns AS turns
               ON turns.thread_id = latest_turn.thread_id
              AND turns.rollout_ordinal = latest_turn.rollout_ordinal
             LEFT JOIN latest_message AS messages ON messages.thread_id = turns.thread_id"),
        )
        .map_err(|error| format!("无法读取 Codex 活动状态：{error}"))?;
    let rows = statement
        .query_map([], |row| activity_from_row(row, app_server_started_at))
        .map_err(|error| format!("无法查询 Codex 活动状态：{error}"))?;
    rows.collect::<Result<HashMap<_, _>, _>>()
        .map_err(|error| format!("无法解码 Codex 活动状态：{error}"))
}

fn activity_from_row(
    row: &rusqlite::Row<'_>,
    app_server_started_at: Option<i64>,
) -> rusqlite::Result<(String, ThreadActivity)> {
    let thread_id: String = row.get(0)?;
    let status: String = row.get(1)?;
    let started_at: Option<i64> = row.get(2)?;
    let completed_at: Option<i64> = row.get(3)?;
    let duration_ms: Option<i64> = row.get(4)?;
    // Legacy durations without a start boundary cannot establish elapsed time.
    let duration_ms = started_at.and_then(|start| {
        execution_duration(
            duration_ms,
            Some(seconds_or_millis(start)),
            completed_at.map(seconds_or_millis),
        )
    });
    let last_user_message_at = row.get::<_, Option<i64>>(5)?.unwrap_or(0);
    let activity_at = completed_at
        .or(started_at)
        .map(seconds_or_millis)
        .unwrap_or(last_user_message_at);
    let error_json: Option<String> = row.get(7)?;
    let diagnostic = error_json
        .and_then(|value| serde_json::from_str::<serde_json::Value>(&value).ok())
        .filter(|value| !value.is_null())
        .map(|value| Diagnostic::from_error(&value, activity_at, "thread-history"));
    let working = status == "inProgress"
        && started_at
            .zip(app_server_started_at)
            .is_some_and(|(start, cutoff)| {
                start > 0 && seconds_or_millis(start) >= seconds_or_millis(cutoff)
            });
    Ok((
        thread_id.clone(),
        ThreadActivity {
            turn_id: row.get(6)?,
            turn_started_at: started_at.filter(|start| *start > 0).map(seconds_or_millis),
            turn_ended_at: completed_at
                .filter(|end| *end > 0 && status != "inProgress")
                .map(seconds_or_millis),
            turn_owner: Some(thread_id),
            working,
            unverified_work: status == "inProgress" && app_server_started_at.is_none(),
            last_user_message_at,
            execution_started_at: started_at.filter(|_| working).map(seconds_or_millis),
            execution_ms: (!working && status != "interrupted")
                .then_some(duration_ms)
                .flatten(),
            execution_status: (!(status == "inProgress" && !working)).then_some(status),
            activity_at,
            date_at: activity_at,
            diagnostic,
            last_response_at: row.get::<_, Option<i64>>(8)?.unwrap_or(0),
            ..Default::default()
        },
    ))
}

fn desktop_app_server_started_at() -> Option<i64> {
    desktop_app_server().map(|(instance, _)| instance.started_at)
}

#[cfg(windows)]
fn desktop_app_server() -> Option<(crate::desktop_logs::AppServerInstance, Option<PathBuf>)> {
    crate::desktop_logs::app_server()
}

#[cfg(not(windows))]
fn desktop_app_server() -> Option<(crate::desktop_logs::AppServerInstance, Option<PathBuf>)> {
    None
}

fn explicit_project_membership(
    thread: &ThreadRow,
    assignments: &HashMap<String, String>,
    projectless: &HashSet<String>,
    known: &HashSet<String>,
) -> Option<String> {
    if projectless.contains(&thread.id) {
        return Some("synthetic:uncategorized".into());
    }
    assignments
        .get(&thread.id)
        .or(thread.project_id.as_ref())
        .filter(|id| known.contains(*id))
        .cloned()
}

pub(crate) type ChatTreeMemberships = (HashMap<String, String>, HashSet<String>);

pub(crate) fn chat_project_memberships(
    home: &Path,
    ids: &HashSet<String>,
) -> Result<ChatTreeMemberships, String> {
    let database = home.join("state_5.sqlite");
    let identity = snapshot_identity_at(&database, home)?;
    let connection = Connection::open_with_flags(&database, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| error.to_string())?;
    let (projects, assignments, projectless, _, _, _) =
        read_global_state(&home.join(".codex-global-state.json"))?;
    let known = projects.into_iter().map(|project| project.id).collect();
    let agents: HashSet<_> = speed_agents::catalog(&connection, None, &mut Vec::new())?
        .into_iter()
        .map(|agent| agent.id)
        .collect();
    let mut memberships = HashMap::new();
    let mut archived = HashSet::new();
    for thread in read_threads(&connection)?
        .into_iter()
        .filter(|thread| ids.contains(&thread.id) && !agents.contains(&thread.id))
    {
        if let Some(project) =
            explicit_project_membership(&thread, &assignments, &projectless, &known)
        {
            if thread.archived {
                archived.insert(thread.id.clone());
            }
            memberships.insert(thread.id, project);
        }
    }
    if identity != snapshot_identity_at(&database, home)? {
        return Err("Codex source changed; retry.".into());
    }
    Ok((memberships, archived))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UnreadVersion {
    pub thread_id: String,
    pub turn_id: Option<String>,
    pub turn_ended_at: Option<i64>,
}

pub(crate) fn check_unread_version(home: &Path, captured: &UnreadVersion) -> Result<(), String> {
    let id = &captured.thread_id;
    let Some(expected_turn) = captured.turn_id.as_deref() else {
        return Err("菜单打开时没有可确认的轮次".into());
    };
    let open = |path| {
        Connection::open_with_flags(home.join(path), OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(|error| format!("无法核对对话轮次：{error}"))
    };
    let catalog = open("state_5.sqlite")?;
    let path: String = catalog
        .query_row(
            "SELECT rollout_path FROM threads WHERE id=?1 AND archived=0",
            [id],
            |row| row.get(0),
        )
        .map_err(|_| "对话已归档、移除或无法读取".to_owned())?;
    let path = Path::new(&path);
    let mut activities = HashMap::new();
    if home.join("thread_history_1.sqlite").is_file() {
        let history = open("thread_history_1.sqlite")?;
        let has_error = history.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('thread_turns') WHERE name='error_json')", [], |row| row.get(0),
        ).map_err(|error| error.to_string())?;
        if let Some(activity) = read_thread_activity_for(&history, id, path, Some(0), has_error)? {
            activities.insert(id.clone(), activity);
        }
    }
    if !path.as_os_str().is_empty() {
        if let Some(activity) = rollout::read_rollout_snapshot(path, Some(0), id)? {
            merge_rollout_activity(&mut activities, id, activity, None);
        }
    }
    let latest = activities.remove(id).ok_or("没有最新轮次记录，已跳过")?;
    let ended_at_matches =
        captured.turn_ended_at.is_none() || latest.turn_ended_at == captured.turn_ended_at;
    if latest.turn_id.as_deref() != Some(expected_turn)
        || !latest.finished()
        || !ended_at_matches
        || latest.execution_status.as_deref() == Some("failed")
        || latest
            .diagnostic
            .as_ref()
            .is_some_and(|issue| issue.severity != "warning")
    {
        return Err("对话轮次或状态已变化，已跳过".into());
    }
    Ok(())
}

pub(crate) fn read_local_unread(home: &Path) -> Result<HashSet<String>, String> {
    read_global_state(&home.join(".codex-global-state.json"))?
        .5
        .ok_or_else(|| "Codex 未提供可确认的本地已读状态".into())
}

fn read_global_state(
    path: &Path,
) -> Result<
    (
        Vec<ProjectRow>,
        HashMap<String, String>,
        HashSet<String>,
        HashSet<String>,
        HashSet<String>,
        Option<HashSet<String>>,
    ),
    String,
> {
    let mut state = match fs::read(path) {
        Ok(bytes) => serde_json::from_slice::<serde_json::Map<String, serde_json::Value>>(&bytes)
            .map_err(|error| format!("无法解析 Codex 全局状态：{error}"))?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Default::default(),
        Err(error) => return Err(format!("无法读取 Codex 全局状态：{error}")),
    };
    state.extend(global_state_settings(
        path.parent().unwrap_or(Path::new(".")),
    )?);
    let state: GlobalState = serde_json::from_value(serde_json::Value::Object(state))
        .map_err(|error| format!("无法解析 Codex 全局状态：{error}"))?;
    let order: HashMap<_, _> = state
        .project_order
        .into_iter()
        .enumerate()
        .map(|(index, id)| (id, index))
        .collect();
    let mut projects: Vec<_> = state.local_projects.into_iter().collect();
    projects.sort_by(|(left_id, left), (right_id, right)| {
        order
            .get(left_id)
            .copied()
            .unwrap_or(usize::MAX)
            .cmp(&order.get(right_id).copied().unwrap_or(usize::MAX))
            .then_with(|| left.name.cmp(&right.name))
            .then_with(|| left_id.cmp(right_id))
    });
    let projects = projects
        .into_iter()
        .map(|(id, project)| ProjectRow {
            id,
            name: project.name,
            path: project.root_paths.into_iter().next(),
        })
        .collect();
    let assignments = state
        .thread_project_assignments
        .into_iter()
        .map(|(thread_id, assignment)| (thread_id, assignment.project_id))
        .collect();
    let unread_thread_ids = state.thread_read_state.local_unread();
    Ok((
        projects,
        assignments,
        state.projectless_thread_ids,
        state.pinned_thread_ids,
        state.pinned_project_ids,
        unread_thread_ids,
    ))
}

// Only these settings affect the catalog; unrelated desktop writes must not trigger scans.
pub(crate) fn global_state_settings(
    home: &Path,
) -> Result<serde_json::Map<String, serde_json::Value>, String> {
    let path = home.join(".codex-global-state.sqlite");
    if !path.is_file() {
        return Ok(Default::default());
    }
    let connection = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;
    let mut statement = connection.prepare("SELECT key,value FROM settings WHERE scope='global' AND key IN ('local-projects','project-order','thread-project-assignments','projectless-thread-ids','pinned-thread-ids','pinned-project-ids','electron-thread-read-state-v1')")
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?;
    rows.map(|r| {
        let (key, value) = r.map_err(|e| e.to_string())?;
        Ok((
            key,
            serde_json::from_str(&value).map_err(|e| e.to_string())?,
        ))
    })
    .collect()
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct IndexTitle {
    title: String,
    at: i64,
}

fn read_index_titles(path: &Path) -> Result<HashMap<String, IndexTitle>, String> {
    use std::io::BufRead;
    #[derive(Deserialize)]
    struct Entry {
        id: String,
        thread_name: String,
        updated_at: String,
    }
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(HashMap::new()),
        Err(error) => return Err(format!("无法读取 Codex 标题索引：{error}")),
    };
    let mut titles = HashMap::<String, IndexTitle>::new();
    for line in std::io::BufReader::new(file).lines() {
        let line = line.map_err(|e| e.to_string())?;
        let Ok(entry) = serde_json::from_str::<Entry>(&line) else {
            continue;
        };
        let Ok(at) = time::OffsetDateTime::parse(
            &entry.updated_at,
            &time::format_description::well_known::Rfc3339,
        ) else {
            continue;
        };
        if entry.thread_name.trim().is_empty() {
            continue;
        }
        let at = (at.unix_timestamp_nanos() / 1_000_000) as i64;
        if titles.get(&entry.id).is_none_or(|old| at >= old.at) {
            titles.insert(
                entry.id,
                IndexTitle {
                    title: entry.thread_name,
                    at,
                },
            );
        }
    }
    Ok(titles)
}

pub(crate) fn thread_title_expression(connection: &Connection) -> Result<&'static str, String> {
    let columns = connection
        .prepare("PRAGMA table_info(threads)")
        .map_err(|e| e.to_string())?
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let has_name = columns.iter().any(|name| name == "name");
    Ok(if has_name {
        "CASE WHEN name IS NOT NULL AND trim(name) != '' THEN name ELSE title END"
    } else {
        "title"
    })
}

fn read_threads(connection: &Connection) -> Result<Vec<ThreadRow>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, title, name, created_at, updated_at, archived, rollout_path, project_id\n             FROM threads\n             WHERE COALESCE(thread_source, '') NOT IN ('guardian_review', 'subagent')\n             ORDER BY updated_at DESC, id",
        )
        .map_err(|error| format!("无法读取 Codex Thread schema：{error}"))?;
    let rows = statement
        .query_map([], |row| {
            Ok(ThreadRow {
                id: row.get(0)?,
                title: row.get(1)?,
                name: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
                archived: row.get::<_, i64>(5)? != 0,
                rollout_path: PathBuf::from(row.get::<_, String>(6)?),
                project_id: row.get(7)?,
            })
        })
        .map_err(|error| format!("无法查询 Codex Chat：{error}"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("无法解码 Codex Chat：{error}"))
}

fn project_path_error(path: Option<&str>) -> Option<String> {
    let Some(path) = path.filter(|path| !path.trim().is_empty()) else {
        return Some("未配置项目文件夹".to_string());
    };
    match fs::metadata(path) {
        Ok(metadata) if metadata.is_dir() => None,
        Ok(_) => Some(format!("项目路径不是文件夹：{path}")),
        Err(error) => Some(format!("无法访问项目路径：{path}（{error}）")),
    }
}

fn require_table(connection: &Connection, table: &str, required: &[&str]) -> Result<(), String> {
    let mut statement = connection
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|error| format!("无法检查 {table} schema：{error}"))?;
    let columns = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| format!("无法读取 {table} schema：{error}"))?
        .collect::<Result<HashSet<_>, _>>()
        .map_err(|error| format!("无法解码 {table} schema：{error}"))?;
    let missing: Vec<_> = required
        .iter()
        .filter(|column| !columns.contains(**column))
        .copied()
        .collect();
    if missing.is_empty() {
        Ok(())
    } else {
        Err(format!(
            "Unsupported Codex schema：{table} 缺少 {}",
            missing.join(", ")
        ))
    }
}

fn seconds_or_millis(value: i64) -> i64 {
    if value > 10_000_000_000 {
        value
    } else {
        value.saturating_mul(1000)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[cfg(windows)]
    #[test]
    fn live_backend_binding_replay_preserves_three_turns_and_repairs_the_legacy_checkpoint() {
        use crate::desktop_logs::{select_app_server, DesktopInstance};
        let dir = tempdir().unwrap();
        let home = dir.path();
        let catalog = Connection::open(home.join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,project_id TEXT,thread_source TEXT,source TEXT);
            INSERT INTO threads VALUES('fbfbb','Replay A',NULL,1796529480,1796529780,0,'','', 'agent_created_thread','vscode'),
            ('47d33','Replay B',NULL,1796529480,1796529780,0,'','', 'agent_created_thread','vscode'),
            ('18640','Replay C',NULL,1796529480,1796529780,0,'','', 'agent_created_thread','vscode');").unwrap();
        fs::write(home.join(".codex-global-state.json"), "{}").unwrap();
        let history = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        history.execute_batch("CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,duration_ms INTEGER,first_user_item_id TEXT);
            CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,rollout_ordinal INTEGER,updated_at_ordinal INTEGER,created_at_ms INTEGER,completed_at_ms INTEGER,item_json TEXT);
            CREATE TABLE thread_history_projection_state(thread_id TEXT,next_rollout_ordinal INTEGER,next_rollout_byte_offset INTEGER);
            INSERT INTO thread_history_projection_state VALUES('fbfbb',2,200),('47d33',2,200),('18640',2,200);
            INSERT INTO thread_turns VALUES('fbfbb','turn-a',1,'inProgress',1796529497,NULL,NULL,'a'),
              ('47d33','turn-b',1,'inProgress',1796529565,NULL,NULL,'b');").unwrap();
        // The third row is confirmed by its rollout even if the receiver's history has no matching turn.
        let rollout = home.join("third.jsonl");
        fs::write(&rollout, concat!(
            "{\"timestamp\":\"2026-12-06T04:02:28Z\",\"type\":\"session_meta\",\"payload\":{\"id\":\"18640\"}}\n",
            "{\"timestamp\":\"2026-12-06T04:02:28Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\",\"turn_id\":\"turn-c\",\"started_at\":1796529748}}\n",
        )).unwrap();
        catalog
            .execute(
                "UPDATE threads SET rollout_path=?1 WHERE id='18640'",
                [rollout.to_str().unwrap()],
            )
            .unwrap();
        let ids = ["fbfbb".into(), "47d33".into(), "18640".into()];
        let desktop = DesktopInstance {
            pid: 5040,
            started_ms: 1796447930641,
        };
        let a = 1796447935292_i64;
        let b = 1796529772450_i64;
        let mut table = HashMap::from([
            (5040, (0, "ChatGPT.exe".to_owned())),
            (12804, (5040, "ChatGPT.exe".to_owned())),
            (9540, (12804, "codex.exe".to_owned())),
        ]);
        let read = |pid| {
            Ok(match pid {
                9540 => Some((a, None)),
                51868 => Some((b, None)),
                _ => None,
            })
        };
        let lookup = |table: &HashMap<_, _>, prev| {
            select_app_server(table, desktop, prev, |_| Ok(true), read).map(|(instance, _)| {
                AppServerProbe {
                    instance,
                    exited_desktop: None,
                }
            })
        };
        let replay_clock = std::cell::Cell::new(1796529772000);
        let step = |snap: &mut SourceSnapshot, table: &HashMap<_, _>, ids: &[String], changed| {
            let check = backend_trace::Observation::capture(
                "refresh",
                snap.backend,
                |prev| lookup(table, prev.map(|(server, _)| server)),
                || {
                    snap.chats
                        .iter()
                        .filter(|chat| chat.working)
                        .filter_map(|chat| chat.execution_started_at)
                        .max()
                },
            );
            let cutoff = check.apply(snap);
            refresh_activities_at_clock(snap, ids, ids, changed, home, cutoff, || {
                replay_clock.get()
            })
            .unwrap()
        };
        let working = |snapshot: &SourceSnapshot| {
            snapshot
                .chats
                .iter()
                .filter(|chat| chat.working)
                .map(|chat| (chat.id.clone(), chat.execution_started_at.unwrap()))
                .collect::<HashMap<_, _>>()
        };
        let mut snapshot = scan_catalog_at(home).unwrap();
        let initial_rows = snapshot.chats.clone();
        let mut frames = vec![step(&mut snapshot, &table, &ids, true)];
        assert_eq!(snapshot.backend.unwrap().0.pid, 9540);
        let started = working(&snapshot);
        assert_eq!(
            started,
            HashMap::from([
                ("fbfbb".into(), 1796529497000),
                ("47d33".into(), 1796529565000),
                ("18640".into(), 1796529748000)
            ])
        );
        table.insert(51868, (12804, "codex.exe".into()));
        assert_eq!(
            lookup(&table, None).unwrap_err().step,
            "app_server_ambiguous"
        );
        let mut unbound = scan_catalog_at(home).unwrap();
        step(&mut unbound, &table, &ids, true);
        assert!(working(&unbound).is_empty());
        let unavailable = ProbeFailure::at("app_server_started");
        assert_eq!(
            select_app_server(
                &table,
                desktop,
                snapshot.backend.map(|(server, _)| server),
                |_| Ok(true),
                |pid| if pid == 9540 {
                    Err(unavailable)
                } else {
                    read(pid)
                }
            )
            .unwrap_err(),
            unavailable
        );
        frames.push(step(&mut snapshot, &table, &ids, true));
        assert_eq!(working(&snapshot), started);
        table.remove(&51868);
        step(&mut unbound, &table, &[], false);
        assert_eq!(
            working(&unbound),
            started,
            "cold ambiguity resolves against unchanged evidence once a backend is verified"
        );
        frames.push(step(&mut snapshot, &table, &ids, true));
        assert_eq!(working(&snapshot), started);

        let legacy = AppServerInstance {
            pid: 51868,
            started_at: b / 1000,
            desktop: Some(desktop),
        };
        let mut poisoned = snapshot.clone();
        poisoned.backend = Some((legacy, legacy.start_second_ms()));
        poisoned.backend_observation = None;
        refresh_activities_at(
            &mut poisoned,
            &ids,
            &ids,
            true,
            home,
            Some(legacy.start_second_ms()),
        )
        .unwrap();
        assert!(working(&poisoned).is_empty());
        startup::save(&poisoned, home).unwrap();
        let mut warm = scan_catalog_at(home).unwrap();
        startup::seed_using(
            &mut warm,
            home,
            home,
            |previous| lookup(&table, previous.map(|(server, _)| server)),
            None,
        );
        assert_eq!(warm.refresh_reads.checkpoint, Some(Ok(())));
        assert_eq!(warm.backend, snapshot.backend);
        assert_eq!(warm.activity_pending.len(), 3);
        let pending = warm.activity_pending.clone();
        step(&mut warm, &table, &pending, false);
        assert_eq!(
            working(&warm),
            started,
            "warm startup confirms the SQL and rollout-only turns again"
        );
        assert!(startup::save(&warm,home).unwrap(),"a freshly written poisoned checkpoint can be replaced as soon as repaired rows are verified");
        step(&mut poisoned, &table, &[], false);
        assert_eq!(
            working(&poisoned),
            started,
            "a running Pane repairs without another write to any turn"
        );
        assert!(startup::save(&poisoned, &home.join("repaired")).unwrap());
        let mut restarted = scan_catalog_at(home).unwrap();
        startup::seed_using(
            &mut restarted,
            home,
            &home.join("repaired"),
            |previous| lookup(&table, previous.map(|(server, _)| server)),
            None,
        );
        assert_eq!(restarted.backend, snapshot.backend);
        assert_eq!(working(&restarted), started);

        history.execute_batch("UPDATE thread_turns SET status='completed',completed_at=1796529800 WHERE turn_id='turn-a'").unwrap();
        frames.push(step(&mut snapshot, &table, &ids, true));
        let remaining = working(&snapshot);
        assert_eq!(
            remaining,
            HashMap::from([
                ("47d33".into(), 1796529565000),
                ("18640".into(), 1796529748000)
            ])
        );
        history.execute_batch("UPDATE thread_turns SET status='inProgress',completed_at=NULL WHERE turn_id='turn-a'").unwrap();
        step(&mut snapshot, &table, &ids, true);
        assert_eq!(
            working(&snapshot),
            remaining,
            "a late open projection cannot revive a completed turn"
        );
        let verified = snapshot.backend.unwrap().0;
        let reuse = AppServerInstance {
            started_at: a + 1,
            ..verified
        };
        assert!(
            !verified.same_process(reuse),
            "same-second PID reuse has a different creation time"
        );
        let in_use = select_app_server(
            &table,
            desktop,
            Some(verified),
            |_| Ok(true),
            |_| Ok(Some((a + 1, None))),
        )
        .unwrap()
        .0;
        assert_eq!(in_use, reuse);
        table.remove(&9540);
        table.insert(51868, (12804, "codex.exe".into()));
        step(&mut snapshot, &table, &[], false);
        assert_eq!(
            snapshot.backend.unwrap().0.pid,
            51868,
            "a real exited backend permits a new trusted server"
        );
        assert!(
            working(&snapshot).is_empty(),
            "a verified replacement retires older work"
        );

        table.remove(&51868);
        table.insert(9540, (12804, "codex.exe".into()));
        history.execute_batch("UPDATE thread_turns SET status='completed',completed_at=1796529800 WHERE turn_id='turn-a';
            INSERT INTO thread_turns VALUES('18640','turn-c',1,'completed',1796529748,1796529800,52000,NULL);").unwrap();
        let check_log = home.join("check.jsonl");
        const CHECK: &str = "01a2498d-d974-7ae0-8737-300f978945be";
        catalog
            .execute(
                "UPDATE threads SET rollout_path=?1 WHERE id='47d33'",
                [check_log.to_str().unwrap()],
            )
            .unwrap();
        let mut waiting = scan_catalog_at(home).unwrap();
        let pending_catalog = waiting.chats.clone();
        waiting.backend = Some((legacy, legacy.start_second_ms()));
        let opening = format!(
            "{{\"type\":\"session_meta\",\"payload\":{{\"id\":\"47d33\"}}}}\n{{\"timestamp\":\"2026-12-06T04:12:42.794Z\",\"type\":\"event_msg\",\"payload\":{{\"type\":\"task_started\",\"turn_id\":\"{CHECK}\",\"started_at\":1796530362}}}}\n"
        );
        fs::write(&check_log, &opening).unwrap();
        history.execute("INSERT INTO thread_turns VALUES('47d33',?1,2,'inProgress',1796530362,NULL,NULL,'new')",[CHECK]).unwrap();
        backend_trace::Observation::capture(
            "refresh",
            waiting.backend,
            |_| Err(ProbeFailure::at("backend_older_than_bound")),
            || None,
        )
        .apply(&mut waiting);
        let opened =
            refresh_activities_at_clock(&mut waiting, &ids, &ids, true, home, None, || {
                1796530365000
            })
            .unwrap();
        assert!(working(&waiting).is_empty() && waiting.unverified_runs.contains("47d33"));
        assert!(opened.backend_recovery_pending);
        let mut was_already_done = waiting.clone();
        let last_progress=format!("{{\"timestamp\":\"2026-12-06T04:20:42.485Z\",\"type\":\"event_msg\",\"payload\":{{\"type\":\"item_completed\",\"turn_id\":\"{CHECK}\",\"item\":{{\"type\":\"Reasoning\",\"id\":\"replay-progress\"}}}}}}\n");
        // This progress already exists when the backend becomes available again.
        fs::write(&check_log, format!("{opening}{last_progress}")).unwrap();
        replay_clock.set(1796530846000);
        let recovered = step(&mut waiting, &table, &[], false);
        assert!(!recovered.backend_recovery_pending);
        assert_eq!(
            working(&waiting),
            HashMap::from([("47d33".into(), 1796530362000)])
        );
        let start = fs::read_to_string(&check_log).unwrap();
        fs::write(&check_log,format!("{start}{{\"timestamp\":\"2026-12-06T04:21:41.866Z\",\"type\":\"event_msg\",\"payload\":{{\"type\":\"task_complete\",\"turn_id\":\"{CHECK}\",\"started_at\":1796530362,\"completed_at\":1796530901,\"duration_ms\":539073}}}}\n")).unwrap();
        history.execute("UPDATE thread_turns SET status='completed',completed_at=1796530901,duration_ms=539073 WHERE turn_id=?1",[CHECK]).unwrap();
        replay_clock.set(1796530901000);
        let done = step(&mut waiting, &table, &ids, true);
        assert!(working(&waiting).is_empty());
        step(&mut was_already_done, &table, &[], false);
        assert!(working(&was_already_done).is_empty());
        assert_eq!(
            was_already_done
                .chats
                .iter()
                .find(|chat| chat.id == "47d33")
                .unwrap()
                .execution_status
                .as_deref(),
            Some("completed")
        );
        history.execute("UPDATE thread_turns SET status='inProgress',completed_at=NULL,duration_ms=NULL WHERE turn_id=?1",[CHECK]).unwrap();
        fs::write(&check_log, &start).unwrap();
        step(&mut was_already_done, &table, &ids, true);
        assert!(
            working(&was_already_done).is_empty(),
            "a stale reopen cannot undo a terminal turn already read during recovery"
        );
        if let Some(path) = env::var_os("PANE_BACKEND_REPLAY") {
            fs::write(path,serde_json::to_vec(&serde_json::json!({
                "projects":snapshot.projects,"catalog":initial_rows.iter().map(Arc::as_ref).collect::<Vec<_>>(),"frames":frames,
                "pending":{"catalog":pending_catalog.iter().map(Arc::as_ref).collect::<Vec<_>>(),"opened":opened,"recovered":recovered,"done":done}
            })).unwrap()).unwrap();
        }
    }

    #[test]
    fn delegated_turns_in_history_keep_their_own_lifecycle_and_no_fake_input() {
        use crate::desktop_logs::AppServerInstance;
        let dir = tempdir().unwrap();
        let home = dir.path();
        let catalog = Connection::open(home.join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,project_id TEXT,thread_source TEXT,source TEXT); INSERT INTO threads VALUES('front','Front',NULL,1,2,0,'','', 'agent_created_thread','vscode'),('back','Back',NULL,1,2,0,'','', 'agent_created_thread','vscode'),('stale','Stale',NULL,1,2,0,'','', 'agent_created_thread','vscode');").unwrap();
        let log = home.join("front.jsonl");
        catalog
            .execute(
                "UPDATE threads SET rollout_path=?1 WHERE id='front'",
                [log.to_str().unwrap()],
            )
            .unwrap();
        let opening=concat!(
            "{\"timestamp\":\"2026-11-30T12:33:31Z\",\"type\":\"session_meta\",\"payload\":{\"id\":\"front\"}}\n",
            "{\"timestamp\":\"2026-11-30T12:33:32Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\",\"turn_id\":\"new\",\"started_at\":1796042012}}\n"
        );
        fs::write(&log, opening).unwrap();
        fs::write(home.join(".codex-global-state.json"), "{}").unwrap();
        let db = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,duration_ms INTEGER,first_user_item_id TEXT); CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,created_at_ms INTEGER);
            INSERT INTO thread_turns VALUES('front','old',1,'interrupted',1796041978,1796042011,NULL,NULL),('front','new',29,'inProgress',1796042012,NULL,NULL,NULL),('back','run',1,'inProgress',1796041966,NULL,NULL,NULL),('stale','old',1,'inProgress',1796040000,NULL,NULL,NULL);").unwrap();
        let mut snapshot = scan_catalog_at(home).unwrap();
        use crate::desktop_logs::{AppServerProbe, DesktopInstance};
        let desktop = DesktopInstance {
            pid: 10,
            started_ms: 1796040900000,
        };
        let server = AppServerInstance {
            pid: 40,
            started_at: 1796041000,
            desktop: Some(desktop),
        };
        let probe = |instance| AppServerProbe {
            instance,
            exited_desktop: None,
        };
        let cutoff = observe_backend(&mut snapshot, Some(probe(server)));
        let boot = refresh_activities_at(&mut snapshot, &[], &[], true, home, cutoff).unwrap();
        let active = boot.chats.iter().filter(|c| c.working).collect::<Vec<_>>();
        assert_eq!(active.len(), 2);
        assert!(active
            .iter()
            .all(|chat| chat.last_user_message_at == 0 && chat.last_input_at == 0));
        assert!(active
            .iter()
            .any(|chat| chat.id == "front" && chat.turn_id.as_deref() == Some("new")));
        let ids = ["front".into(), "back".into(), "stale".into()];
        let confirmed: HashMap<_, _> = active
            .iter()
            .map(|chat| (chat.id.clone(), chat.execution_started_at))
            .collect();
        let older_server = AppServerInstance {
            pid: 41,
            started_at: server.started_at - 1,
            ..server
        };
        let other_desktop = DesktopInstance {
            pid: 30,
            started_ms: 1796041800000,
        };
        let other_server = AppServerInstance {
            pid: 61,
            started_at: 1796041900,
            desktop: Some(other_desktop),
        };
        for candidate in [
            None,
            None,
            Some(older_server),
            Some(other_server),
            Some(server),
        ] {
            let boundary = observe_backend(&mut snapshot, candidate.map(probe));
            assert_eq!(
                boundary,
                candidate.filter(|seen| *seen == server).and(cutoff)
            );
            assert_eq!(snapshot.backend.unwrap().0, server);
            let missed =
                refresh_activities_at(&mut snapshot, &ids, &ids, true, home, boundary).unwrap();
            let working: HashMap<_, _> = missed
                .chats
                .iter()
                .filter(|chat| chat.working)
                .map(|chat| (chat.id.clone(), chat.execution_started_at))
                .collect();
            assert_eq!(working, confirmed, "a missing backend probe must keep only the confirmed runs and their original clocks");
        }
        db.execute_batch("UPDATE thread_turns SET completed_at=1796042300 WHERE thread_id='front' AND turn_id='old'; UPDATE thread_turns SET status='completed', completed_at=1796042382 WHERE thread_id='back';").unwrap();
        let done = refresh_activities_at(&mut snapshot, &[], &[], true, home, None).unwrap();
        assert_eq!(
            done.chats.len(),
            1,
            "the old front turn changed after the newer one but is still not the latest"
        );
        assert_eq!(done.chats[0].execution_status.as_deref(), Some("completed"));
        assert!(!done.chats[0].working);
        assert!(snapshot
            .chats
            .iter()
            .any(|c| c.id == "front" && c.execution_started_at == confirmed["front"] && c.working));
        db.execute_batch("UPDATE thread_turns SET status='inProgress', completed_at=NULL WHERE thread_id='back';").unwrap();
        let stale = refresh_activities_at(&mut snapshot, &[], &[], true, home, cutoff).unwrap();
        assert_eq!(
            stale.chats[0].execution_status.as_deref(),
            Some("completed"),
            "a stale open projection cannot revive a terminal turn"
        );
        db.execute_batch("UPDATE thread_turns SET status='completed', completed_at=1796042382 WHERE thread_id='back';").unwrap();
        let aborted_record="{\"timestamp\":\"2026-11-30T12:41:20Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"turn_aborted\",\"turn_id\":\"new\"}}\n";
        fs::write(&log, format!("{opening}{aborted_record}")).unwrap();
        let aborted =
            refresh_activities_at(&mut snapshot, &["front".into()], &[], true, home, None).unwrap();
        let front = aborted
            .chats
            .iter()
            .find(|chat| chat.id == "front")
            .unwrap();
        assert_eq!(front.turn_id.as_deref(), Some("new"));
        assert_eq!(front.execution_status.as_deref(), Some("interrupted"));
        assert!(!front.working);

        db.execute_batch("INSERT INTO thread_turns VALUES('front','restart-old',30,'inProgress',1796042500,NULL,NULL,NULL);").unwrap();
        assert!(
            refresh_activities_at(&mut snapshot, &[], &[], true, home, cutoff)
                .unwrap()
                .chats[0]
                .working
        );
        // A hardware clock with second resolution can report two different processes in the same second.
        let restarted = observe_backend(
            &mut snapshot,
            Some(probe(AppServerInstance {
                pid: 42,
                started_at: 1796042500,
                ..server
            })),
        );
        let retired =
            refresh_activities_at(&mut snapshot, &[], &[], false, home, restarted).unwrap();
        assert_eq!(
            retired.chats.len(),
            1,
            "a known replacement revalidates previously active rows even without targeted IDs"
        );
        assert!(!retired.chats[0].working);
        db.execute_batch("INSERT INTO thread_turns VALUES('front','restart-new',31,'inProgress',1796042501,NULL,NULL,NULL); UPDATE thread_turns SET status='failed', completed_at=1796042510 WHERE turn_id='restart-old';").unwrap();
        let new = refresh_activities_at(&mut snapshot, &[], &[], true, home, restarted).unwrap();
        assert!(new.chats[0].working && new.chats[0].turn_id.as_deref() == Some("restart-new"));
        db.execute_batch("UPDATE thread_turns SET status='failed', completed_at=1796042520 WHERE turn_id='restart-new';").unwrap();
        let failed = refresh_activities_at(&mut snapshot, &[], &[], true, home, None).unwrap();
        assert!(
            !failed.chats[0].working
                && failed.chats[0].execution_status.as_deref() == Some("failed")
        );

        db.execute_batch("INSERT INTO thread_turns VALUES('stale','opened-during-gap',2,'inProgress',1796042530,NULL,NULL,NULL);").unwrap();
        let missed = refresh_activities_at(&mut snapshot, &[], &[], true, home, None).unwrap();
        assert!(
            !missed
                .chats
                .iter()
                .find(|chat| chat.id == "stale")
                .unwrap()
                .working
        );
        assert!(snapshot.unverified_runs.contains("stale"));
        let verified =
            refresh_activities_at(&mut snapshot, &["front".into()], &[], true, home, restarted)
                .unwrap();
        let late = verified
            .chats
            .iter()
            .find(|chat| chat.id == "stale")
            .unwrap();
        assert!(late.working);
        assert_eq!(late.execution_started_at, Some(1796042530000));
        assert!(snapshot.unverified_runs.is_empty());

        db.execute_batch("INSERT INTO thread_turns VALUES('back','ended-during-gap',2,'inProgress',1796042540,NULL,NULL,NULL);").unwrap();
        refresh_activities_at(&mut snapshot, &[], &[], true, home, None).unwrap();
        assert!(snapshot.unverified_runs.contains("back"));
        db.execute("UPDATE thread_turns SET status='completed', completed_at=1796042541 WHERE turn_id='ended-during-gap'", []).unwrap();
        refresh_activities_at(&mut snapshot, &[], &[], true, home, None).unwrap();
        assert!(!snapshot.unverified_runs.contains("back"));

        let switched = observe_backend(
            &mut snapshot,
            Some(AppServerProbe {
                instance: other_server,
                exited_desktop: Some(desktop),
            }),
        );
        assert_eq!(snapshot.backend.unwrap().0, other_server);
        let retired =
            refresh_activities_at(&mut snapshot, &[], &[], false, home, switched).unwrap();
        assert!(
            !retired
                .chats
                .iter()
                .find(|chat| chat.id == "stale")
                .unwrap()
                .working
        );
        let mut cold = scan_catalog_at(home).unwrap();
        let unknown = refresh_activities_at(&mut cold, &ids, &ids, true, home, None).unwrap();
        assert!(unknown.chats.iter().all(|chat| !chat.working));
    }

    #[test]
    #[ignore = "reads the active local catalog and copies the two delegated lifecycle traces to temp files"]
    fn live_delegated_turns_and_startup_cost() {
        use std::io::{BufRead, Write};
        let home = codex_home().unwrap();
        let db = Connection::open_with_flags(
            home.join("state_5.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let boundary = diagnostics::timestamp("2026-11-30T12:36:00Z").unwrap();
        let cutoff = Some(1796041000);
        for (id, expected, earlier) in [
            (
                "01a22c71-aeb8-7151-a158-8de95dcd442c",
                "01a22c72-3669-77c2-817c-a6712d282302",
                true,
            ),
            (
                "01a22c71-813c-7cb1-8928-79852676a17b",
                "01a22c71-83a1-74b2-99e5-92fcace3aa96",
                false,
            ),
        ] {
            let path: String = db
                .query_row(
                    "SELECT rollout_path FROM threads WHERE id=?1",
                    [id],
                    |row| row.get(0),
                )
                .unwrap();
            let dir = tempdir().unwrap();
            let cold_path = dir.path().join("cold.jsonl");
            let incremental_path = dir.path().join("incremental.jsonl");
            let mut cold = fs::File::create(&cold_path).unwrap();
            let mut incremental = fs::File::create(&incremental_path).unwrap();
            let mut after_seed = Vec::new();
            let mut terminal = None;
            for line in std::io::BufReader::new(
                crate::rollout_log::open(Path::new(&path))
                    .unwrap()
                    .reader_at(0)
                    .unwrap(),
            )
            .lines()
            {
                let line = line.unwrap();
                if ![
                    "session_meta",
                    "task_started",
                    "task_complete",
                    "turn_aborted",
                    "user_message",
                ]
                .iter()
                .any(|kind| line.contains(kind))
                {
                    continue;
                }
                let Ok(event) = serde_json::from_str::<serde_json::Value>(&line) else {
                    continue;
                };
                let kind = event["payload"]["type"].as_str().unwrap_or_default();
                if event["type"] != "session_meta"
                    && (event["type"] != "event_msg"
                        || !matches!(
                            kind,
                            "task_started" | "task_complete" | "turn_aborted" | "user_message"
                        ))
                {
                    continue;
                }
                if event["timestamp"]
                    .as_str()
                    .and_then(diagnostics::timestamp)
                    .is_some_and(|at| at > boundary)
                {
                    if matches!(kind, "task_complete" | "turn_aborted")
                        && event["payload"]["turn_id"] == expected
                    {
                        terminal = Some(line);
                        break;
                    }
                    continue;
                }
                writeln!(cold, "{line}").unwrap();
                if event["payload"]["turn_id"] == expected {
                    after_seed.push(line);
                } else {
                    writeln!(incremental, "{line}").unwrap();
                }
            }
            let boot = read_rollout_snapshot(&cold_path, cutoff, id)
                .unwrap()
                .unwrap();
            assert!(boot.working && boot.last_user_message_at == 0);
            assert_eq!(boot.turn_id.as_deref(), Some(expected));
            assert_eq!(
                read_rollout_snapshot(&incremental_path, cutoff, id)
                    .unwrap()
                    .is_some(),
                earlier
            );
            for line in after_seed {
                writeln!(incremental, "{line}").unwrap();
            }
            let active = read_rollout_snapshot(&incremental_path, cutoff, id)
                .unwrap()
                .unwrap();
            assert!(active.working && active.last_user_message_at == 0);
            assert_eq!(active.turn_id.as_deref(), Some(expected));
            let captured = terminal.is_some();
            let terminal = terminal.unwrap_or_else(||serde_json::json!({"type":"event_msg","timestamp":"2026-11-30T12:40:00Z","payload":{"type":"turn_aborted","turn_id":expected,"completed_at":1796042400}}).to_string());
            writeln!(incremental, "{terminal}").unwrap();
            let done = read_rollout_snapshot(&incremental_path, cutoff, id)
                .unwrap()
                .unwrap();
            assert_eq!(done.turn_id.as_deref(), Some(expected));
            assert!(!done.working);
            println!(
                "{id}: startup + append {expected}, ending {:?}, captured={captured}",
                done.execution_status
            );
        }
        let now =
            time::OffsetDateTime::now_utc().to_offset(time::UtcOffset::from_hms(8, 0, 0).unwrap());
        let cutoff = (now
            .date()
            .midnight()
            .assume_offset(now.offset())
            .unix_timestamp()
            - 2 * 86400)
            * 1000;
        let start = std::time::Instant::now();
        let mut snapshot = scan_catalog(None).unwrap();
        let catalog = start.elapsed();
        let start = std::time::Instant::now();
        refresh_activities(&mut snapshot, &[], &[], true).unwrap();
        let activity = start.elapsed();
        let start = std::time::Instant::now();
        let dynamic = snapshot
            .chats
            .iter()
            .filter(|chat| !chat.archived && chat.last_activity_at >= cutoff)
            .collect::<Vec<_>>();
        let marked = dynamic
            .iter()
            .filter(|chat| {
                matches!(
                    read_chat_service_tier(chat).as_deref(),
                    Some("priority" | "fast" | "ultrafast")
                )
            })
            .count();
        println!("native read-only: catalog {} chats {:?}; startup activity {:?}; dynamic 3D tier {} chats {:?}, {marked} marks",snapshot.chats.len(),catalog,activity,dynamic.len(),start.elapsed());
    }

    #[test]
    fn metadata_regression() {
        let dir = tempdir().unwrap();
        let database = dir.path().join("state_5.sqlite");
        let db = Connection::open(&database).unwrap();
        db.execute_batch("CREATE TABLE threads(id TEXT, title TEXT, name TEXT, created_at INTEGER, updated_at INTEGER, archived INTEGER, rollout_path TEXT, cwd TEXT, project_id TEXT, thread_source TEXT, source TEXT DEFAULT 'vscode');
            INSERT INTO threads VALUES('assigned','Original','Old',1,2,0,'','C:\\Elsewhere',NULL,'user','vscode');
            INSERT INTO threads VALUES('loose','Loose',NULL,1,2,0,'','C:\\Pane',NULL,'user','vscode');
            INSERT INTO threads VALUES('path','Path',NULL,1,2,0,'','\\\\?\\C:\\Pane\\',NULL,'user','vscode');").unwrap();
        fs::write(dir.path().join(".codex-global-state.json"), r#"{"local-projects":{"p":{"name":"Pane","rootPaths":["C:\\Pane"]}},"thread-project-assignments":{"assigned":{"projectId":"old"}},"projectless-thread-ids":[]}"#).unwrap();
        let settings = Connection::open(dir.path().join(".codex-global-state.sqlite")).unwrap();
        settings.execute_batch("CREATE TABLE settings(scope TEXT,key TEXT,value TEXT,PRIMARY KEY(scope,key)) WITHOUT ROWID;").unwrap();
        for (key, value) in [
            (
                "thread-project-assignments",
                r#"{"assigned":{"projectKind":"local","projectId":"p"},"loose":{"projectId":"p"}}"#,
            ),
            ("projectless-thread-ids", r#"["loose"]"#),
        ] {
            settings
                .execute("INSERT INTO settings VALUES('global',?1,?2)", [key, value])
                .unwrap();
        }
        let index = dir.path().join("session_index.jsonl");
        let write_index = |name: &str, at: &str| {
            fs::write(
                &index,
                serde_json::json!({"id":"assigned","thread_name":name,"updated_at":at}).to_string()
                    + "\n",
            )
            .unwrap();
        };
        write_index("Old", "1970-01-01T00:00:02Z");
        let mut snapshot = scan_path_mode(&database, dir.path(), None, true).unwrap();
        let chat =
            |s: &SourceSnapshot, id: &str| s.chats.iter().find(|c| c.id == id).unwrap().clone();
        assert_eq!(chat(&snapshot, "assigned").project_id, "p");
        assert_eq!(
            chat(&snapshot, "loose").project_id,
            "synthetic:uncategorized"
        );
        assert_eq!(
            chat(&snapshot, "path").project_id,
            "synthetic:uncategorized"
        );
        // Rename only: the message timestamp never changes in either arrival order.
        for index_first in [true, false] {
            let name = if index_first {
                "Index first"
            } else {
                "State first"
            };
            let started = std::time::Instant::now();
            if index_first {
                write_index(name, "2026-11-26T00:00:01Z");
            } else {
                db.execute("UPDATE threads SET name=?1 WHERE id='assigned'", [name])
                    .unwrap();
            }
            snapshot = scan_path_mode(&database, dir.path(), Some(&snapshot), true).unwrap();
            assert_eq!(chat(&snapshot, "assigned").title, name);
            eprintln!(
                "metadata rename index_first={index_first}: scan {:?}",
                started.elapsed()
            );
            snapshot = scan_path_mode(&database, dir.path(), Some(&snapshot), true).unwrap();
            assert_eq!(
                chat(&snapshot, "assigned").title,
                name,
                "unrelated refresh must not revert the rename"
            );
            if index_first {
                db.execute("UPDATE threads SET name=?1 WHERE id='assigned'", [name])
                    .unwrap();
            } else {
                write_index(name, "2026-11-26T00:00:02Z");
            }
            snapshot = scan_path_mode(&database, dir.path(), Some(&snapshot), true).unwrap();
            assert_eq!(chat(&snapshot, "assigned").title, name);
            assert_eq!(chat(&snapshot, "assigned").updated_at, 2000);
        }
        // An old duplicate and a partially appended line cannot replace the latest index title.
        use std::io::Write;
        let mut file = fs::OpenOptions::new().append(true).open(&index).unwrap();
        writeln!(file,"{{\"id\":\"assigned\",\"thread_name\":\"Old\",\"updated_at\":\"1970-01-01T00:00:01Z\"}}\n{{\"id\":").unwrap();
        let snapshot = scan_path_mode(&database, dir.path(), Some(&snapshot), true).unwrap();
        assert_eq!(chat(&snapshot, "assigned").title, "State first");
        // Empty current settings are authoritative, rather than resurrecting old JSON entries.
        settings
            .execute(
                "UPDATE settings SET value='{}' WHERE key='thread-project-assignments'",
                [],
            )
            .unwrap();
        assert!(
            read_global_state(&dir.path().join(".codex-global-state.json"))
                .unwrap()
                .1
                .is_empty()
        );
        settings
            .execute(
                "INSERT INTO settings VALUES('global','local-projects',?1)",
                [r#"{"p":{"name":"Pane","rootPaths":["C:\\Pane"]}}"#],
            )
            .unwrap();
        fs::rename(
            dir.path().join(".codex-global-state.json"),
            dir.path().join("legacy-state.json"),
        )
        .unwrap();
        let current = read_global_state(&dir.path().join(".codex-global-state.json")).unwrap();
        assert_eq!(
            current.0[0].id, "p",
            "the current SQLite state works without legacy JSON"
        );
        assert!(current.2.contains("loose"));
    }

    #[test]
    #[ignore = "read-only comparison against a real thread selected by the update check"]
    fn live_post_update_catalog_sample() {
        let id = std::env::var("CODEX_PANE_CHECK_SAMPLE_THREAD").unwrap();
        let home = codex_home().unwrap();
        let db = Connection::open_with_flags(
            home.join("state_5.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let (rollout_path, archived): (String, bool) = db
            .query_row(
                "SELECT rollout_path, archived FROM threads WHERE id = ?1",
                [&id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        let mut snapshot = scan_catalog(None).unwrap();
        let chat = snapshot
            .chats
            .iter()
            .find(|chat| chat.id == id)
            .expect("real sample missing from Pane catalog");
        assert_eq!(chat.rollout_path, PathBuf::from(rollout_path));
        assert_eq!(chat.archived, archived);
        assert!(!chat.title.trim().is_empty());
        refresh_activities(&mut snapshot, &[id], &[], true)
            .expect("could not refresh real history and activity");
    }

    #[test]
    #[ignore = "reads local Codex catalog without changing real conversations"]
    fn live_metadata_audit() {
        let started = std::time::Instant::now();
        let snapshot = scan_catalog(None).unwrap();
        for (id, expected) in [
            ("01a21617-c492-7091-98e8-d113a5870324", "CodexChatPane"),
            ("01a216c1-ab80-72c2-afc7-859ad2f3c279", "StockToolNew"),
        ] {
            let chat = snapshot.chats.iter().find(|c| c.id == id).unwrap();
            let project = snapshot
                .projects
                .iter()
                .find(|p| p.id == chat.project_id)
                .unwrap();
            assert_eq!(project.name, expected);
            eprintln!("metadata live {id} -> {}", project.name);
        }
        eprintln!(
            "metadata live catalog: {} chats, {:?}",
            snapshot.chats.len(),
            started.elapsed()
        );
    }

    #[test]
    fn explains_project_path_errors() {
        let directory = tempdir().unwrap();
        assert!(project_path_error(directory.path().to_str()).is_none());
        let file = directory.path().join("not-a-folder");
        fs::write(&file, "content").unwrap();
        assert!(project_path_error(file.to_str())
            .unwrap()
            .contains("不是文件夹"));
        let missing = directory.path().join("missing");
        assert!(project_path_error(missing.to_str())
            .unwrap()
            .contains("无法访问项目路径"));
        assert_eq!(
            project_path_error(None).as_deref(),
            Some("未配置项目文件夹")
        );
    }

    #[test]
    fn incoming_receipt_refreshes_only_activity_date_without_starting_a_turn() {
        let dir = tempdir().unwrap();
        let home = dir.path();
        let db = Connection::open(home.join("state_5.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE threads(id TEXT PRIMARY KEY,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,source TEXT,thread_source TEXT,cwd TEXT,project_id TEXT);
        INSERT INTO threads VALUES('receiver','receiver',NULL,1,999999,0,'','vscode','user','',NULL);
        INSERT INTO threads VALUES('sender','sender',NULL,1,999999,0,'','vscode','user','',NULL);").unwrap();
        db.execute_batch("INSERT INTO threads VALUES('unknown','unknown',NULL,1,999999,0,'','vscode','user','',NULL);").unwrap();
        let history = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        history.execute_batch("CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,duration_ms INTEGER,first_user_item_id TEXT);
        CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_id TEXT,item_type TEXT,rollout_ordinal INTEGER,updated_at_ordinal INTEGER,created_at_ms INTEGER,completed_at_ms INTEGER,item_json TEXT);
        CREATE TABLE thread_history_projection_state(thread_id TEXT,next_rollout_ordinal INTEGER);
        INSERT INTO thread_history_projection_state VALUES('sender',2);").unwrap();
        let receipt = serde_json::json!({"server":"codex_app","tool":"send_message_to_thread","status":"completed","arguments":{"threadId":"receiver"},"result":{"content":[{"text":"{\"threadId\":\"receiver\"}"}]}});
        history.execute("INSERT INTO thread_items VALUES('sender','turn','call','mcpToolCall',1,1,200,400,?1)",[receipt.to_string()]).unwrap();
        let cold = scan_path(&home.join("state_5.sqlite"), home).unwrap();
        assert_eq!(
            cold.chats
                .iter()
                .find(|c| c.id == "receiver")
                .unwrap()
                .last_input_at,
            400,
            "cold history scan recognizes receipt-only input without a turn"
        );
        let mut snapshot = scan_catalog_at(home).unwrap();
        assert!(snapshot
            .chats
            .iter()
            .all(|c| c.last_activity_at == 0 && c.last_input_at == 0));
        snapshot.history_loaded = true;
        let update = refresh_activities_at(&mut snapshot, &[], &[], true, home, None).unwrap();
        let receiver = update.chats.iter().find(|c| c.id == "receiver").unwrap();
        assert_eq!(receiver.last_activity_at, 400);
        assert_eq!(receiver.last_input_at, 400);
        assert_eq!(receiver.last_user_message_at, 0);
        assert!(!receiver.working);
        assert!(receiver.turn_id.is_none());
        assert!(
            refresh_activities_at(&mut snapshot, &[], &[], true, home, None)
                .unwrap()
                .chats
                .is_empty(),
            "repeated synchronization cannot advance the date"
        );
        Arc::make_mut(
            snapshot
                .chats
                .iter_mut()
                .find(|c| c.id == "receiver")
                .unwrap(),
        )
        .last_activity_at = 900;
        history.execute_batch("UPDATE thread_items SET completed_at_ms=501,updated_at_ordinal=2 WHERE item_id='call';UPDATE thread_history_projection_state SET next_rollout_ordinal=3 WHERE thread_id='sender';").unwrap();
        let incoming = refresh_activities_at(&mut snapshot, &[], &[], true, home, None).unwrap();
        let receiver = incoming.chats.iter().find(|c| c.id == "receiver").unwrap();
        assert_eq!(receiver.last_input_at, 501);
        assert_eq!(
            receiver.last_activity_at, 900,
            "receipt can reorder input without changing a newer activity date"
        );
        assert_eq!(receiver.last_user_message_at, 0);
        assert!(receiver.turn_id.is_none());
        let unknown =
            refresh_activities_at(&mut snapshot, &["unknown".into()], &[], false, home, None)
                .unwrap();
        assert_eq!(
            unknown.chats[0].last_activity_at, 0,
            "requested refresh cannot promote a catalog update timestamp to activity"
        );
    }

    #[test]
    fn uses_global_assignments_and_message_update_time() {
        let directory = tempdir().unwrap();
        let database = directory.path().join("state_5.sqlite");
        let connection = Connection::open(&database).unwrap();
        connection.execute_batch(
            "CREATE TABLE threads(\n               id TEXT PRIMARY KEY, title TEXT NOT NULL, name TEXT, created_at INTEGER NOT NULL,\n               updated_at INTEGER NOT NULL, recency_at INTEGER NOT NULL, archived INTEGER NOT NULL, rollout_path TEXT NOT NULL,\n               source TEXT NOT NULL, thread_source TEXT, cwd TEXT NOT NULL, project_id TEXT\n             );\n             INSERT INTO threads VALUES('t1', 'fallback', 'Visible', 1, 2, 99, 0, '', 'vscode', 'user', 'C:\\Pane', NULL);\n             INSERT INTO threads VALUES('t2', 'Loose', NULL, 1, 1, 100, 0, '', 'vscode', 'user', 'C:\\Pane\\child', NULL);\n             INSERT INTO threads VALUES('t3', 'Exact path', NULL, 1, 4, 102, 0, '', 'vscode', 'user', 'C:\\Empty', NULL);\n             INSERT INTO threads VALUES('guardian', 'internal', NULL, 1, 3, 101, 0, '', '{\"subagent\":{\"other\":\"guardian\"}}', 'subagent', 'C:\\Pane', NULL);\n             INSERT INTO threads VALUES('worker', 'child agent', NULL, 1, 5, 103, 0, '', 'vscode', 'subagent', 'C:\\Pane', NULL);",
        ).unwrap();
        drop(connection);
        fs::write(
            directory.path().join(".codex-global-state.json"),
            r#"{
              "local-projects": {
                "p1": { "name": "Pane", "rootPaths": ["C:\\Pane"] },
                "p2": { "name": "Empty", "rootPaths": ["C:\\Empty"] }
              },
              "project-order": ["p1", "p2"],
              "thread-project-assignments": {
                "t1": { "projectId": "p1" },
                "t2": { "projectId": "p1" }
              },
              "projectless-thread-ids": ["t2"],
              "pinned-thread-ids": ["t1"],
              "electron-thread-read-state-v1": {
                "unreadByIdentity": {
                  "identity-a": { "local:account-a": ["t1"], "remote:account-a": ["t2"] }
                }
              }
            }"#,
        )
        .unwrap();

        crate::rollout_log::read_stats(true);
        let cold = scan_path_mode(&database, directory.path(), None, true).unwrap();
        assert_eq!(
            crate::rollout_log::read_stats(false).opens,
            0,
            "cold catalog must not open any rollout"
        );
        assert!(!cold.history_loaded);
        assert!(
            cold.chats.iter().all(|c| c.last_user_message_at == 0),
            "catalog update timestamps are not user-send evidence"
        );
        assert!(cold.chats.iter().all(|c| !c.activity_synced));
        assert_eq!(
            cold.chats.iter().find(|c| c.id == "t1").unwrap().title,
            "Visible"
        );
        let snapshot = scan_path(&database, directory.path()).unwrap();
        assert_eq!(snapshot.projects.len(), 3);
        assert_eq!(snapshot.projects[0].count, 1);
        assert_eq!(
            snapshot.projects[1].count, 0,
            "matching cwd does not imply project membership"
        );
        assert_eq!(snapshot.projects[2].name, "无项目对话");
        assert_eq!(snapshot.chats.len(), 3, "subagent threads are hidden");
        assert_eq!(
            snapshot
                .chats
                .iter()
                .filter(|chat| chat.project_id == "p1")
                .count(),
            1
        );
        assert_eq!(
            snapshot
                .chats
                .iter()
                .find(|chat| chat.id == "t2")
                .unwrap()
                .project_id,
            "synthetic:uncategorized",
            "explicit projectless state overrides assignments and cwd"
        );
        assert_eq!(
            snapshot
                .chats
                .iter()
                .filter(|chat| chat.project_id == "synthetic:uncategorized")
                .count(),
            2
        );
        let assigned = snapshot.chats.iter().find(|chat| chat.id == "t1").unwrap();
        assert_eq!(assigned.title, "Visible");
        assert_eq!(assigned.updated_at, 2000);
        assert!(assigned.codex_pinned);
        assert_eq!(assigned.codex_unread, Some(true));
        assert_eq!(
            snapshot
                .chats
                .iter()
                .find(|chat| chat.id == "t2")
                .unwrap()
                .codex_unread,
            Some(false)
        );
        assert!(
            !snapshot
                .chats
                .iter()
                .find(|chat| chat.id == "t2")
                .unwrap()
                .codex_pinned
        );
        let state_path = directory.path().join(".codex-global-state.json");
        let mut state: serde_json::Value =
            serde_json::from_slice(&fs::read(&state_path).unwrap()).unwrap();
        state["electron-thread-read-state-v1"]["unreadByIdentity"]["identity-a"]
            ["local:account-a"] = serde_json::json!([]);
        fs::write(&state_path, state.to_string()).unwrap();
        assert!(scan_path(&database, directory.path())
            .unwrap()
            .chats
            .iter()
            .all(|chat| chat.codex_unread == Some(false)));
        state
            .as_object_mut()
            .unwrap()
            .remove("electron-thread-read-state-v1");
        fs::write(&state_path, state.to_string()).unwrap();
        assert!(scan_path(&database, directory.path())
            .unwrap()
            .chats
            .iter()
            .all(|chat| chat.codex_unread.is_none()));

        let mut previous = snapshot;
        Arc::make_mut(
            previous
                .chats
                .iter_mut()
                .find(|chat| chat.id == "t1")
                .unwrap(),
        )
        .working = true;
        let connection = Connection::open(&database).unwrap();
        connection
            .execute(
                "UPDATE threads SET name='Renamed', archived=1 WHERE id='t1'",
                [],
            )
            .unwrap();
        connection.execute("INSERT INTO threads VALUES('t4', 'New', NULL, 1, 6, 6, 0, '', 'vscode', 'user', 'C:\\Pane', NULL)", []).unwrap();
        state["pinned-thread-ids"] = serde_json::json!([]);
        fs::write(&state_path, state.to_string()).unwrap();
        let updated =
            scan_path_with_previous(&database, directory.path(), Some(&previous)).unwrap();
        let renamed = updated.chats.iter().find(|chat| chat.id == "t1").unwrap();
        assert_eq!(renamed.title, "Renamed");
        assert!(renamed.archived && renamed.working);
        assert!(!renamed.codex_pinned);
        assert!(updated.chats.iter().any(|chat| chat.id == "t4"));

        let moved = directory.path().join("archived.jsonl");
        fs::write(&moved, "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\",\"turn_id\":\"moved-turn\",\"started_at\":10,\"completed_at\":20}}\n").unwrap();
        connection
            .execute(
                "UPDATE threads SET rollout_path=?1 WHERE id='t1'",
                [moved.to_str().unwrap()],
            )
            .unwrap();
        let moved_snapshot =
            scan_path_with_previous(&database, directory.path(), Some(&updated)).unwrap();
        let moved_chat = moved_snapshot
            .chats
            .iter()
            .find(|chat| chat.id == "t1")
            .unwrap();
        assert_eq!(moved_chat.turn_id.as_deref(), Some("moved-turn"));
        assert_eq!(moved_chat.execution_status.as_deref(), Some("completed"));
        assert!(!moved_chat.working);
    }

    #[test]
    fn history_summary_refreshes_only_changed_status_and_retries_failed_reads() {
        let directory = tempdir().unwrap();
        let home = directory.path();
        fs::write(
            home.join(".codex-global-state.json"),
            r#"{"local-projects":{}}"#,
        )
        .unwrap();
        let database = home.join("state_5.sqlite");
        let catalog = Connection::open(&database).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT, title TEXT, name TEXT, created_at INTEGER, updated_at INTEGER, archived INTEGER, rollout_path TEXT, source TEXT, thread_source TEXT, cwd TEXT, project_id TEXT);").unwrap();
        for id in ["late", "idle"] {
            let path = home.join(format!("{id}.jsonl"));
            fs::write(&path, format!("{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"task_complete\",\"turn_id\":\"{id}-turn\",\"started_at\":10,\"completed_at\":20}}}}\n")).unwrap();
            catalog
                .execute(
                    "INSERT INTO threads VALUES(?1,?1,NULL,1,2,0,?2,'vscode','user','',NULL)",
                    rusqlite::params![id, path.to_str().unwrap()],
                )
                .unwrap();
        }
        let history = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        history.execute_batch("CREATE TABLE thread_turns(thread_id TEXT, turn_id TEXT, rollout_ordinal INTEGER, status TEXT, started_at INTEGER, completed_at INTEGER, duration_ms INTEGER, first_user_item_id TEXT, error_json TEXT); CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,created_at_ms INTEGER); INSERT INTO thread_turns VALUES('late','late-turn',1,'inProgress',10,NULL,NULL,'u1',NULL); INSERT INTO thread_turns VALUES('idle','idle-turn',1,'completed',10,20,10000,'u2',NULL);").unwrap();
        let mut snapshot = scan_path(&database, home).unwrap();
        assert_eq!(
            snapshot
                .chats
                .iter()
                .find(|chat| chat.id == "late")
                .unwrap()
                .execution_status
                .as_deref(),
            Some("completed")
        );
        history
            .execute_batch(
                "INSERT INTO thread_items VALUES('late','late-turn','commandExecution',30000);",
            )
            .unwrap();
        assert!(
            refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100))
                .unwrap()
                .chats
                .is_empty(),
            "tool output does not change the status summary"
        );
        let previous_summaries = snapshot.history_summaries.clone();
        history.execute_batch("UPDATE thread_turns SET status='failed',completed_at=20,duration_ms=10000,error_json='{\"message\":\"late failure\"}' WHERE thread_id='late'; ALTER TABLE thread_items RENAME TO unavailable_items;").unwrap();
        assert!(refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100)).is_err());
        assert_eq!(
            snapshot.history_summaries, previous_summaries,
            "a failed per-thread read must not consume a changed summary"
        );
        history
            .execute_batch("ALTER TABLE unavailable_items RENAME TO thread_items;")
            .unwrap();
        let preview_catalog = scan_path_with_previous(&database, home, Some(&snapshot)).unwrap();
        assert_eq!(
            preview_catalog.history_summaries, previous_summaries,
            "preview initialization must not reset the shared history baseline"
        );
        let preview_ids = vec!["late".to_string()];
        let preview_update = refresh_activities_at(
            &mut snapshot,
            &preview_ids,
            &preview_ids,
            false,
            home,
            Some(100),
        )
        .unwrap();
        assert_eq!(
            preview_update.chats[0].execution_status.as_deref(),
            Some("failed")
        );
        assert_eq!(
            snapshot.history_summaries, previous_summaries,
            "preview target queries leave the main window's pending summary change intact"
        );
        let update = refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100)).unwrap();
        assert_eq!(update.chats.len(), 1);
        assert_eq!(update.chats[0].id, "late");
        assert_eq!(
            update.chats[0].execution_status.as_deref(),
            Some("failed"),
            "late failure survives an older JSONL completion and an earlier turn start"
        );
        assert_eq!(
            update.chats[0].diagnostic.as_ref().unwrap().message,
            "late failure"
        );
        history
            .execute_batch("ALTER TABLE thread_items RENAME TO unavailable_items;")
            .unwrap();
        let ids = vec!["late".to_string()];
        let tick = refresh_activities_at(&mut snapshot, &ids, &[], false, home, Some(100)).unwrap();
        assert_eq!(
            tick.chats[0].execution_status.as_deref(),
            Some("failed"),
            "status ticks use cached history without querying the database"
        );
        let chat = Arc::make_mut(
            snapshot
                .chats
                .iter_mut()
                .find(|chat| chat.id == "late")
                .unwrap(),
        );
        chat.working = true;
        chat.execution_started_at = Some(100000);
        chat.rollout_path = home.join("missing.jsonl");
        let stopped = refresh_activities_at(&mut snapshot, &ids, &[], false, home, None).unwrap();
        assert!(!stopped.chats[0].working);
        assert!(
            stopped.chats[0].execution_started_at.is_none(),
            "process exit invalidates cached activity even when its rollout is missing"
        );
        history.execute_batch("ALTER TABLE unavailable_items RENAME TO thread_items; INSERT INTO thread_turns VALUES('fragment','fragment-turn',10,'completed',50,80,30000,'u3',NULL);").unwrap();
        let path = home.join("rollout-late_fragment.jsonl");
        fs::write(&path, "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\",\"turn_id\":\"fragment-turn\",\"started_at\":30,\"completed_at\":40,\"duration_ms\":10000}}\n").unwrap();
        crate::rollout_log::compress_fixture(&path);
        Arc::make_mut(
            snapshot
                .chats
                .iter_mut()
                .find(|chat| chat.id == "late")
                .unwrap(),
        )
        .rollout_path = path.clone();
        let changed =
            refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100)).unwrap();
        assert_eq!(changed.chats.len(), 1);
        assert_eq!(changed.chats[0].id, "late");
        assert_eq!(changed.chats[0].turn_id.as_deref(), Some("fragment-turn"));
        assert_eq!(changed.chats[0].execution_ms, Some(30000));
        catalog
            .execute(
                "UPDATE threads SET rollout_path=?1 WHERE id='late'",
                [path.to_str().unwrap()],
            )
            .unwrap();
        let fresh = scan_path(&database, home).unwrap();
        assert_eq!(
            fresh
                .chats
                .iter()
                .find(|chat| chat.id == "late")
                .unwrap()
                .execution_ms,
            Some(30000)
        );
        Arc::make_mut(
            snapshot
                .chats
                .iter_mut()
                .find(|chat| chat.id == "late")
                .unwrap(),
        )
        .rollout_path = home.join("rollout-late_unprojected.jsonl");
        history.execute_batch("UPDATE thread_turns SET status='completed',error_json=NULL,completed_at=95,duration_ms=85000 WHERE thread_id='late';").unwrap();
        let changed =
            refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100)).unwrap();
        assert_eq!(
            changed.chats.len(),
            1,
            "logical history changes survive a fragment without its own projection"
        );
        assert_eq!(
            changed.chats[0].execution_status.as_deref(),
            Some("completed")
        );
        assert_eq!(changed.chats[0].execution_ms, Some(85000));
    }

    #[test]
    fn rejects_partial_schema() {
        let directory = tempdir().unwrap();
        let database = directory.path().join("state_5.sqlite");
        Connection::open(&database)
            .unwrap()
            .execute("CREATE TABLE threads(id TEXT PRIMARY KEY)", [])
            .unwrap();
        let error = scan_path(&database, directory.path()).unwrap_err();
        assert!(error.contains("Unsupported Codex schema"));
    }

    #[test]
    fn reads_current_thread_read_state() {
        let state: GlobalState = serde_json::from_value(serde_json::json!({
            "local-projects": {},
            "electron-thread-read-state-v1": {
                "unreadByIdentity": {
                    "identity-a": {
                        "local:account-a": ["current"],
                        "remote:account-a": ["remote"]
                    },
                    "identity-b": {"local:account-b": ["other"]}
                }
            }
        }))
        .unwrap();
        let unread = state.thread_read_state.local_unread().unwrap();
        assert!(unread.contains("current"));
        assert!(unread.contains("other"));
        assert!(!unread.contains("remote"));
    }

    #[test]
    fn reads_message_time_and_latest_turn_activity() {
        let directory = tempdir().unwrap();
        let database = directory.path().join("thread_history_1.sqlite");
        let connection = Connection::open(&database).unwrap();
        connection
            .execute_batch(
                "CREATE TABLE thread_turns(
               thread_id TEXT, turn_id TEXT, rollout_ordinal INTEGER, status TEXT,
               started_at INTEGER, completed_at INTEGER, duration_ms INTEGER, first_user_item_id TEXT
             );
             CREATE TABLE thread_items(thread_id TEXT, item_type TEXT, created_at_ms INTEGER);
             INSERT INTO thread_turns VALUES('active', '1', 1, 'completed', 110, 119, 10000, 'u1');
             INSERT INTO thread_turns VALUES('active', '2', 2, 'inProgress', 120, NULL, NULL, 'u2');
             INSERT INTO thread_turns VALUES('idle', '1', 1, 'completed', 130, 133, 3456, 'u3');
             INSERT INTO thread_turns VALUES('stale', '1', 1, 'inProgress', 90, NULL, NULL, 'u4');
             INSERT INTO thread_turns VALUES('stopped', '1', 1, 'interrupted', 140, 142, 2000, 'u5');
             INSERT INTO thread_turns VALUES('legacy', 'older', 1, 'inProgress', 150, NULL, NULL, 'old');
             INSERT INTO thread_turns VALUES('legacy', 'latest', 2, 'completed', NULL, 1784005403, 18974, 'u6');
             INSERT INTO thread_turns VALUES('legacy-stopped', '1', 1, 'interrupted', NULL, NULL, NULL, 'u7');
             INSERT INTO thread_turns VALUES('legacy-running', '1', 1, 'inProgress', NULL, NULL, NULL, 'u8');
             INSERT INTO thread_items VALUES('active', 'userMessage', 121000);
             INSERT INTO thread_items VALUES('idle', 'userMessage', 131000);
             INSERT INTO thread_items VALUES('stale', 'userMessage', 91000);
             INSERT INTO thread_items VALUES('stopped', 'userMessage', 141000);
             INSERT INTO thread_items VALUES('active', 'agentMessage', 999000);
             INSERT INTO thread_items VALUES('legacy', 'agentMessage', 1999000);",
            )
            .unwrap();
        drop(connection);

        let activity = read_thread_activity(&database, Some(100)).unwrap();
        assert!(activity["active"].working);
        assert_eq!(activity["active"].last_user_message_at, 121000);
        assert_eq!(
            activity["legacy"].last_user_message_at, 0,
            "completion, assistant output and start time are not user messages"
        );
        assert_eq!(activity["idle"].execution_ms, Some(3456));
        assert!(!activity["stale"].working);
        assert_eq!(activity["stale"].execution_status, None);
        assert_eq!(activity["stopped"].execution_ms, None);
        assert_eq!(activity["legacy"].turn_id.as_deref(), Some("latest"));
        assert_eq!(
            activity["legacy"].execution_status.as_deref(),
            Some("completed")
        );
        assert_eq!(activity["legacy"].activity_at, 1784005403000);
        assert_eq!(
            activity["legacy-stopped"].execution_status.as_deref(),
            Some("interrupted")
        );
        for id in ["legacy", "legacy-stopped", "legacy-running"] {
            assert!(!activity[id].working);
            assert_eq!(activity[id].execution_started_at, None);
            assert_eq!(activity[id].execution_ms, None);
        }
        assert_eq!(activity["legacy-running"].execution_status, None);
        let summaries = read_history_summaries(&database).unwrap();
        assert_eq!(summaries["legacy"].0, "latest");
        assert_eq!(summaries["legacy"].2, None);
        assert_eq!(summaries["legacy-stopped"].1, "interrupted");
        let connection = Connection::open(&database).unwrap();
        for id in [
            "active",
            "idle",
            "stale",
            "stopped",
            "legacy",
            "legacy-stopped",
            "legacy-running",
        ] {
            let targeted =
                read_thread_activity_for(&connection, id, Path::new(""), Some(100), false)
                    .unwrap()
                    .unwrap();
            assert_eq!(targeted.working, activity[id].working);
            assert_eq!(targeted.execution_status, activity[id].execution_status);
            assert_eq!(targeted.execution_ms, activity[id].execution_ms);
            assert_eq!(
                targeted.last_user_message_at,
                activity[id].last_user_message_at
            );
        }
        connection.execute_batch("UPDATE thread_turns SET status='interrupted' WHERE thread_id='legacy' AND turn_id='latest';").unwrap();
        assert_eq!(
            read_history_summaries(&database).unwrap()["legacy"].1,
            "interrupted"
        );
        let changed =
            read_thread_activity_for(&connection, "legacy", Path::new(""), Some(100), false)
                .unwrap()
                .unwrap();
        assert_eq!(changed.execution_status.as_deref(), Some("interrupted"));
        assert_eq!(changed.execution_ms, None);
        connection.execute_batch("INSERT INTO thread_turns VALUES('fragment', 'newest', 10, 'completed', 200, 240, 40000, 'u5');").unwrap();
        let newest = read_thread_activity_for(
            &connection,
            "idle",
            Path::new("rollout-idle_fragment.jsonl.zst"),
            Some(100),
            false,
        )
        .unwrap()
        .unwrap();
        assert_eq!(newest.turn_id.as_deref(), Some("newest"));
        assert_eq!(newest.execution_ms, Some(40000));
        assert_eq!(
            newest.last_user_message_at, 131000,
            "a new fragment retains the owning thread's actual user-send time, not its start time"
        );
    }

    #[test]
    fn scans_old_chats_without_history_and_keeps_explicit_failure() {
        let directory = tempdir().unwrap();
        let home = directory.path();
        fs::write(
            home.join(".codex-global-state.json"),
            r#"{"local-projects":{}}"#,
        )
        .unwrap();
        let database = home.join("state_5.sqlite");
        let connection = Connection::open(&database).unwrap();
        connection.execute_batch("CREATE TABLE threads(id TEXT, title TEXT, name TEXT, created_at INTEGER, updated_at INTEGER, archived INTEGER, rollout_path TEXT, source TEXT, thread_source TEXT, cwd TEXT, project_id TEXT);").unwrap();
        for id in ["old", "failed"] {
            let path = home.join(format!("{id}.jsonl"));
            fs::write(&path, format!("{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"task_complete\",\"turn_id\":\"{id}-turn\",\"started_at\":10,\"completed_at\":20,\"duration_ms\":10000}}}}\n")).unwrap();
            connection
                .execute(
                    "INSERT INTO threads VALUES(?1, ?1, NULL, 1, 2, 1, ?2, 'vscode', 'user', '', NULL)",
                    rusqlite::params![id, path.to_str().unwrap()],
                )
                .unwrap();
        }
        let history = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        history.execute_batch("CREATE TABLE thread_turns(thread_id TEXT, turn_id TEXT, rollout_ordinal INTEGER, status TEXT, started_at INTEGER, completed_at INTEGER, duration_ms INTEGER, first_user_item_id TEXT); CREATE TABLE thread_items(thread_id TEXT,item_type TEXT,created_at_ms INTEGER); INSERT INTO thread_turns VALUES('failed','failed-turn',1,'failed',10,20,10000,'u1');").unwrap();
        let snapshot = scan_path(&database, home).unwrap();
        assert_eq!(
            snapshot
                .chats
                .iter()
                .find(|chat| chat.id == "old")
                .unwrap()
                .execution_status
                .as_deref(),
            Some("completed")
        );
        assert_eq!(
            snapshot
                .chats
                .iter()
                .find(|chat| chat.id == "failed")
                .unwrap()
                .execution_status
                .as_deref(),
            Some("failed")
        );
        history
            .execute_batch("ALTER TABLE thread_turns ADD COLUMN error_json TEXT;")
            .unwrap();
        history
            .execute(
                "UPDATE thread_turns SET error_json=?1",
                [r#"{"codexErrorInfo":"usageLimitExceeded","message":"real quota failure"}"#],
            )
            .unwrap();
        let detailed = scan_path(&database, home).unwrap();
        let issue = detailed
            .chats
            .iter()
            .find(|chat| chat.id == "failed")
            .unwrap()
            .diagnostic
            .as_ref()
            .unwrap();
        assert_eq!(issue.kind, "quota");
        assert_eq!(issue.message, "real quota failure");
        connection.execute("INSERT INTO threads VALUES('legacy','legacy',NULL,1,2,0,?1,'vscode','user','',NULL)", [home.join("missing.jsonl").to_str().unwrap()]).unwrap();
        fs::write(home.join("missing.jsonl"), "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\",\"turn_id\":\"legacy-turn\",\"completed_at\":1784005403,\"duration_ms\":18974}}\n").unwrap();
        history.execute_batch("INSERT INTO thread_turns VALUES('legacy','legacy-turn',1,'completed',NULL,1784005403,18974,'u2',NULL);").unwrap();
        for mut snapshot in [
            scan_path(&database, home).unwrap(),
            scan_catalog_at(home).unwrap(),
        ] {
            if !snapshot.history_loaded {
                refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100)).unwrap();
            }
            let chat = snapshot
                .chats
                .iter()
                .find(|chat| chat.id == "legacy")
                .unwrap();
            assert_eq!(chat.execution_status.as_deref(), Some("completed"));
            assert_eq!(chat.execution_ms, None);
            assert_eq!(chat.execution_started_at, None);
        }
        let mut snapshot = scan_path(&database, home).unwrap();
        history
            .execute_batch("UPDATE thread_turns SET status='interrupted' WHERE thread_id='legacy';")
            .unwrap();
        let update = refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100)).unwrap();
        let chat = update
            .chats
            .iter()
            .find(|chat| chat.id == "legacy")
            .unwrap();
        assert_eq!(chat.execution_status.as_deref(), Some("interrupted"));
        assert_eq!(chat.execution_ms, None);
    }

    #[test]
    #[ignore = "reads local legacy history without changing Codex data"]
    fn live_legacy_history_states() {
        let home = codex_home().unwrap();
        let database = home.join("thread_history_1.sqlite");
        let activity = read_thread_activity(&database, desktop_app_server_started_at()).unwrap();
        let connection =
            Connection::open_with_flags(&database, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        let mut snapshot = scan().unwrap();
        for (id, expected) in [
            ("019f59b5-caae-7fd0-9198-5820b2392d57", "completed"),
            ("019f5efa-2977-7621-8317-b8755ede0483", "completed"),
            ("019f5f7d-fc8a-79a2-a909-d02f20ddd14c", "interrupted"),
            ("019f617e-0d41-7c33-be3e-9463d7352966", "interrupted"),
            ("019f617e-406a-7900-aee2-09c5126ce2a6", "interrupted"),
            ("019f6189-8692-73e2-96c3-d7cad58d975f", "interrupted"),
        ] {
            let targeted = read_thread_activity_for(
                &connection,
                id,
                Path::new(""),
                desktop_app_server_started_at(),
                true,
            )
            .unwrap()
            .unwrap();
            for value in [&activity[id], &targeted] {
                assert_eq!(value.execution_status.as_deref(), Some(expected));
                assert!(!value.working);
                assert_eq!(value.execution_started_at, None);
                assert_eq!(value.execution_ms, None);
            }
            if snapshot.chats.iter().any(|chat| chat.id == id) {
                let chat = snapshot.chats.iter().find(|chat| chat.id == id).unwrap();
                assert_eq!(chat.execution_status.as_deref(), Some(expected));
                assert_eq!(chat.execution_ms, None);
                let ids = vec![id.to_string()];
                let update = refresh_activities_at(
                    &mut snapshot,
                    &ids,
                    &ids,
                    false,
                    &home,
                    desktop_app_server_started_at(),
                )
                .unwrap();
                assert_eq!(update.chats[0].execution_status.as_deref(), Some(expected));
                assert_eq!(update.chats[0].execution_ms, None);
            }
            println!("{id}: {expected}, elapsed unknown (bootstrap and targeted)");
        }
    }

    #[test]
    #[ignore = "audits all local Codex metadata"]
    fn live_snapshot_audit() {
        for _ in 0..2 {
            let started = std::time::Instant::now();
            let snapshot = scan().unwrap();
            let mut counts = std::collections::BTreeMap::new();
            let mut diagnostics = std::collections::BTreeMap::new();
            for chat in &snapshot.chats {
                if let Some(issue) = &chat.diagnostic {
                    *diagnostics.entry(issue.kind.as_str()).or_insert(0usize) += 1;
                }
                *counts
                    .entry(chat.execution_status.as_deref().unwrap_or("unknown"))
                    .or_insert(0usize) += 1;
                assert_eq!(
                    chat.working,
                    chat.execution_status.as_deref() == Some("inProgress")
                );
            }
            println!(
                "scan_ms={} chats={} states={counts:?} diagnostics={diagnostics:?} waiting={:?}",
                started.elapsed().as_millis(),
                snapshot.chats.len(),
                snapshot
                    .chats
                    .iter()
                    .filter(|chat| chat.waiting_for_input)
                    .map(|chat| &chat.id)
                    .collect::<Vec<_>>()
            );
        }
    }

    #[test]
    fn no_response_requires_observation_and_clears_after_progress() {
        let mut activity = ThreadActivity {
            working: true,
            observed: true,
            last_user_message_at: 1000,
            ..Default::default()
        };
        activity.update_diagnostic(None, 120999);
        assert!(activity.diagnostic.is_none());
        activity.update_diagnostic(None, 121000);
        assert_eq!(activity.diagnostic.as_ref().unwrap().kind, "noResponse");
        assert_eq!(activity.diagnostic.as_ref().unwrap().severity, "error");
        activity.last_response_at = 122000;
        activity.update_diagnostic(None, 123000);
        assert!(activity.diagnostic.is_none());
        activity.last_user_message_at = 130000;
        activity.waiting_for_tool = true;
        activity.update_diagnostic(None, 300000);
        assert!(activity.diagnostic.is_none());
        activity.waiting_for_tool = false;
        activity.observed = false;
        activity.update_diagnostic(None, 300000);
        assert!(activity.diagnostic.is_none());
        activity.observed = true;
        activity.update_diagnostic(None, 250000);
        assert_eq!(activity.diagnostic.as_ref().unwrap().kind, "noResponse");
        activity.working = false;
        activity.update_diagnostic(None, 300000);
        assert!(activity.diagnostic.is_none());
        activity.working = true;
        let retry = Diagnostic {
            kind: "retry".into(),
            severity: "warning".into(),
            at: 140000,
            ..Diagnostic::no_response(1000)
        };
        activity.update_diagnostic(Some(&retry), 300000);
        assert_eq!(activity.diagnostic.as_ref().unwrap().kind, "noResponse");
        activity.last_response_at = 150000;
        activity.update_diagnostic(Some(&retry), 260000);
        assert!(activity.diagnostic.is_none());
    }

    #[test]
    fn completed_duration_uses_recorded_time_or_valid_boundaries() {
        assert_eq!(
            execution_duration(Some(12345), Some(1000), Some(20000)),
            Some(12345)
        );
        assert_eq!(
            execution_duration(None, Some(1000), Some(13000)),
            Some(12000)
        );
        assert_eq!(execution_duration(None, None, Some(13000)), None);
        assert_eq!(execution_duration(None, Some(13000), Some(1000)), None);
        let directory = tempdir().unwrap();
        let file = directory.path().join("completed.jsonl");
        fs::write(&file, "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\",\"turn_id\":\"done\",\"started_at\":120,\"completed_at\":132}}\n").unwrap();
        assert_eq!(
            read_rollout_snapshot(&file, Some(100), "test")
                .unwrap()
                .unwrap()
                .execution_ms,
            Some(12000)
        );
        let file = directory.path().join("unknown.jsonl");
        fs::write(&file, "{\"type\":\"event_msg\",\"timestamp\":\"1970-01-01T00:02:12Z\",\"payload\":{\"type\":\"task_complete\",\"turn_id\":\"unknown\"}}\n").unwrap();
        assert_eq!(
            read_rollout_snapshot(&file, Some(100), "test")
                .unwrap()
                .unwrap()
                .execution_ms,
            None
        );
    }

    #[test]
    fn rollout_overrides_stale_history_status() {
        let directory = tempdir().unwrap();
        let rollout = directory.path().join("rollout.jsonl");
        fs::write(
            &rollout,
            concat!(
                "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\",\"started_at\":120}}\n",
                "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\",\"started_at\":120,\"completed_at\":125,\"duration_ms\":5000}}\n",
                "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\",\"started_at\":140}}\n"
            ),
        )
        .unwrap();

        let activity = read_rollout_snapshot(&rollout, Some(100), "test")
            .unwrap()
            .unwrap();
        assert!(activity.working);
        assert_eq!(
            activity.last_user_message_at, 0,
            "turn lifecycle records do not establish user-send time"
        );
        assert_eq!(activity.execution_started_at, Some(140000));
        assert_eq!(activity.activity_at, 140000);
    }

    #[test]
    fn completed_compressed_questions_close_while_a_new_running_turn_stays_waiting() {
        let directory = tempdir().unwrap();
        let home = directory.path();
        fs::write(
            home.join(".codex-global-state.json"),
            r#"{"local-projects":{}}"#,
        )
        .unwrap();
        let database = home.join("state_5.sqlite");
        let catalog = Connection::open(&database).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,source TEXT,thread_source TEXT,cwd TEXT,project_id TEXT);").unwrap();
        let path = home.join("rollout-parent_fragment.jsonl");
        fs::write(&path, "{\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\",\"turn_id\":\"latest\",\"started_at\":10,\"completed_at\":20}}\n").unwrap();
        crate::rollout_log::compress_fixture(&path);
        catalog
            .execute(
                "INSERT INTO threads VALUES('parent','test',NULL,1,2,0,?1,'vscode','user','',NULL)",
                [path.to_str().unwrap()],
            )
            .unwrap();
        let history = Connection::open(home.join("thread_history_1.sqlite")).unwrap();
        history.execute_batch("CREATE TABLE thread_turns(thread_id TEXT,turn_id TEXT,rollout_ordinal INTEGER,status TEXT,started_at INTEGER,completed_at INTEGER,duration_ms INTEGER,first_user_item_id TEXT); CREATE TABLE thread_items(thread_id TEXT,turn_id TEXT,item_type TEXT,created_at_ms INTEGER,rollout_ordinal INTEGER,item_json TEXT); INSERT INTO thread_turns VALUES('fragment','latest',10,'completed',10,20,10000,'user');").unwrap();
        let question = serde_json::json!({"type":"agentMessage","id":"call-q","delivery":"async","questions":[{"title":"question"}]}).to_string();
        history
            .execute(
                "INSERT INTO thread_items VALUES('fragment','older','agentMessage',1000,1,?1)",
                [&question],
            )
            .unwrap();
        let mut snapshot = scan_path(&database, home).unwrap();
        assert!(!snapshot.chats[0].waiting_for_input);
        assert!(!snapshot.chats[0].working);
        assert_eq!(
            snapshot.chats[0].execution_status.as_deref(),
            Some("completed")
        );
        let cached = scan_path_with_previous(&database, home, Some(&snapshot)).unwrap();
        assert!(!cached.chats[0].waiting_for_input);
        let answer = serde_json::json!({"type":"userMessage","content":[{"type":"text","text":"<send_user_message_question_reply>\n[{\"questionItemId\":\"[\\\"request_user_input_async\\\",\\\"call-q\\\",0]\",\"answer\":\"yes\"}]\n</send_user_message_question_reply>"}]}).to_string();
        history
            .execute(
                "INSERT INTO thread_items VALUES('fragment','latest','userMessage',21000,11,?1)",
                [&answer],
            )
            .unwrap();
        let update = refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100)).unwrap();
        assert!(update.chats.iter().all(|chat| !chat.waiting_for_input));
        assert_eq!(
            snapshot.chats[0].execution_status.as_deref(),
            Some("completed")
        );
        assert!(!scan_path(&database, home).unwrap().chats[0].waiting_for_input);
        let next = serde_json::json!({"type":"agentMessage","id":"next-question","questions":[{"title":"Continue?"}]}).to_string();
        history
            .execute(
                "INSERT INTO thread_items VALUES('fragment','latest','agentMessage',22000,12,?1)",
                [&next],
            )
            .unwrap();
        let ids = vec!["parent".to_string()];
        assert!(
            !refresh_activities_at(&mut snapshot, &ids, &ids, false, home, Some(100))
                .unwrap()
                .chats[0]
                .waiting_for_input
        );
        history.execute_batch("INSERT INTO thread_turns VALUES('fragment','next',14,'inProgress',140,NULL,NULL,'new-input');").unwrap();
        history.execute("INSERT INTO thread_items VALUES('fragment','next','agentMessage',141000,15,?1)",[serde_json::json!({"type":"agentMessage","id":"still-open","questions":[{"title":"Answer later?"}]}).to_string()]).unwrap();
        let waiting =
            refresh_activities_at(&mut snapshot, &ids, &ids, true, home, Some(100)).unwrap();
        assert!(
            waiting.chats[0].working && waiting.chats[0].waiting_for_input,
            "an actual running turn keeps its question"
        );
        let ordinary = serde_json::json!({"type":"userMessage","content":[{"type":"text","text":"先这样吧，明天我再试登录"}]}).to_string();
        history
            .execute(
                "INSERT INTO thread_items VALUES('fragment','next','userMessage',142000,16,?1)",
                [&ordinary],
            )
            .unwrap();
        let cleared =
            refresh_activities_at(&mut snapshot, &[], &[], true, home, Some(100)).unwrap();
        assert!(!cleared.chats[0].waiting_for_input);
        assert_eq!(
            cleared.chats[0].execution_status.as_deref(),
            Some("inProgress")
        );
        assert!(
            !refresh_activities_at(&mut snapshot, &ids, &[], false, home, Some(100))
                .unwrap()
                .chats[0]
                .waiting_for_input
        );
        assert!(
            !scan_path_with_previous(&database, home, Some(&snapshot))
                .unwrap()
                .chats[0]
                .waiting_for_input
        );
        assert!(!scan_path(&database, home).unwrap().chats[0].waiting_for_input);
    }

    #[test]
    #[ignore = "reads local Codex data; requires CODEX_PANE_VERIFY_THREAD"]
    fn live_archived_chat_snapshot() {
        let id = env::var("CODEX_PANE_VERIFY_THREAD").unwrap();
        for _ in 0..2 {
            let snapshot = scan().unwrap();
            let chat = snapshot.chats.iter().find(|chat| chat.id == id).unwrap();
            assert!(chat.archived, "Source must report the archived thread");
            println!("archived={} project_id={}", chat.archived, chat.project_id);
        }
    }

    #[test]
    #[ignore = "reads local Codex data; requires CODEX_PANE_VERIFY_THREAD"]
    fn live_snapshot_tracks_rollout() {
        let id = env::var("CODEX_PANE_VERIFY_THREAD").unwrap();
        for _ in 0..2 {
            let started = std::time::Instant::now();
            let snapshot = scan().unwrap();
            let chat = snapshot.chats.iter().find(|chat| chat.id == id).unwrap();
            println!(
                "scan_ms={} working={} status={:?} last_user_message_at={} codex_pinned={} codex_unread={:?}",
                started.elapsed().as_millis(),
                chat.working,
                chat.execution_status,
                chat.last_user_message_at,
                chat.codex_pinned,
                chat.codex_unread
            );
            assert!(chat.working, "the verification thread is currently running");
            assert!(chat.execution_started_at.is_some());
        }
    }
}
#[test]
#[ignore = "benchmarks local metadata and deferred state without changing source files"]
fn live_catalog_audit() {
    let home = codex_home().unwrap();
    let database = home.join("state_5.sqlite");
    for pass in 1..=2 {
        crate::rollout_log::read_stats(true);
        let start = std::time::Instant::now();
        let mut snapshot = scan_path_mode(&database, &home, None, true).unwrap();
        let catalog_ms = start.elapsed().as_millis();
        let stats = crate::rollout_log::read_stats(false);
        assert_eq!(stats.opens, 0);
        assert_eq!(stats.bytes, 0);
        println!(
            "pass={pass} catalog_ms={catalog_ms} chats={} rollout={stats:?}",
            snapshot.chats.len()
        );
        let start = std::time::Instant::now();
        let update = refresh_activities_at(
            &mut snapshot,
            &[],
            &[],
            true,
            &home,
            desktop_app_server_started_at(),
        )
        .unwrap();
        println!(
            "pass={pass} deferred_ms={} states={} waiting={} rollout={:?}",
            start.elapsed().as_millis(),
            update.chats.len(),
            update.chats.iter().filter(|c| c.waiting_for_input).count(),
            crate::rollout_log::read_stats(false)
        );
    }
}
