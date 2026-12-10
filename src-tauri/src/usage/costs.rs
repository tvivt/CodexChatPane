use super::{context::database, pricing};
use crate::{metrics, rollout_log, source::SourceSnapshot};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::Path,
    sync::{Mutex, OnceLock},
};
#[cfg(test)]
mod catalog_tests;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    model: Option<String>,
    tier: Option<String>,
    input: u64,
    cached: u64,
    output: u64,
    reasoning: Option<u64>,
    writes: Option<u64>,
}

impl Entry {
    fn cost(&self, book: &pricing::Book, settled_at: Option<i64>, deps: &mut pricing::Dependencies) -> Option<f64> {
        book.estimate(
            self.model.as_deref(),
            self.tier.as_deref(),
            self.input,
            self.cached,
            self.output,
            self.writes,
            settled_at,
            deps,
        )
    }

    fn from_request(model: &Option<String>, tier: &Option<String>, request: &metrics::Request) -> Option<Self> {
        if matches!(request.excluded_reason.as_deref(), Some("用量冲突" | "用量字段无效")) {
            return None;
        }
        let (input, cached, output) = (request.input_tokens?, request.cached_input_tokens?, request.output_tokens?);
        if cached > input || request.reasoning_tokens.is_some_and(|n| n > output)
            || request.cache_write_tokens.is_some_and(|n| n > input - cached) {
            return None;
        }
        Some(Self {
            model: model.clone(), tier: tier.clone(), input, cached, output,
            reasoning: request.reasoning_tokens, writes: request.cache_write_tokens,
        })
    }
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Query {
    pub from: Option<i64>,
    pub to: Option<i64>,
    pub group: Option<String>,
    pub project_id: Option<String>,
    pub thread_id: Option<String>,
    pub timezone_minutes: Option<i32>,
    pub undated_only: Option<bool>,
    pub thread_ids: Option<Vec<String>>,
    pub model: Option<String>,
    pub fast_only: Option<bool>,
    pub agent: Option<String>,
    pub source_thread_id: Option<String>,
    pub search: Option<String>,
    pub offset: Option<usize>,
    pub limit: Option<usize>,
    pub ranges: Option<Vec<Range>>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Range {
    pub from: i64,
    pub to: Option<i64>,
}

impl Query {
    fn contains(&self, at: Option<i64>) -> bool {
        if self.undated_only.unwrap_or(false) && at.is_some() {
            return false;
        }
        match at {
            Some(at) => {
                self.from.is_none_or(|from| at >= from)
                    && self.to.is_none_or(|to| at < to)
                    && self.ranges.as_ref().is_none_or(|ranges| {
                        ranges
                            .iter()
                            .any(|r| at >= r.from && r.to.is_none_or(|to| at < to))
                    })
            }
            None => self.from.is_none() && self.to.is_none() && self.ranges.is_none(),
        }
    }
    pub fn validate(&self) -> Result<(), String> {
        if self.from.zip(self.to).is_some_and(|(a, b)| a >= b) {
            return Err("时间范围无效".into());
        }
        if self.ranges.as_ref().is_some_and(|ranges| {
            ranges.is_empty() || ranges.iter().any(|r| r.to.is_some_and(|to| r.from >= to))
        }) {
            return Err("周期范围无效".into());
        }
        if !(-840..=840).contains(&self.timezone_minutes.unwrap_or(480)) {
            return Err("时区偏移无效".into());
        }
        if ![
            "day", "chat", "project", "model", "agent", "request", "round",
        ]
        .contains(&self.group.as_deref().unwrap_or("day"))
        {
            return Err("分组无效".into());
        }
        if self.group.as_deref() == Some("round")
            && self
                .source_thread_id
                .as_ref()
                .is_none_or(|id| id.is_empty())
        {
            return Err("轮次统计需要指定对话".into());
        }
        if self
            .agent
            .as_deref()
            .is_some_and(|v| !["main", "subagent"].contains(&v))
        {
            return Err("对话类型无效".into());
        }
        if self.limit.is_some_and(|v| v == 0 || v > 200) {
            return Err("明细页大小无效".into());
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Totals {
    input: u64,
    cached: u64,
    output: u64,
    reasoning: u64,
    requests: usize,
    conversations: usize,
    subagent_requests: usize,
    cost_usd: f64,
    main_usd: f64,
    subagent_usd: f64,
    unpriced_requests: usize,
    #[serde(default)]
    subagent_unpriced_requests: usize,
    estimated_requests: usize,
    #[serde(default)]
    subagent_input: u64,
    #[serde(default)]
    subagent_output: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Consumption {
    totals: Totals,
    price_date: String,
    #[serde(default)]
    price_observed: bool,
}

#[derive(Serialize,Deserialize)]
pub(crate) struct Charges {
    turns: HashMap<String, Vec<(Entry, Option<i64>)>>,
}

impl Charges {
    pub(crate) fn own(data: &metrics::ChatMetrics) -> Self {
        Self { turns: data.turns.iter().map(|turn| (turn.turn_id.clone(), turn.requests.iter()
            .filter_map(|request| Some((Entry::from_request(&turn.model, &turn.service_tier, request)?, request.settled_at))).collect())).collect() }
    }

    pub(crate) fn apply(&self, data: &mut metrics::ChatMetrics, book: &pricing::Book) -> pricing::Dependencies {
        let mut deps = pricing::Dependencies::default();
        let mut total = Totals::default();
        let mut turns = HashMap::new();
        for (id, charges) in &self.turns {
            let mut own = Totals::default();
            for (entry, at) in charges {
                let cost = entry.cost(book, *at, &mut deps);
                add(&mut own, entry, false, cost);
                add(&mut total, entry, false, cost);
            }
            own.conversations = usize::from(own.requests > 0);
            turns.insert(id.as_str(), own);
        }
        for turn in &mut data.turns {
            turn.consumption = Some(turns.remove(turn.turn_id.as_str()).unwrap_or_default());
        }
        data.consumption = Some(consumption(total, book, &deps));
        deps
    }
}

fn consumption(mut total: Totals, book: &pricing::Book, deps: &pricing::Dependencies) -> Consumption {
    total.conversations = usize::from(total.requests > 0);
    Consumption { totals: total, price_date: deps.date(book), price_observed: deps.observed(book) }
}

// Use the already parsed own requests; timing gaps do not invalidate settled token usage.
pub fn attach_metrics(home: &Path, data: &mut metrics::ChatMetrics) {
    let book = pricing::book(home);
    let mut deps = pricing::Dependencies::default();
    let mut total = Totals::default();
    for turn in &mut data.turns {
        let mut own = Totals::default();
        let model = turn.model.clone();
        let tier = turn.service_tier.clone();
        for request in &mut turn.requests {
            request.cost_usd = None;
            let Some(entry) = Entry::from_request(&model, &tier, request) else { continue };
            let cost = entry.cost(&book, request.settled_at, &mut deps);
            request.cost_usd = cost;
            add(&mut own, &entry, false, cost);
            add(&mut total, &entry, false, cost);
        }
        own.conversations = usize::from(own.requests > 0);
        turn.consumption = Some(own);
    }
    data.consumption = Some(consumption(total, &book, &deps));
    deps.check_missing(home);
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatTitleTotals {
    #[serde(default)]
    pub source_updated_at: Option<i64>,
    #[serde(default)]
    pub complete: bool,
    pub thread_id: String,
    pub turn_count: usize,
    pub total_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cache_hit_rate: Option<f64>,
    pub api_usd: Option<f64>,
}

pub(crate) fn chat_title_totals(home: &Path, id: &str) -> Result<ChatTitleTotals, String> {
    let basis=crate::storage::results::chat_basis(home,id)?;
    let book=pricing::book(home);
    if let Some((totals,deps,stamp))=crate::storage::results::get::<(ChatTitleTotals,pricing::Dependencies,String)>(home,"title",id,&basis) {
        if totals.complete&&deps.stamp(&book)==stamp{return Ok(totals);}
    }
    super::jobs::run(format!("chat|{}|{id}",super::live_memory::context(home)?),60,||chat_title_totals_read(home,id,&basis))
}
fn chat_title_totals_read(home:&Path,id:&str,basis:&str)->Result<ChatTitleTotals,String>{
    let identity=super::context::identity(home).ok();
    metrics::details::read(home,id,0,None)?;
    let (path, _) = metrics::catalog(home, id)?;
    let log = Path::new(&path);
    let context=super::live_memory::context(home)?;
    let key=format!("title|{}|{context}|{id}",pricing::POLICY_VERSION);
    let book = pricing::book(home);
    let saved = super::live_memory::totals_get(&key).and_then(|bytes| {
        let (signature,data):(String,String)=serde_json::from_slice(&bytes).ok()?;
        if !unchanged(&signature, log) { return None; }
        let (totals, deps, stamp, version) = serde_json::from_str::<(ChatTitleTotals, pricing::Dependencies, String, u8)>(&data).ok()?;
        if version != 4 || totals.thread_id != id || deps.stamp(&book) != stamp { return None; }
        deps.check_missing(home);
        Some(totals)
    });
    if let Some(totals) = saved { return Ok(totals); }
    let before = rollout_log::open(log).ok().map(|file| file.stamp);
    let (mut data, inputs) = metrics::analysis::read(home, id)?;
    let deps = Charges::own(&data).apply(&mut data, &book);
    deps.check_missing(home);
    let totals = data.consumption.as_ref().map(|value| &value.totals).unwrap();
    let recorded = data.usage_complete && totals.requests > 0
        && totals.requests == data.turns.iter().map(|turn| turn.requests.len()).sum::<usize>();
    let pricing_known = recorded && totals.unpriced_requests == 0;
    let result = ChatTitleTotals {
        source_updated_at:basis.parse().ok(),
        complete:data.usage_complete,
        thread_id: data.thread_id,
        turn_count: inputs.input_count,
        total_tokens: recorded.then(|| totals.input.checked_add(totals.output)).flatten(),
        output_tokens: recorded.then_some(totals.output),
        cache_hit_rate: (recorded && totals.input > 0).then(|| totals.cached as f64 / totals.input as f64),
        api_usd: pricing_known.then_some(totals.cost_usd),
    };
    // Cache only a complete analysis against the exact log checkpoint used for it.
    if super::live_memory::context(home)?!=context {return Err("账号或日志来源已切换，请重新读取".into());}
    if recorded && before.is_some() {
        if basis==crate::storage::results::chat_basis(home,id)? {
            if let Some(identity)=identity.as_deref(){let _=crate::storage::results::put(home,"title",id,basis,&(&result,&deps,deps.stamp(&book)),identity);}
        }
        if let Some(signature) = signature(home, id, log).ok().filter(|_| {
            rollout_log::open(log).ok().map(|file| file.stamp) == before
        }) {
            if let (Ok(signature), Ok(body)) = (serde_json::to_string(&signature),
                serde_json::to_string(&(&result, &deps, deps.stamp(&book), 4u8))) {
                super::live_memory::totals_put(key,serde_json::to_vec(&(signature,body)).map_err(|e|e.to_string())?);
            }
        }
    }
    Ok(result)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    key: String,
    label: String,
    project: String,
    models: Vec<String>,
    totals: Totals,
    thread_id: Option<String>,
    project_id: String,
    at: Option<i64>,
    service_tier: Option<String>,
    is_subagent: bool,
    source_title: String,
    #[serde(default)]
    round_number: Option<usize>,
    #[serde(default)]
    completed_at: Option<i64>,
    #[serde(default)]
    status: Option<String>,
    model_totals: Vec<ModelTotals>,
    partial: bool,
    usage_recorded: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelTotals {
    model: String,
    totals: Totals,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trend {
    at: i64,
    totals: Totals,
    model_totals: Vec<ModelTotals>,
}

#[derive(Serialize, Deserialize)]
pub struct Choice {
    key: String,
    label: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    rows: Vec<Row>,
    totals: Totals,
    #[serde(default)]
    unpriced_models: Vec<Choice>,
    warnings: Vec<String>,
    undated_requests: usize,
    price_date: String,
    #[serde(default)]
    price_observed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    price_cache: Option<(pricing::Dependencies, String)>,
    price_url: String,
    trend: Vec<Trend>,
    projects: Vec<Choice>,
    models: Vec<String>,
    total_rows: usize,
    model_totals: Vec<ModelTotals>,
    #[serde(default)]
    indexed: bool,
}

#[derive(Clone)]
struct Thread {
    id: String,
    title: String,
    project_id: String,
    project: String,
    parent: Option<String>,
}

pub(crate) type Signature = Vec<(String, String)>;
pub(crate) fn signature(home: &Path, id: &str, path: &Path) -> Result<Signature, String> {
    if let Some(signature) = metrics::analysis::cached_signature(home, id, path) {
        return Ok(signature);
    }
    let paths = crate::preview::metrics_segments(home, id, path)?;
    paths
        .into_iter()
        .map(|(p, _)| {
            let log = rollout_log::open(&p).map_err(|e| e.to_string())?;
            Ok((
                p.to_string_lossy().into_owned(),
                format!("usage-v6:{:?}", log.stamp),
            ))
        })
        .collect()
}
pub(super) fn unchanged(saved: &str, root: &Path) -> bool {
    let Ok(stamps) = serde_json::from_str::<Signature>(saved) else {
        return false;
    };
    stamps.last().is_some_and(|(p, _)| {
        rollout_log::logical_path(Path::new(p)) == rollout_log::logical_path(root)
    }) && stamps.iter().all(|(p, stamp)| {
        rollout_log::open(Path::new(p))
            .is_ok_and(|log| format!("usage-v6:{:?}", log.stamp) == *stamp)
    })
}

pub(super) fn candidates(
    home: &Path,
    query: &Query,
) -> Result<Vec<(String, String, String, String)>, String> {
    if let Some(ranges) = &query.ranges {
        let mut result = BTreeMap::new();
        for range in ranges {
            for item in candidates(
                home,
                &Query {
                    from: Some(range.from),
                    to: range.to,
                    ranges: None,
                    ..query.clone()
                },
            )? {
                result.insert(item.0.clone(), item);
            }
        }
        return Ok(result.into_values().collect());
    }
    let catalog = Connection::open_with_flags(
        home.join("state_5.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .map_err(|e| e.to_string())?;
    let title = crate::source::thread_title_expression(&catalog)?;
    let source = if catalog
        .prepare("SELECT source FROM threads LIMIT 0")
        .is_ok()
    {
        "source"
    } else {
        "NULL"
    };
    let mut statement=catalog.prepare(&format!("SELECT id,{title},rollout_path,COALESCE(thread_source,''),{source} FROM threads WHERE COALESCE(thread_source,'') != 'guardian_review' AND (?1 IS NULL OR updated_at>=?1) AND (?2 IS NULL OR created_at<?2) ORDER BY updated_at DESC")).map_err(|e|e.to_string())?;
    let threads = statement
        .query_map(
            params![
                query
                    .from
                    .filter(|_| query.thread_ids.is_none())
                    .map(|n| n.div_euclid(1000)),
                query
                    .to
                    .filter(|_| query.thread_ids.is_none())
                    .map(|n| n.saturating_add(999).div_euclid(1000))
            ],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                ))
            },
        )
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    // Workers have no separate Pane row, so parent updates must include their descendants.
    let selected = query.thread_ids.as_ref().map(|ids| {
        let mut selected: HashSet<_> = ids.iter().cloned().collect();
        for (id, _, path, _, _) in &threads {
            if crate::rollout_log::fragment_id(Path::new(path))
                .is_some_and(|fragment| selected.contains(fragment))
            {
                selected.insert(id.clone());
            }
        }
        let parents: Vec<_> = threads
            .iter()
            .filter_map(|(id, _, _, _, source)| {
                let value: serde_json::Value = serde_json::from_str(source.as_deref()?).ok()?;
                let parent = value["parent_thread_id"]
                    .as_str()
                    .or_else(|| value["subagent"]["thread_spawn"]["parent_thread_id"].as_str())
                    .or_else(|| {
                        value["source"]["subagent"]["thread_spawn"]["parent_thread_id"].as_str()
                    })?;
                Some((id, parent.to_owned()))
            })
            .collect();
        loop {
            let before = selected.len();
            for (id, parent) in &parents {
                if selected.contains(parent) {
                    selected.insert((*id).clone());
                }
            }
            if before == selected.len() {
                break;
            }
        }
        selected
    });
    Ok(threads
        .into_iter()
        .filter(|(id, _, _, _, _)| selected.as_ref().is_none_or(|ids| ids.contains(id)))
        .map(|(id, title, path, kind, _)| (id, title, path, kind))
        .collect())
}

pub fn index(
    home: &Path,
    snapshot: Option<&SourceSnapshot>,
    query: &Query,
    progress: impl Fn(usize, usize),
) -> Result<(), String> {
    let identity = super::context::identity(home)?;
    let key = serde_json::to_string(&(
        "usage-v3",
        &identity,
        query.from,
        query.to,
        &query.ranges,
        &query.thread_ids,
    ))
    .map_err(|e| e.to_string())?;
    super::context::share(key, || {
        super::jobs::run(format!("cycle|{identity}|{}",serde_json::to_string(&(query.from,query.to,&query.ranges)).map_err(|e|e.to_string())?),180,||index_shared(home, snapshot, query, progress, &identity))
    })
}

fn valid_catalog<'a>(
    home: &Path,
    snapshot: Option<&'a SourceSnapshot>,
) -> Option<&'a SourceSnapshot> {
    let identity = crate::source::snapshot_identity_at(&home.join("state_5.sqlite"), home).ok()?;
    snapshot.filter(|s| {
        s.state == "Ready" && s.error.is_none() && s.source_identity.as_ref() == Some(&identity)
    })
}

pub fn sync_catalog(home: &Path, snapshot: Option<&SourceSnapshot>) -> Result<(), String> {
    let Some(snapshot) = valid_catalog(home, snapshot) else {
        return Ok(());
    };
    sync_catalog_rows(&database(home)?, snapshot)
}

fn sync_catalog_rows(db: &Connection, snapshot: &SourceSnapshot) -> Result<(), String> {
    let projects: HashMap<_, _> = snapshot
        .projects
        .iter()
        .map(|p| (p.id.as_str(), p.name.as_str()))
        .collect();
    let tx = db.unchecked_transaction().map_err(|e| e.to_string())?;
    for chat in &snapshot.chats {
        let Some(project) = projects.get(chat.project_id.as_str()) else {
            continue;
        };
        tx.execute("UPDATE scoped_usage_threads SET title=?2,project_id=?3,project=?4 WHERE id=?1 AND (title IS NOT ?2 OR project_id IS NOT ?3 OR project IS NOT ?4)", params![chat.id,chat.title,chat.project_id,project]).map_err(|e|e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}

fn index_shared(
    home: &Path,
    snapshot: Option<&SourceSnapshot>,
    query: &Query,
    progress: impl Fn(usize, usize),
    identity: &str,
) -> Result<(), String> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    let _guard = LOCK
        .get_or_init(Default::default)
        .lock()
        .map_err(|_| "消耗索引锁已损坏")?;
    if super::context::identity(home)? != identity {
        return Err("账号或日志来源已切换，停止旧索引".into());
    }
    let threads = candidates(home, query)?;
    let mut db = database(home)?;
    let snapshot = valid_catalog(home, snapshot);
    let projects: HashMap<_, _> = snapshot
        .into_iter()
        .flat_map(|s| s.projects.iter())
        .map(|p| (p.id.as_str(), p.name.as_str()))
        .collect();
    let chats: HashMap<_, _> = snapshot
        .into_iter()
        .flat_map(|s| s.chats.iter())
        .map(|c| (c.id.as_str(), c))
        .collect();
    if let Some(snapshot) = snapshot {
        sync_catalog_rows(&db, snapshot)?;
    }
    let mut complete = true;
    for (index, (id, title, path, kind)) in threads.iter().enumerate() {
        super::jobs::check()?;
        if super::context::identity(home)? != identity {
            return Err("账号或日志来源已切换，停止旧索引".into());
        }
        progress(index, threads.len());
        let saved: Option<(String, String, String)> = db
            .query_row(
                "SELECT signature,project_id,project FROM scoped_usage_threads WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let (project_id, project) = chats
            .get(id.as_str())
            .map(|c| {
                (
                    c.project_id.as_str(),
                    projects
                        .get(c.project_id.as_str())
                        .copied()
                        .unwrap_or("无项目对话"),
                )
            })
            .or_else(|| {
                saved
                    .as_ref()
                    .map(|(_, id, name)| (id.as_str(), name.as_str()))
            })
            .unwrap_or(("", "无项目对话"));
        let title = chats
            .get(id.as_str())
            .map(|c| c.title.as_str())
            .unwrap_or(title);
        if saved
            .as_ref()
            .is_some_and(|(s, _, _)| unchanged(s, Path::new(path)))
        {
            db.execute(
                "UPDATE scoped_usage_threads SET title=?1,project_id=?2,project=?3 WHERE id=?4",
                params![title, project_id, project, id],
            )
            .map_err(|e| e.to_string())?;
            continue;
        }
        let result = (|| {
            let stamp = signature(home, id, Path::new(path))?;
            let data = metrics::read_own(home, id)?;
            let stable = data.usage_complete && stamp == signature(home, id, Path::new(path))?;
            complete &= stable;
            if super::context::identity(home)? != identity {
                return Err("账号或日志来源已切换，停止旧索引".into());
            }
            let mut issues = data.warnings.clone();
            if !data.usage_complete {
                issues.push("日志存在未完整或损坏记录，保留已有缓存".into());
            } else if !stable {
                issues.push("读取期间日志有更新，下次刷新重试".into());
            }
            if data.turns.iter().all(|t| t.requests.is_empty()) {
                issues.push("缺少逐请求用量，未分摊累计快照".into());
            }
            super::context::with_current(home,identity,||{
            let tx = db.transaction().map_err(|e| e.to_string())?;
            tx.execute_batch("CREATE TEMP TABLE IF NOT EXISTS seen_requests(id TEXT PRIMARY KEY); DELETE FROM seen_requests;")
                .map_err(|e| e.to_string())?;
            for turn in &data.turns {
                for request in &turn.requests {
                    if matches!(
                        request.excluded_reason.as_deref(),
                        Some("用量冲突" | "用量字段无效")
                    ) {
                        tx.execute("DELETE FROM scoped_usage_requests WHERE thread_id=?1 AND response_id=?2",params![id,request.response_id]).map_err(|e|e.to_string())?;
                        continue;
                    }
                    let (Some(input), Some(cached), Some(output)) = (
                        request.input_tokens,
                        request.cached_input_tokens,
                        request.output_tokens,
                    ) else {
                        continue;
                    };
                    if cached > input || request.reasoning_tokens.is_some_and(|r| r > output) {
                        continue;
                    }
                    let entry = Entry {
                        model: turn.model.clone(),
                        tier: turn.service_tier.clone(),
                        input,
                        cached,
                        output,
                        reasoning: request.reasoning_tokens,
                        writes: request.cache_write_tokens,
                    };
                    save_request(&tx, id, request, &entry,Some(&turn.turn_id))?;
                    tx.execute(
                        "INSERT OR IGNORE INTO seen_requests VALUES(?1)",
                        [&request.response_id],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
            // A stable tail does not prove that this machine still has the complete old history.
            let parent = data
                .parent_thread_id
                .or_else(|| (kind == "subagent").then(String::new));
            tx.execute("INSERT OR REPLACE INTO scoped_usage_threads(id,signature,title,project_id,project,parent,error) VALUES(?1,?2,?3,?4,?5,?6,?7)",params![id,if stable {serde_json::to_string(&stamp).map_err(|e|e.to_string())?} else {String::new()},title,project_id,project,parent,(!issues.is_empty()).then(||issues.join("；"))]).map_err(|e|e.to_string())?;
            tx.commit().map_err(|e| e.to_string())
            })
        })();
        if super::context::identity(home)? != identity {
            return Err("账号或日志来源已切换，停止旧索引".into());
        }
        if let Err(error) = result {
            complete = false;
            super::context::with_current(home,identity,||db.execute("INSERT OR REPLACE INTO scoped_usage_threads(id,signature,title,project_id,project,error) VALUES(?1,'',?2,?3,?4,?5)",params![id,title,project_id,project,error]).map(|_|()).map_err(|e|e.to_string()))?;
        }
    }
    if complete && query.thread_ids.is_none() {
        for range in query.ranges.clone().unwrap_or_else(|| {
            vec![Range {
                from: query.from.unwrap_or(i64::MIN),
                to: query.to,
            }]
        }) {
            let from = if query.ranges.is_none() {
                query.from
            } else {
                Some(range.from)
            };
            super::context::with_current(home,identity,||db.execute(
                "INSERT OR REPLACE INTO scoped_usage_indexed_ranges VALUES(?1,?2,?3)",
                params![
                    serde_json::to_string(&(from, range.to)).map_err(|e| e.to_string())?,
                    from,
                    range.to.or_else(||Some(super::now()))
                ],
            )
            .map(|_|()).map_err(|e| e.to_string()))?;
        }
    }
    // Keep previously indexed usage outside this range for later lazy-loaded periods.
    progress(threads.len(), threads.len());
    Ok(())
}

fn add(total: &mut Totals, entry: &Entry, child: bool, cost: Option<f64>) {
    total.input += entry.input;
    total.cached += entry.cached;
    total.output += entry.output;
    total.reasoning += entry.reasoning.unwrap_or(0);
    total.requests += 1;
    if child {
        total.subagent_requests += 1;
        total.subagent_input += entry.input;
        total.subagent_output += entry.output;
    }
    if entry.tier.is_none() || entry.writes.is_none() || entry.writes.unwrap_or(0) > 0 {
        total.estimated_requests += 1;
    }
    match cost {
        Some(cost) => {
            total.cost_usd += cost;
            if child {
                total.subagent_usd += cost;
            } else {
                total.main_usd += cost;
            }
        }
        None => {
            total.unpriced_requests += 1;
            if child {
                total.subagent_unpriced_requests += 1;
            }
        }
    }
}

pub(crate) mod rounds;

fn sync_titles(home: &Path, db: &Connection) -> Result<(), String> {
    let path = home.join("state_5.sqlite");
    if !path.is_file() {
        return Ok(());
    }
    let catalog = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;
    let title = crate::source::thread_title_expression(&catalog)?;
    let mut statement = catalog
        .prepare(&format!("SELECT id,{title} FROM threads"))
        .map_err(|e| e.to_string())?;
    for row in statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?
    {
        let (id, title) = row.map_err(|e| e.to_string())?;
        db.execute(
            "UPDATE scoped_usage_threads SET title=?2 WHERE id=?1 AND title IS NOT ?2",
            params![id, title],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn report(home: &Path, query: Query) -> Result<Report, String> {
    let identity=super::context::identity(home)?;
    query.validate()?;
    let book = pricing::book(home);
    let mut prices = pricing::Dependencies::default();
    let offset = query.timezone_minutes.unwrap_or(480);
    let group = query.group.as_deref().unwrap_or("day");
    let round_details = if group == "round" {
        Some(rounds::read(
            home,
            query.source_thread_id.as_deref().unwrap(),
        )?)
    } else {
        None
    };
    let db = database(home)?;
    db.execute_batch("BEGIN").map_err(|e| e.to_string())?;
    // Refresh labels before checking cached reports; token rows do not need reparsing.
    sync_titles(home, &db)?;
    let account=super::context::account(home)?;
    let key=serde_json::to_string(&query).map_err(|e|e.to_string())?;
    let revision:i64=db.query_row("SELECT COALESCE((SELECT revision FROM result_revisions WHERE account=?1),0)",[&account],|r|r.get(0)).map_err(|e|e.to_string())?;
    let basis=format!("{revision}|{}|{}",covered(&db,&query)?,round_details.as_ref().map(|(_,stamp)|stamp.as_str()).unwrap_or(""));
    let persistent=query.from.is_some()&&query.search.is_none()&&query.thread_id.is_none()&&matches!(group,"model"|"project");
    let cached:Option<Report>=if persistent{crate::storage::results::get(home,"cycle-report",&key,&basis)}else{crate::storage::results::cached(home,&format!("{account}|{key}"),&basis)};
    if let Some(mut cached)=cached.filter(|r|r.price_cache.as_ref().is_some_and(|(deps,stamp)|deps.stamp(&book)==*stamp)) {
        db.execute_batch("COMMIT").map_err(|e|e.to_string())?;
        cached.price_cache=None;return Ok(cached);
    }
    let mut statement = db
        .prepare("SELECT id,title,project_id,project,parent,error FROM scoped_usage_threads")
        .map_err(|e| e.to_string())?;
    let mut threads = HashMap::new();
    let mut warnings = vec![];
    if let Some((_,stamp))=&round_details {if let Some(warning)=stamp.strip_prefix("fallback:"){warnings.push(warning.to_string());}}
    let relevant =
        if (query.from.is_some() || query.to.is_some()) && home.join("state_5.sqlite").is_file() {
            Some(
                candidates(home, &query)?
                    .into_iter()
                    .map(|(id, _, _, _)| id)
                    .collect::<HashSet<_>>(),
            )
        } else {
            None
        };
    for row in statement
        .query_map([], |r| {
            Ok((
                Thread {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    project_id: r.get(2)?,
                    project: r.get(3)?,
                    parent: r.get(4)?,
                },
                r.get::<_, Option<String>>(5)?,
            ))
        })
        .map_err(|e| e.to_string())?
    {
        let (thread, error) = row.map_err(|e| e.to_string())?;
        if let Some(error) = error {
            if relevant.as_ref().is_none_or(|ids| ids.contains(&thread.id)) {
                warnings.push(format!("{}：{}", thread.title, error));
            }
        }
        threads.insert(thread.id.clone(), thread);
    }
    let mut totals = Totals::default();
    let mut rows: BTreeMap<String, Row> = BTreeMap::new();
    let mut conversations = HashSet::new();
    let mut per_group: HashMap<String, HashSet<String>> = HashMap::new();
    let mut trend: BTreeMap<i64, Totals> = BTreeMap::new();
    let mut trend_conversations: HashMap<i64, HashSet<String>> = HashMap::new();
    let mut model_totals: BTreeMap<String, Totals> = BTreeMap::new();
    let mut row_models: HashMap<String, BTreeMap<String, Totals>> = HashMap::new();
    let mut trend_models: HashMap<i64, BTreeMap<String, Totals>> = HashMap::new();
    let mut model_chats: HashMap<String, HashSet<String>> = HashMap::new();
    let mut row_model_chats: HashMap<(String, String), HashSet<String>> = HashMap::new();
    let mut trend_model_chats: HashMap<(i64, String), HashSet<String>> = HashMap::new();
    let mut projects = BTreeMap::new();
    let mut models = std::collections::BTreeSet::new();
    let mut unpriced_models = std::collections::BTreeSet::new();
    let search = query.search.as_deref().unwrap_or("").trim().to_lowercase();
    let bucket = 86400000;
    let shift = i64::from(offset) * 60000;
    let undated = db
        .query_row(
            "SELECT count(*) FROM scoped_usage_requests WHERE at IS NULL",
            [],
            |r| r.get::<_, usize>(0),
        )
        .map_err(|e| e.to_string())?;
    let mut statement=db.prepare("SELECT thread_id,settled_at,model,service_tier,input_tokens,cached_tokens,output_tokens,reasoning_tokens,cache_write_tokens,response_id FROM main.usage_requests WHERE account=(SELECT account FROM current_account) AND (?1 IS NULL OR settled_at>=?1) AND (?2 IS NULL OR settled_at<?2) AND (?3=0 OR settled_at IS NULL)").map_err(|e|e.to_string())?;
    for item in statement
        .query_map(
            params![query.from, query.to, query.undated_only.unwrap_or(false)],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<i64>>(1)?,
                    Entry{model:r.get(2)?,tier:r.get(3)?,input:r.get(4)?,cached:r.get(5)?,output:r.get(6)?,reasoning:r.get(7)?,writes:r.get(8)?},
                    r.get::<_, String>(9)?,
                ))
            },
        )
        .map_err(|e| e.to_string())?
    {
        let (id, at, data, response_id) = item.map_err(|e| e.to_string())?;
        if !query.contains(at) {
            continue;
        }
        let Some(thread) = threads.get(&id) else {
            continue;
        };
        let mut root = thread;
        let mut visited = HashSet::new();
        while let Some(parent) = root.parent.as_ref().and_then(|p| threads.get(p)) {
            if !visited.insert(root.id.as_str()) {
                break;
            }
            root = parent;
        }
        super::jobs::check()?;
        let entry = data;
        let model = entry.model.as_deref().unwrap_or("未知");
        let child = thread.parent.is_some();
        projects.insert(root.project_id.clone(), root.project.clone());
        models.insert(model.to_string());
        if query
            .project_id
            .as_ref()
            .is_some_and(|p| p != &root.project_id)
            || query.thread_id.as_ref().is_some_and(|t| t != &root.id)
            || query.source_thread_id.as_ref().is_some_and(|t| t != &id)
            || query.model.as_ref().is_some_and(|m| m != model)
            || (query.fast_only.unwrap_or(false)
                && !entry
                    .tier
                    .as_deref()
                    .is_some_and(|v| matches!(v, "fast" | "priority")))
            || query
                .agent
                .as_deref()
                .is_some_and(|v| (v == "subagent") != child)
            || (!search.is_empty()
                && !format!("{} {} {} {}", root.title, thread.title, root.project, model)
                    .to_lowercase()
                    .contains(&search))
        {
            continue;
        }
        let round = round_details.as_ref().and_then(|(details, _)| {
            details
                .requests
                .get(&response_id)
                .and_then(|index| details.rounds.get(*index))
                .filter(|round| !round.prompt.is_empty())
        });
        let key = match group {
            "chat" => root.id.clone(),
            "round" => format!(
                "{id}/{}",
                round.map_or("unknown".into(), |r| r.number.to_string())
            ),
            "project" => root.project_id.clone(),
            "model" => model.to_string(),
            "agent" => id.clone(),
            "request" => format!("{id}/{response_id}"),
            _ => at
                .and_then(|at| {
                    time::OffsetDateTime::from_unix_timestamp(
                        at.div_euclid(1000) + i64::from(offset) * 60,
                    )
                    .ok()
                })
                .map(|t| t.date().to_string())
                .unwrap_or_else(|| "未分配".into()),
        };
        let label = match group {
            "chat" => root.title.clone(),
            "round" => round.map_or_else(|| "轮次未识别".into(), |r| r.prompt.clone()),
            "project" => root.project.clone(),
            "model" => model.to_string(),
            "agent" => thread.title.clone(),
            "request" => response_id.clone(),
            _ => key.clone(),
        };
        let row = rows.entry(key.clone()).or_insert_with(|| Row {
            key: key.clone(),
            label,
            project: root.project.clone(),
            models: vec![],
            totals: Totals::default(),
            thread_id: matches!(group, "chat" | "agent" | "request" | "round").then(|| {
                if group == "chat" {
                    root.id.clone()
                } else {
                    id.clone()
                }
            }),
            project_id: root.project_id.clone(),
            at: if group == "round" {
                round.and_then(|r| r.started_at)
            } else {
                at
            },
            service_tier: matches!(group, "request")
                .then(|| entry.tier.clone())
                .flatten(),
            is_subagent: if group == "chat" {
                root.parent.is_some()
            } else {
                matches!(group, "agent" | "request" | "round") && child
            },
            source_title: thread.title.clone(),
            round_number: round.map(|r| r.number),
            completed_at: round.and_then(|r| r.completed_at),
            status: round.map(|r| r.status.clone()),
            model_totals: vec![],
            partial: round.is_some_and(|r| {
                !query.contains(r.started_at)
                    || r.completed_at
                        .is_some_and(|at| !query.contains(Some(at.saturating_sub(1))))
                    || r.request_times.iter().any(|at| !query.contains(*at))
            }),
            usage_recorded: true,
        });
        if let Some(model) = &entry.model {
            if !row.models.contains(model) {
                row.models.push(model.clone());
            }
        }
        let cost = entry.cost(&book, at, &mut prices);
        if cost.is_none() {
            unpriced_models.insert((model.to_string(), entry.tier.clone().unwrap_or_else(|| "standard".into())));
        }
        add(&mut row.totals, &entry, child, cost);
        add(&mut totals, &entry, child, cost);
        let model_total = model_totals.entry(model.into()).or_default();
        add(model_total, &entry, child, cost);
        model_total.conversations = {
            let ids = model_chats.entry(model.into()).or_default();
            ids.insert(root.id.clone());
            ids.len()
        };
        let row_total = row_models
            .entry(key.clone())
            .or_default()
            .entry(model.into())
            .or_default();
        add(row_total, &entry, child, cost);
        row_total.conversations = {
            let ids = row_model_chats
                .entry((key.clone(), model.into()))
                .or_default();
            ids.insert(root.id.clone());
            ids.len()
        };
        if let Some(at) = at {
            let at = (at + shift).div_euclid(bucket) * bucket - shift;
            add(trend.entry(at).or_default(), &entry, child, cost);
            let model_total = trend_models
                .entry(at)
                .or_default()
                .entry(model.into())
                .or_default();
            add(model_total, &entry, child, cost);
            model_total.conversations = {
                let ids = trend_model_chats.entry((at, model.into())).or_default();
                ids.insert(root.id.clone());
                ids.len()
            };
            trend_conversations
                .entry(at)
                .or_default()
                .insert(root.id.clone());
        }
        conversations.insert(root.id.clone());
        per_group.entry(key).or_default().insert(root.id.clone());
    }
    if let Some((details, _)) = &round_details {
        let id = query.source_thread_id.as_deref().unwrap();
        if let Some(thread) = threads.get(id).filter(|thread| {
            query
                .project_id
                .as_ref()
                .is_none_or(|project| project == &thread.project_id)
                && query.thread_id.as_ref().is_none_or(|root| root == id)
                && query
                    .agent
                    .as_deref()
                    .is_none_or(|role| (role == "subagent") == thread.parent.is_some())
                && (search.is_empty()
                    || format!("{} {}", thread.title, thread.project)
                        .to_lowercase()
                        .contains(&search))
        }) {
            for round in details.rounds.iter().filter(|r| {
                !r.prompt.is_empty() && r.started_at.is_some_and(|at| query.contains(Some(at)))
            }) {
                let key = format!("{id}/{}", round.number);
                rows.entry(key.clone()).or_insert_with(|| Row {
                    key,
                    label: round.prompt.clone(),
                    project: thread.project.clone(),
                    models: vec![],
                    totals: Totals::default(),
                    thread_id: Some(id.into()),
                    project_id: thread.project_id.clone(),
                    at: round.started_at,
                    service_tier: None,
                    is_subagent: thread.parent.is_some(),
                    source_title: thread.title.clone(),
                    round_number: Some(round.number),
                    completed_at: round.completed_at,
                    status: Some(round.status.clone()),
                    model_totals: vec![],
                    partial: round.request_times.iter().any(|at| !query.contains(*at))
                        || round
                            .completed_at
                            .is_some_and(|at| !query.contains(Some(at.saturating_sub(1)))),
                    usage_recorded: round.request_times.iter().any(|at| query.contains(*at)),
                });
            }
        }
    }
    totals.conversations = conversations.len();
    let mut rows: Vec<_> = rows.into_values().collect();
    for row in &mut rows {
        row.totals.conversations = per_group.get(&row.key).map_or(0, HashSet::len);
        row.model_totals = model_rows(row_models.remove(&row.key).unwrap_or_default());
    }
    if group == "round" {
        rows.sort_by(|a, b| b.round_number.cmp(&a.round_number));
    } else if group == "request" {
        rows.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.key.cmp(&b.key)));
    } else if group == "day" {
        rows.sort_by(|a, b| b.key.cmp(&a.key));
    } else {
        rows.sort_by(|a, b| b.totals.cost_usd.total_cmp(&a.totals.cost_usd));
    }
    let total_rows = rows.len();
    if group == "request" {
        rows = rows
            .into_iter()
            .skip(query.offset.unwrap_or(0))
            .take(query.limit.unwrap_or(50))
            .collect();
    }
    let mut report = Report {
        rows,
        totals,
        unpriced_models: unpriced_models.into_iter().map(|(label, key)| Choice { key, label }).collect(),
        warnings,
        undated_requests: undated,
        price_date: prices.date(&book),
        price_observed: prices.observed(&book),
        price_cache: Some((prices.clone(), prices.stamp(&book))),
        price_url: pricing::PRICE_URL.into(),
        total_rows,
        model_totals: model_rows(model_totals),
        indexed: covered(&db, &query)?,
        trend: trend
            .into_iter()
            .map(|(at, mut totals)| {
                totals.conversations = trend_conversations.get(&at).map_or(0, HashSet::len);
                Trend {
                    at,
                    totals,
                    model_totals: model_rows(trend_models.remove(&at).unwrap_or_default()),
                }
            })
            .collect(),
        projects: projects
            .into_iter()
            .map(|(key, label)| Choice { key, label })
            .collect(),
        models: models.into_iter().collect(),
    };
    db.execute_batch("COMMIT").map_err(|e| e.to_string())?;
    if persistent {
        let _=crate::storage::results::put(home,"cycle-report",&key,&basis,&report,&identity);
    }else{
        let _=crate::storage::results::cache_put(home,&format!("{account}|{key}"),&basis,&report);
    }
    report.price_cache = None;
    prices.check_missing(home);
    Ok(report)
}

fn model_rows(models: BTreeMap<String, Totals>) -> Vec<ModelTotals> {
    models
        .into_iter()
        .map(|(model, totals)| ModelTotals { model, totals })
        .collect()
}

fn covered(db: &Connection, query: &Query) -> Result<bool, String> {
    let mut statement = db
        .prepare("SELECT from_at,to_at FROM scoped_usage_indexed_ranges")
        .map_err(|e| e.to_string())?;
    let mut saved = statement
        .query_map([], |r| {
            Ok((r.get::<_, Option<i64>>(0)?, r.get::<_, Option<i64>>(1)?))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let ranges = query
        .ranges
        .as_ref()
        .map(|rs| rs.iter().map(|r| (Some(r.from), r.to)).collect::<Vec<_>>())
        .unwrap_or_else(|| vec![(query.from, query.to)]);
    saved.sort_by_key(|(from, _)| from.unwrap_or(i64::MIN));
    Ok(ranges.iter().all(|(from, to)| {
        let mut cursor = from.unwrap_or(i64::MIN);
        // An open period is covered only through its last scan, allowing a few seconds of write lag.
        let end = to.unwrap_or_else(||super::now().saturating_sub(5_000));
        for (old_from, old_to) in &saved {
            if old_from.unwrap_or(i64::MIN) > cursor {
                break;
            }
            cursor = cursor.max(old_to.unwrap_or(i64::MAX));
            if cursor >= end {
                return true;
            }
        }
        false
    }))
}

fn save_request(
    db: &Connection,
    id: &str,
    request: &metrics::Request,
    entry: &Entry,
    turn_id:Option<&str>,
) -> Result<(), String> {
    db.execute("INSERT INTO main.usage_requests(account,source,thread_id,response_id,turn_id,settled_at,model,service_tier,input_tokens,cached_tokens,output_tokens,reasoning_tokens,cache_write_tokens) VALUES((SELECT account FROM current_account),(SELECT source FROM current_account),?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
      ON CONFLICT(account,thread_id,response_id) DO UPDATE SET source=excluded.source,turn_id=COALESCE(excluded.turn_id,usage_requests.turn_id),settled_at=excluded.settled_at,model=excluded.model,service_tier=excluded.service_tier,input_tokens=excluded.input_tokens,cached_tokens=excluded.cached_tokens,output_tokens=excluded.output_tokens,reasoning_tokens=excluded.reasoning_tokens,cache_write_tokens=excluded.cache_write_tokens",
        params![id,request.response_id,turn_id,request.settled_at,entry.model,entry.tier,entry.input,entry.cached,entry.output,entry.reasoning,entry.writes]).map_err(|e|e.to_string())?;
    Ok(())
}

// Partial metrics reads can add settled requests, but cannot certify a whole log as indexed.
#[cfg(test)]
pub fn reuse(home: &Path, data: &metrics::ChatMetrics) -> Result<(), String> {
    let identity=super::context::identity(home)?;
    reuse_current(home,data,&identity)
}
pub fn reuse_current(home: &Path, data: &metrics::ChatMetrics,identity:&str) -> Result<(), String> {
    let mut db = database(home)?;
    super::context::with_current(home,identity,||{
    let tx = db.transaction().map_err(|e| e.to_string())?;
    tx.execute("INSERT OR IGNORE INTO scoped_usage_threads(id,signature,title,project_id,project,parent) VALUES(?1,'',?2,'','无项目对话',?3)", params![data.thread_id,data.title,data.parent_thread_id]).map_err(|e|e.to_string())?;
    let request_turns:HashMap<_,_>=data.turns.iter().flat_map(|turn|turn.requests.iter().map(move|request|(request.response_id.as_str(),turn.turn_id.as_str()))).collect();
    for (model, tier, requests) in &data.usage_batches {
        for request in requests {
            if matches!(
                request.excluded_reason.as_deref(),
                Some("用量冲突" | "用量字段无效")
            ) {
                tx.execute(
                    "DELETE FROM scoped_usage_requests WHERE thread_id=?1 AND response_id=?2",
                    params![data.thread_id, request.response_id],
                )
                .map_err(|e| e.to_string())?;
                continue;
            }
            let (Some(input), Some(cached), Some(output)) = (
                request.input_tokens,
                request.cached_input_tokens,
                request.output_tokens,
            ) else {
                continue;
            };
            if cached > input || request.reasoning_tokens.is_some_and(|v| v > output) {
                continue;
            }
            save_request(
                &tx,
                &data.thread_id,
                request,
                &Entry {
                    model: model.clone(),
                    tier: tier.clone(),
                    input,
                    cached,
                    output,
                    reasoning: request.reasoning_tokens,
                    writes: request.cache_write_tokens,
                },
                request_turns.get(request.response_id.as_str()).copied(),
            )?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
    })
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "explicit isolated 14-day storage migration benchmark"]
    fn storage_fourteen_day_baseline() {
        use super::*;
        let path = std::env::var("PANE_STORAGE_BENCH_HOME").expect("isolated home required");
        let home = Path::new(&path);
        assert!(home.join(".storage-benchmark").is_file(), "guard missing");
        let account: String = super::super::database(home).unwrap().query_row("SELECT account FROM quota_samples ORDER BY id DESC LIMIT 1", [], |r|r.get(0)).unwrap();
        super::super::context::confirm(home, Some(&account)).unwrap();
        let to: i64 = std::env::var("PANE_STORAGE_BENCH_TO").unwrap().parse().unwrap();
        let query=Query { from:Some(to-14*86_400_000),to:Some(to),group:Some("model".into()), ..Default::default() };
        let mut previous=None;
        for pass in 1..=2 {
            let started=std::time::Instant::now();
            index(home,None,&query,|_,_|{}).unwrap();
            let index_ms=started.elapsed().as_millis();
            let value=report(home,query.clone()).unwrap();
            let body=serde_json::to_value(&value).unwrap();
            if let Some(old)=&previous {assert_eq!(&body["totals"],old);}
            previous=Some(body["totals"].clone());
            println!("STORAGE_BENCH {}",serde_json::json!({"pass":pass,"indexMs":index_ms,"totalMs":started.elapsed().as_millis(),"totals":body["totals"],"models":body["modelTotals"],"warnings":value.warnings.len()}));
        }
    }
    #[test]
    #[ignore = "reindexes only two original real samples in the app cache; no Codex writes, stop the old Pane before running"]
    fn live_original_samples_reindex_without_duplicate_usage() {
        let home = crate::source::codex_home().unwrap();
        let raw = Connection::open_with_flags(
            home.join(".codex-chat-pane/usage.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let account: String = raw
            .query_row(
                "SELECT account FROM quota_samples ORDER BY id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_ne!(account, "unknown");
        super::super::context::confirm(&home, Some(&account)).unwrap();
        for (id, turn_id, expected_count, expected_output) in [
            (
                "01a109ee-08e0-7e10-a737-a8e2d4cf3b5d",
                "01a109fc-3e8b-7342-9504-c5b6144be793",
                82,
                17341,
            ),
            (
                "01a109fc-84c3-72a2-a586-a1d939f558b0",
                "01a109fc-864f-79e0-877f-c4f48d00e605",
                65,
                30364,
            ),
        ] {
            let query = Query {
                thread_ids: Some(vec![id.into()]),
                ..Default::default()
            };
            index(&home, None, &query, |_, _| {}).unwrap();
            let data = crate::metrics::read_own(&home, id).unwrap();
            let turn = data.turns.iter().find(|t| t.turn_id == turn_id).unwrap();
            let from = turn
                .requests
                .iter()
                .filter_map(|r| r.settled_at)
                .min()
                .unwrap();
            let to = turn
                .requests
                .iter()
                .filter_map(|r| r.settled_at)
                .max()
                .unwrap();
            let db = database(&home).unwrap();
            let actual: (i64, i64, i64) = db.query_row("SELECT COUNT(*),COALESCE(SUM(json_extract(data,'$.output')),0),COALESCE(SUM(response_id LIKE 'legacy-%'),0) FROM scoped_usage_requests WHERE thread_id=?1 AND at>=?2 AND at<=?3", params![id,from,to], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?))).unwrap();
            assert_eq!(actual, (expected_count, expected_output, 0));
            crate::rollout_log::read_stats(true);
            index(&home, None, &query, |_, _| {}).unwrap();
            assert_eq!(crate::rollout_log::read_stats(false).bytes, 0);
            println!("id={id} cached_requests={} cached_output={} legacy_duplicates=0 warm_source_bytes=0", actual.0, actual.1);
        }
    }

    #[test]
    fn zero_rated_requests_keep_tokens_roles_and_invalidate_old_price_reports() {
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test")).unwrap();
        let db = database(dir.path()).unwrap();
        db.execute_batch("INSERT INTO scoped_usage_threads VALUES('main','','Main','','Project',NULL,NULL); INSERT INTO scoped_usage_threads VALUES('child','','Child','','Project','main',NULL);").unwrap();
        for (i, model) in [
            None,
            Some("gpt-reserve"),
            Some("codex-auto-review"),
            Some("gpt-5.3-codex-spark"),
            Some("gpt-6.1-sol"),
        ]
        .into_iter()
        .enumerate()
        {
            let entry = Entry {
                model: model.map(str::to_owned),
                tier: Some("default".into()),
                input: 100,
                cached: 90,
                output: 10,
                reasoning: Some(0),
                writes: Some(0),
            };
            db.execute(
                "INSERT INTO scoped_usage_requests VALUES(?1,?2,?3,?4)",
                params![
                    if i % 2 == 0 { "main" } else { "child" },
                    format!("request-{i}"),
                    1000 + i as i64,
                    serde_json::to_string(&entry).unwrap()
                ],
            )
            .unwrap();
        }
        let query = Query::default();
        let first = report(dir.path(), query.clone()).unwrap();
        let mut old = serde_json::to_value(&first).unwrap();
        old["totals"]["unpricedRequests"] = serde_json::json!(4);
        let stamp="obsolete";
        db.execute("DELETE FROM scoped_usage_reports", []).unwrap();
        let old_key = format!(
            "details-v7|{}|{}",
            pricing::PRICE_DATE,
            serde_json::to_string(&query).unwrap()
        );
        db.execute(
            "INSERT INTO scoped_usage_reports VALUES(?1,?2,?3)",
            params![old_key, stamp, old.to_string()],
        )
        .unwrap();
        let priced = serde_json::to_value(report(dir.path(), query).unwrap()).unwrap();
        assert_eq!(priced["totals"]["unpricedRequests"], 0);
        assert_eq!(priced["totals"]["requests"], 5);
        assert_eq!(priced["totals"]["input"], 500);
        assert_eq!(priced["totals"]["output"], 50);
        assert_eq!(priced["totals"]["subagentRequests"], 2);
        assert!(priced["totals"]["costUsd"].as_f64().unwrap() > 0.0);
        assert_eq!(priced["totals"]["subagentUsd"], 0.0);
        assert_eq!(
            db.query_row("SELECT count(*) FROM scoped_usage_requests", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            5
        );
        assert_eq!(
            db.query_row("SELECT count(*) FROM scoped_usage_reports", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
    }
    #[test]
    fn adjacent_indexed_ranges_cover_a_merged_period_without_a_new_scan() {
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test")).unwrap();
        let db = super::database(dir.path()).unwrap();
        db.execute(
            "INSERT INTO scoped_usage_indexed_ranges(from_at,to_at) VALUES(10,20),(20,30)",
            [],
        )
        .unwrap();
        let query = super::Query {
            from: Some(10),
            to: Some(30),
            ..Default::default()
        };
        assert!(super::covered(&db, &query).unwrap());
        db.execute(
            "UPDATE scoped_usage_indexed_ranges SET to_at=19 WHERE from_at=10",
            [],
        )
        .unwrap();
        assert!(!super::covered(&db, &query).unwrap());
    }
    use super::*;

    #[test]
    fn same_millisecond_legacy_requests_survive_incremental_cache_and_round_totals() {
        use serde_json::json;
        use std::io::Write;
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        super::super::context::confirm(home, Some("test-account")).unwrap();
        let path = home.join("main.jsonl");
        let catalog = Connection::open(home.join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,rollout_path TEXT,created_at INTEGER,updated_at INTEGER,thread_source TEXT,cwd TEXT,model TEXT,archived INTEGER DEFAULT 0);").unwrap();
        catalog.execute("INSERT INTO threads(id,title,rollout_path,created_at,updated_at,thread_source) VALUES('main','Main',?1,0,10,'user')", [path.to_string_lossy().as_ref()]).unwrap();
        let old = |n: u64| json!({"type":"event_msg","timestamp":"1970-01-01T00:00:01Z","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":100,"cached_input_tokens":60,"output_tokens":10},"total_token_usage":{"input_tokens":100*n,"cached_input_tokens":60*n,"output_tokens":10*n}}}});
        let initial = [
            json!({"type":"session_meta","payload":{"id":"main"}}),
            json!({"type":"event_msg","timestamp":"1970-01-01T00:00:00Z","payload":{"type":"task_started","turn_id":"one"}}),
            json!({"type":"turn_context","payload":{"turn_id":"one","model":"gpt-6.1-sol"}}),
            json!({"type":"event_msg","timestamp":"1970-01-01T00:00:00Z","payload":{"type":"user_message","message":"Question"}}),
            old(1),
        ];
        std::fs::write(
            &path,
            initial.iter().map(|r| format!("{r}\n")).collect::<String>(),
        )
        .unwrap();
        index(home, None, &Query::default(), |_, _| {}).unwrap();
        let first_id = crate::metrics::read_own(home, "main").unwrap().turns[0].requests[0]
            .response_id
            .clone();
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap();
        writeln!(file,"{}\n{}\n{}",old(2),old(2),json!({"type":"event_msg","timestamp":"1970-01-01T00:00:02Z","payload":{"type":"task_complete","turn_id":"one"}})).unwrap();
        index(home, None, &Query::default(), |_, _| {}).unwrap();
        let metrics = crate::metrics::read_own(home, "main").unwrap();
        assert_eq!(
            (metrics.summary.request_count, metrics.summary.output_tokens),
            (2, Some(20))
        );
        assert_eq!(metrics.turns[0].requests[0].response_id, first_id);
        assert_ne!(
            metrics.turns[0].requests[0].response_id,
            metrics.turns[0].requests[1].response_id
        );
        for query in [
            Query::default(),
            Query {
                group: Some("round".into()),
                thread_id: Some("main".into()),
                source_thread_id: Some("main".into()),
                agent: Some("main".into()),
                ..Default::default()
            },
        ] {
            let result = report(home, query).unwrap();
            assert_eq!(
                (
                    result.totals.requests,
                    result.totals.input,
                    result.totals.cached,
                    result.totals.output
                ),
                (2, 200, 120, 20)
            );
            assert_eq!(
                result.rows.iter().map(|r| r.totals.requests).sum::<usize>(),
                2
            );
        }
        crate::rollout_log::read_stats(true);
        index(home, None, &Query::default(), |_, _| {}).unwrap();
        assert_eq!(crate::rollout_log::read_stats(false).bytes, 0);
    }

    #[test]
    #[ignore = "indexes selected real periods only in a marked copied CODEX_HOME"]
    fn live_precise_period_consumption_from_isolated_catalog() {
        let home = crate::source::codex_home().unwrap();
        assert!(
            home.join(".period-verification-home").is_file(),
            "requires an isolated copied catalog"
        );
        let quota = Connection::open_with_flags(
            home.join(".codex-chat-pane/usage.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let account: String = quota
            .query_row(
                "SELECT account FROM quota_samples ORDER BY id DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .unwrap();
        super::super::context::confirm(&home, Some(&account)).unwrap();
        let (a, b, c) = (
            1_793_288_224_000i64,
            1_793_893_024_000i64,
            1_793_990_854_232i64,
        );
        let (first_b, first_c) = (1_793_970_200_000i64, 1_793_990_890_000i64);
        let query = Query {
            from: Some(a),
            ..Default::default()
        };
        index(&home, None, &query, |_, _| {}).unwrap();
        let mut pieces = Vec::new();
        for (from, to) in [(a, Some(b)), (first_b, Some(c)), (first_c, None)] {
            let result = report(
                &home,
                Query {
                    from: Some(from),
                    to,
                    ..Default::default()
                },
            )
            .unwrap();
            assert!(
                result.indexed,
                "selected period must have a complete index certificate; warnings={:?}",
                result.warnings
            );
            println!(
                "period=[{from},{to:?}) totals={}",
                serde_json::to_string(&result.totals).unwrap()
            );
            pieces.push(result.totals);
        }
        for (ranges, indices) in [
            (
                vec![
                    Range {
                        from: a,
                        to: Some(b),
                    },
                    Range {
                        from: first_b,
                        to: Some(c),
                    },
                ],
                vec![0, 1],
            ),
            (
                vec![
                    Range {
                        from: a,
                        to: Some(b),
                    },
                    Range {
                        from: first_c,
                        to: None,
                    },
                    Range {
                        from: a,
                        to: Some(b),
                    },
                ],
                vec![0, 2],
            ),
            (
                vec![
                    Range {
                        from: a,
                        to: Some(b),
                    },
                    Range {
                        from: first_b,
                        to: Some(c),
                    },
                    Range {
                        from: first_c,
                        to: None,
                    },
                ],
                vec![0, 1, 2],
            ),
        ] {
            let result = report(
                &home,
                Query {
                    ranges: Some(ranges),
                    ..Default::default()
                },
            )
            .unwrap();
            assert_eq!(
                result.totals.requests,
                indices.iter().map(|&i| pieces[i].requests).sum::<usize>()
            );
            assert_eq!(
                result.totals.input,
                indices.iter().map(|&i| pieces[i].input).sum::<u64>()
            );
            assert_eq!(
                result.totals.output,
                indices.iter().map(|&i| pieces[i].output).sum::<u64>()
            );
            assert!(
                (result.totals.cost_usd - indices.iter().map(|&i| pieces[i].cost_usd).sum::<f64>())
                    .abs()
                    < 1e-6
            );
            println!(
                "selection={indices:?} totals={}",
                serde_json::to_string(&result.totals).unwrap()
            );
        }
        let gaps = report(
            &home,
            Query {
                ranges: Some(vec![
                    Range {
                        from: b,
                        to: Some(first_b),
                    },
                    Range {
                        from: c,
                        to: Some(first_c),
                    },
                ]),
                ..Default::default()
            },
        )
        .unwrap();
        let calendar = report(&home, query.clone()).unwrap();
        assert_eq!(
            calendar.totals.requests,
            pieces.iter().map(|p| p.requests).sum::<usize>() + gaps.totals.requests
        );
        assert_eq!(
            calendar.totals.input,
            pieces.iter().map(|p| p.input).sum::<u64>() + gaps.totals.input
        );
        assert_eq!(
            calendar.totals.output,
            pieces.iter().map(|p| p.output).sum::<u64>() + gaps.totals.output
        );
        assert!(
            (calendar.totals.cost_usd
                - pieces.iter().map(|p| p.cost_usd).sum::<f64>()
                - gaps.totals.cost_usd)
                .abs()
                < 1e-6
        );
        println!("idle_gaps={}", serde_json::to_string(&gaps.totals).unwrap());
        crate::rollout_log::read_stats(true);
        index(&home, None, &query, |_, _| {}).unwrap();
        let bytes = crate::rollout_log::read_stats(false).bytes;
        assert_eq!(bytes, 0, "reselection reuses the indexed source snapshots");
        println!("warm_source_bytes={bytes}");
    }

    #[test]
    fn precise_reset_boundaries_partition_cached_requests_and_money_once() {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        super::super::context::confirm(home, Some("test-account")).unwrap();
        let path = home.join("main.jsonl");
        let catalog = Connection::open(home.join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,rollout_path TEXT,created_at INTEGER,updated_at INTEGER,thread_source TEXT,cwd TEXT,model TEXT,archived INTEGER DEFAULT 0);").unwrap();
        catalog.execute("INSERT INTO threads(id,title,rollout_path,created_at,updated_at,thread_source) VALUES('main','Main',?1,0,10,'user')",[path.to_string_lossy().as_ref()]).unwrap();
        let (a, b, c) = (
            1_793_288_113_355i64,
            1_793_893_024_000i64,
            1_793_990_854_232i64,
        );
        let (first_a, first_b, first_c) = (
            1_793_288_224_000i64,
            1_793_970_200_000i64,
            1_793_990_890_000i64,
        );
        let mut lines = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            json!({"type":"turn_context","payload":{"turn_id":"one","model":"gpt-6.1-sol"}}),
        ];
        for (i, at) in [a, first_a, b, first_b, c, first_c]
            .into_iter()
            .flat_map(|at| [at - 1, at, at + 1])
            .into_iter()
            .enumerate()
        {
            let at = time::OffsetDateTime::from_unix_timestamp_nanos(at as i128 * 1_000_000)
                .unwrap()
                .format(&time::format_description::well_known::Rfc3339)
                .unwrap();
            lines.push(json!({"type":"token_usage_record","timestamp":at,"payload":{"thread_id":"main","turn_id":"one","response_id":format!("request-{i}"),"usage":{"input_tokens":100,"cached_input_tokens":50,"output_tokens":10,"total_tokens":110}}}));
        }
        std::fs::write(
            &path,
            lines
                .iter()
                .map(|line| format!("{line}\n"))
                .collect::<String>(),
        )
        .unwrap();
        index(home, None, &Query::default(), |_, _| {}).unwrap();
        for (ranges, expected) in [
            (
                vec![Range {
                    from: a - 1000,
                    to: Some(a),
                }],
                1,
            ),
            (
                vec![Range {
                    from: first_a,
                    to: Some(b),
                }],
                3,
            ),
            (
                vec![Range {
                    from: first_b,
                    to: Some(c),
                }],
                3,
            ),
            (
                vec![Range {
                    from: first_c,
                    to: None,
                }],
                2,
            ),
            (
                vec![
                    Range {
                        from: a - 1000,
                        to: Some(a),
                    },
                    Range {
                        from: first_a,
                        to: Some(b),
                    },
                    Range {
                        from: a - 1000,
                        to: Some(a),
                    },
                ],
                4,
            ),
            (
                vec![
                    Range {
                        from: a - 1000,
                        to: Some(a),
                    },
                    Range {
                        from: first_b,
                        to: Some(c),
                    },
                ],
                4,
            ),
            (
                vec![
                    Range {
                        from: first_a,
                        to: Some(b),
                    },
                    Range {
                        from: first_b,
                        to: Some(c),
                    },
                    Range {
                        from: first_c,
                        to: None,
                    },
                ],
                8,
            ),
            (
                vec![
                    Range {
                        from: a,
                        to: Some(first_a),
                    },
                    Range {
                        from: b,
                        to: Some(first_b),
                    },
                    Range {
                        from: c,
                        to: Some(first_c),
                    },
                ],
                9,
            ),
        ] {
            let data = report(
                home,
                Query {
                    ranges: Some(ranges),
                    ..Default::default()
                },
            )
            .unwrap();
            assert_eq!(data.totals.requests, expected);
            assert_eq!(data.totals.input, expected as u64 * 100);
            assert_eq!(data.totals.output, expected as u64 * 10);
            assert!((data.totals.cost_usd - expected as f64 * 0.000205).abs() < 1e-12);
        }
        crate::rollout_log::read_stats(true);
        index(home, None, &Query::default(), |_, _| {}).unwrap();
        assert_eq!(
            crate::rollout_log::read_stats(false).bytes,
            0,
            "regrouping precise boundaries keeps the warm source cache"
        );
    }

    #[test]
    fn legacy_rollback_keeps_requests_in_incremental_round_and_consumption_caches() {
        use serde_json::json;
        use std::io::Write;
        for known_turn in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let home = dir.path();
            super::super::context::confirm(home, Some("test-account")).unwrap();
            let path = home.join("main.jsonl");
            let catalog = Connection::open(home.join("state_5.sqlite")).unwrap();
            catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,rollout_path TEXT,created_at INTEGER,updated_at INTEGER,thread_source TEXT,cwd TEXT,model TEXT,archived INTEGER DEFAULT 0);").unwrap();
            catalog.execute("INSERT INTO threads(id,title,rollout_path,created_at,updated_at,thread_source) VALUES('main','Main',?1,0,10,'user')",[path.to_string_lossy().as_ref()]).unwrap();
            let old = |end: u64, last: u64| json!({"type":"event_msg","timestamp":"1970-01-01T00:00:01Z","payload":{"type":"token_count","info":{"last_token_usage":{"input_tokens":last*10,"cached_input_tokens":last*6,"output_tokens":last},"total_token_usage":{"input_tokens":end*10,"cached_input_tokens":end*6,"output_tokens":end}}}});
            let mut initial = vec![json!({"type":"session_meta","payload":{"id":"main"}})];
            if known_turn {
                initial.push(json!({"type":"event_msg","timestamp":"1970-01-01T00:00:00Z","payload":{"type":"task_started","turn_id":"one"}}));
            }
            initial.extend([json!({"type":"event_msg","timestamp":"1970-01-01T00:00:00Z","payload":{"type":"user_message","message":"Question"}}),old(10,10),old(20,10)]);
            std::fs::write(
                &path,
                initial.iter().map(|r| format!("{r}\n")).collect::<String>(),
            )
            .unwrap();
            index(home, None, &Query::default(), |_, _| {}).unwrap();
            let before = crate::metrics::read_own(home, "main").unwrap();
            let old_ids = before
                .turns
                .iter()
                .flat_map(|t| &t.requests)
                .map(|r| r.response_id.clone())
                .collect::<HashSet<_>>();
            let mut file = std::fs::OpenOptions::new()
                .append(true)
                .open(&path)
                .unwrap();
            writeln!(file, "{}", old(3, 3)).unwrap();
            crate::metrics::read_own(home, "main").unwrap();
            writeln!(file, "{}\n{}\n{}", old(8, 5), old(20, 12), old(20, 12)).unwrap();
            if known_turn {
                writeln!(file,"{}",json!({"type":"event_msg","timestamp":"1970-01-01T00:00:02Z","payload":{"type":"task_complete","turn_id":"one"}})).unwrap();
            }
            index(home, None, &Query::default(), |_, _| {}).unwrap();
            let metrics = crate::metrics::read_own(home, "main").unwrap();
            let requests = metrics
                .turns
                .iter()
                .flat_map(|t| &t.requests)
                .collect::<Vec<_>>();
            assert_eq!(requests.len(), 4);
            assert_eq!(
                requests
                    .iter()
                    .map(|r| r.output_tokens.unwrap())
                    .sum::<u64>(),
                37
            );
            assert!(old_ids
                .iter()
                .all(|id| requests.iter().any(|r| &r.response_id == id)));
            for query in [
                Query::default(),
                Query {
                    group: Some("round".into()),
                    thread_id: Some("main".into()),
                    source_thread_id: Some("main".into()),
                    agent: Some("main".into()),
                    ..Default::default()
                },
            ] {
                let result = report(home, query).unwrap();
                assert_eq!(
                    (
                        result.totals.requests,
                        result.totals.input,
                        result.totals.cached,
                        result.totals.output
                    ),
                    (4, 370, 222, 37)
                );
                assert_eq!(
                    result.rows.iter().map(|r| r.totals.requests).sum::<usize>(),
                    4
                );
            }
            crate::rollout_log::read_stats(true);
            index(home, None, &Query::default(), |_, _| {}).unwrap();
            assert_eq!(crate::rollout_log::read_stats(false).bytes, 0);
        }
    }

    #[test]
    fn legacy_rounds_keep_empty_questions_partial_usage_and_unknown_requests_reconciled() {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path();
        super::super::context::confirm(home, Some("test-account")).unwrap();
        let catalog = Connection::open(home.join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,rollout_path TEXT,created_at INTEGER,updated_at INTEGER,thread_source TEXT,cwd TEXT,model TEXT,archived INTEGER DEFAULT 0);").unwrap();
        let main = home.join("main.jsonl");
        let child = home.join("child.jsonl");
        for (id, path, kind) in [("main", &main, "user"), ("child", &child, "subagent")] {
            catalog.execute("INSERT INTO threads(id,title,rollout_path,created_at,updated_at,thread_source) VALUES(?1,?1,?2,0,10,?3)",params![id,path.to_string_lossy(),kind]).unwrap();
        }
        let old = |at: &str, total: u64, last: u64| {
            json!({"type":"event_msg","timestamp":at,"payload":{"type":"token_count","info":{
            "total_token_usage":{"input_tokens":total,"cached_input_tokens":total/2,"output_tokens":total/10},
            "last_token_usage":{"input_tokens":last,"cached_input_tokens":last/2,"output_tokens":last/10}}}})
        };
        let records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            json!({"timestamp":"1970-01-01T00:00:00Z","type":"event_msg","payload":{"type":"task_started","turn_id":"one"}}),
            json!({"type":"turn_context","payload":{"turn_id":"one","model":"gpt-6.1-sol"}}),
            json!({"timestamp":"1970-01-01T00:00:00Z","type":"event_msg","payload":{"type":"user_message","message":"First question"}}),
            old("1970-01-01T00:00:01Z", 100, 100),
            old("1970-01-01T00:00:02Z", 300, 200),
            json!({"timestamp":"1970-01-01T00:00:02.100Z","type":"token_usage_record","payload":{"turn_id":"unseen","response_id":"unmapped","usage":{"input_tokens":50,"cached_input_tokens":0,"output_tokens":5}}}),
            json!({"type":"event_msg","payload":{"type":"turn_aborted","turn_id":"one"}}),
            json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"resume"}}),
            json!({"type":"turn_context","payload":{"turn_id":"resume","model":"gpt-6.1-sol"}}),
            json!({"type":"event_msg","payload":{"type":"user_message","message":"继续"}}),
            json!({"timestamp":"1970-01-01T00:00:03Z","type":"event_msg","payload":{"type":"task_complete","turn_id":"resume"}}),
            json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"two"}}),
            json!({"timestamp":"1970-01-01T00:00:03.500Z","type":"event_msg","payload":{"type":"user_message","message":"Question without recorded usage"}}),
            json!({"timestamp":"1970-01-01T00:00:04Z","type":"event_msg","payload":{"type":"task_complete","turn_id":"two"}}),
        ];
        let text = records.iter().map(|v| format!("{v}\n")).collect::<String>();
        std::fs::write(
            main.with_extension("jsonl.zst"),
            zstd::stream::encode_all(text.as_bytes(), 1).unwrap(),
        )
        .unwrap();
        let records = [
            json!({"type":"session_meta","payload":{"id":"child","thread_source":"subagent","parent_thread_id":"main"}}),
            json!({"type":"turn_context","payload":{"turn_id":"worker","model":"gpt-6-astra"}}),
            json!({"timestamp":"1970-01-01T00:00:02.200Z","type":"token_usage_record","payload":{"turn_id":"worker","response_id":"child-request","usage":{"input_tokens":900,"cached_input_tokens":450,"output_tokens":90}}}),
        ];
        std::fs::write(
            child,
            records.iter().map(|v| format!("{v}\n")).collect::<String>(),
        )
        .unwrap();
        let query = Query {
            from: Some(1500),
            to: Some(4500),
            timezone_minutes: Some(0),
            group: Some("chat".into()),
            ..Default::default()
        };
        index(home, None, &query, |_, _| {}).unwrap();
        let family = report(home, query.clone()).unwrap();
        assert_eq!(family.totals.input, 1150);
        assert_eq!(family.totals.cached, 550);
        assert_eq!(
            family
                .model_totals
                .iter()
                .map(|m| m.totals.input)
                .sum::<u64>(),
            1150
        );
        assert_eq!(
            family.rows[0]
                .model_totals
                .iter()
                .map(|m| m.totals.input)
                .sum::<u64>(),
            1150
        );
        assert_eq!(
            family.trend.len(),
            1,
            "all requests belong to one local natural day"
        );
        assert_eq!(
            family.trend[0]
                .model_totals
                .iter()
                .map(|m| m.totals.input)
                .sum::<u64>(),
            1150
        );
        assert_eq!(
            family.totals.unpriced_requests, 0,
            "missing-model usage remains counted and follows the explicit zero-price policy"
        );
        let own = report(
            home,
            Query {
                group: Some("round".into()),
                thread_id: Some("main".into()),
                source_thread_id: Some("main".into()),
                agent: Some("main".into()),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(own.totals.input, 250);
        assert_eq!(
            own.rows.iter().map(|r| r.totals.input).sum::<u64>(),
            own.totals.input
        );
        let first = own
            .rows
            .iter()
            .find(|r| r.label == "First question")
            .unwrap();
        assert_eq!(
            first.totals.input, 200,
            "legacy request inherits the same technical turn as conversation details"
        );
        assert!(first.partial);
        let empty = own
            .rows
            .iter()
            .find(|r| r.label == "Question without recorded usage")
            .unwrap();
        assert!(!empty.usage_recorded);
        let unknown = own.rows.iter().find(|r| r.round_number.is_none()).unwrap();
        assert_eq!(
            unknown.totals.input, 50,
            "unmapped requests stay in the reconciliation total"
        );
        let agents = report(
            home,
            Query {
                group: Some("agent".into()),
                agent: Some("subagent".into()),
                ..query
            },
        )
        .unwrap();
        assert_eq!(agents.totals.input, 900);
        assert_eq!(own.totals.input + agents.totals.input, family.totals.input);
    }

    #[test]
    fn chat_consumption_keeps_settled_usage_without_timing_and_excludes_inheritance() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("rollout-main.jsonl");
        let usage = |thread: &str, turn: &str, response: &str, input: u64, output: u64| serde_json::json!({"type":"token_usage_record","payload":{"thread_id":thread,"turn_id":turn,"response_id":response,"usage":{"input_tokens":input,"cached_input_tokens":input-10,"output_tokens":output,"reasoning_output_tokens":0}}});
        let records = vec![
            serde_json::json!({"type":"session_meta","payload":{"id":"main"}}),
            serde_json::json!({"type":"session_meta","payload":{"id":"parent"}}),
            usage("parent", "old", "parent-request", 9000, 9000),
            serde_json::json!({"type":"session_meta","payload":{"id":"main"}}),
            serde_json::json!({"type":"turn_context","payload":{"thread_id":"main","turn_id":"one","model":"gpt-6.1-sol"}}),
            usage("main", "one", "settled", 100, 10),
            usage("main", "one", "settled", 100, 10),
            usage("child", "one", "foreign", 5000, 5000),
            serde_json::json!({"type":"event_msg","payload":{"type":"turn_aborted","thread_id":"main","turn_id":"one"}}),
            serde_json::json!({"type":"turn_context","payload":{"thread_id":"main","turn_id":"two","model":"unpriced-model"}}),
            usage("main", "two", "current", 200, 20),
        ];
        std::fs::write(
            &path,
            records
                .into_iter()
                .map(|r| format!("{r}\n"))
                .collect::<String>(),
        )
        .unwrap();
        let db = Connection::open(dir.path().join("state_5.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE threads(id TEXT,rollout_path TEXT,title TEXT,cwd TEXT,model TEXT,archived INTEGER,created_at INTEGER,updated_at INTEGER);").unwrap();
        db.execute(
            "INSERT INTO threads VALUES('main',?1,'Main',NULL,NULL,0,1,2)",
            [path.to_string_lossy().as_ref()],
        )
        .unwrap();
        let mut data = metrics::read_own(dir.path(), "main").unwrap();
        attach_metrics(dir.path(), &mut data);
        let own = data.consumption.as_ref().unwrap();
        assert_eq!(own.totals.requests, 2);
        assert_eq!(own.totals.input, 300);
        assert_eq!(own.totals.output, 30);
        assert_eq!(own.totals.unpriced_requests, 1);
        assert!((own.totals.cost_usd - 0.000129).abs() < 1e-10);
        assert!(data
            .turns
            .iter()
            .flat_map(|t| &t.requests)
            .all(|r| !r.included));
        assert_eq!(
            data.turns
                .iter()
                .find(|t| t.turn_id == "one")
                .unwrap()
                .status,
            "interrupted"
        );
        assert_eq!(
            data.turns
                .iter()
                .find(|t| t.turn_id == "two")
                .unwrap()
                .status,
            "inProgress"
        );
        let before = serde_json::to_value(own).unwrap();
        crate::rollout_log::compress_fixture(&path);
        let mut compressed = metrics::read_own(dir.path(), "main").unwrap();
        attach_metrics(dir.path(), &mut compressed);
        assert_eq!(
            serde_json::to_value(compressed.consumption).unwrap(),
            before
        );
    }

    #[test]
    fn filters_trends_and_request_pages_share_the_same_usage() {
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test-account")).unwrap();
        let db = database(dir.path()).unwrap();
        for (id, title, project, parent) in [
            ("main", "Main chat", "p", None),
            ("child", "Worker", "p", Some("main")),
            ("other", "Other chat", "q", None),
        ] {
            db.execute(
                "INSERT INTO scoped_usage_threads VALUES(?1,'',?2,?3,?3,?4,NULL)",
                params![id, title, project, parent],
            )
            .unwrap();
        }
        for (id, response, at, model, tier) in [
            ("main", "one", 1000, "gpt-6.1-sol", "default"),
            ("child", "two", 3601000, "gpt-6.1-sol", "priority"),
            ("main", "three", 3602000, "gpt-5.4", "priority"),
            ("other", "four", 3603000, "gpt-6.1-sol", "default"),
            ("main", "later", 90000000, "gpt-6.1-sol", "priority"),
        ] {
            let entry = Entry {
                model: Some(model.into()),
                tier: Some(tier.into()),
                input: 100,
                cached: 90,
                output: 10,
                reasoning: Some(5),
                writes: Some(0),
            };
            db.execute(
                "INSERT INTO scoped_usage_requests VALUES(?1,?2,?3,?4)",
                params![id, response, at, serde_json::to_string(&entry).unwrap()],
            )
            .unwrap();
        }
        let query = Query {
            from: Some(0),
            to: Some(7200000),
            group: Some("model".into()),
            project_id: Some("p".into()),
            ..Default::default()
        };
        let result = report(dir.path(), query.clone()).unwrap();
        assert_eq!(result.rows.len(), 2);
        assert_eq!(result.totals.requests, 3);
        assert_eq!(result.totals.subagent_requests, 1);
        assert_eq!(result.totals.conversations, 1);
        let separated = report(
            dir.path(),
            Query {
                ranges: Some(vec![
                    Range {
                        from: 0,
                        to: Some(2000),
                    },
                    Range {
                        from: 3602000,
                        to: Some(3603000),
                    },
                ]),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(
            separated.totals.requests, 2,
            "unselected cycle gaps are excluded"
        );
        assert_eq!(separated.totals.subagent_requests, 0);
        assert_eq!(
            separated
                .trend
                .iter()
                .map(|p| p.totals.requests)
                .sum::<usize>(),
            2
        );
        let overlapping = report(
            dir.path(),
            Query {
                ranges: Some(vec![
                    Range {
                        from: 0,
                        to: Some(7200000),
                    },
                    Range {
                        from: 1000,
                        to: Some(7200000),
                    },
                ]),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(
            overlapping.totals.requests, 3,
            "overlapping selected intervals never duplicate requests"
        );
        assert!(Query {
            ranges: Some(vec![]),
            ..Default::default()
        }
        .validate()
        .is_err());
        assert_eq!(
            result
                .trend
                .iter()
                .map(|p| p.totals.requests)
                .sum::<usize>(),
            3
        );
        assert!(
            (result.trend.iter().map(|p| p.totals.cost_usd).sum::<f64>() - result.totals.cost_usd)
                .abs()
                < 1e-10
        );
        assert_eq!(
            result.projects.len(),
            2,
            "facets describe the range before filters"
        );
        let fast = report(
            dir.path(),
            Query {
                fast_only: Some(true),
                model: Some("gpt-6.1-sol".into()),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(fast.totals.requests, 1);
        assert_eq!(fast.totals.subagent_requests, 1);
        let main = report(
            dir.path(),
            Query {
                agent: Some("main".into()),
                search: Some("MAIN CHAT".into()),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(main.totals.requests, 2);
        assert_eq!(main.totals.subagent_requests, 0);
        let first = report(
            dir.path(),
            Query {
                group: Some("request".into()),
                limit: Some(1),
                ..query.clone()
            },
        )
        .unwrap();
        let next = report(
            dir.path(),
            Query {
                group: Some("request".into()),
                limit: Some(1),
                offset: Some(1),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(first.total_rows, 3);
        assert_eq!(first.rows.len(), 1);
        assert!(first.rows[0].at > next.rows[0].at);
        assert_eq!(
            first.totals.requests, 3,
            "pagination does not change the summary"
        );
        let agents = report(
            dir.path(),
            Query {
                group: Some("agent".into()),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(agents.rows.len(), 2);
        assert_eq!(agents.rows.iter().filter(|r| r.is_subagent).count(), 1);
        assert_eq!(
            report(
                dir.path(),
                Query {
                    source_thread_id: Some("child".into()),
                    ..query
                }
            )
            .unwrap()
            .totals
            .requests,
            1
        );
        assert!(Query {
            limit: Some(0),
            ..Default::default()
        }
        .validate()
        .is_err());
    }

    #[test]
    fn requests_survive_reopening_and_reports_recompute_the_selected_day() {
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test-account")).unwrap();
        let db = database(dir.path()).unwrap();
        db.execute(
            "INSERT INTO scoped_usage_threads VALUES('main','','Main','p','Project',NULL,NULL)",
            [],
        )
        .unwrap();
        let entry = serde_json::to_string(&Entry {
            model: Some("gpt-5.4".into()),
            tier: None,
            input: 100,
            cached: 90,
            output: 20,
            reasoning: Some(5),
            writes: None,
        })
        .unwrap();
        db.execute(
            "INSERT INTO scoped_usage_requests VALUES('main','one',1000,?1)",
            [&entry],
        )
        .unwrap();
        let query = Query {
            from: Some(0),
            to: Some(86400000),
            ..Default::default()
        };
        let first = report(dir.path(), query.clone()).unwrap();
        assert_eq!(first.totals.requests, 1);
        assert_eq!(db.query_row("SELECT count(*) FROM sqlite_master WHERE name='usage_reports'",[],|r|r.get::<_,i64>(0)).unwrap(),0);
        db.execute(
            "INSERT INTO scoped_usage_requests VALUES('main','tomorrow',86401000,?1)",
            [&entry],
        )
        .unwrap();
        drop(db);
        assert_eq!(
            report(dir.path(), query.clone()).unwrap().totals.requests,
            1
        );
        let db = database(dir.path()).unwrap();
        db.execute(
            "INSERT INTO scoped_usage_requests VALUES('main','two',2000,?1)",
            [&entry],
        )
        .unwrap();
        assert_eq!(
            report(dir.path(), query.clone()).unwrap().totals.requests,
            2
        );
        assert_ne!(
            report(dir.path(), query).unwrap().rows[0].label,
            "persisted report"
        );
    }
    #[test]
    fn current_names_replace_prompt_titles_and_invalidate_cached_reports_without_log_reads() {
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("title-test")).unwrap();
        let catalog = Connection::open(dir.path().join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,name TEXT,rollout_path TEXT,created_at INTEGER,updated_at INTEGER,thread_source TEXT);
          INSERT INTO threads VALUES('main','First user message','Actual chat title','missing.jsonl',1,2,'user');").unwrap();
        assert_eq!(
            candidates(dir.path(), &Query::default()).unwrap()[0].1,
            "Actual chat title"
        );
        let db = database(dir.path()).unwrap();
        db.execute("INSERT INTO scoped_usage_threads VALUES('main','','First user message','p','Project',NULL,NULL)", []).unwrap();
        let entry = Entry {
            model: Some("gpt-5.4".into()),
            tier: None,
            input: 100,
            cached: 90,
            output: 20,
            reasoning: Some(5),
            writes: None,
        };
        db.execute(
            "INSERT INTO scoped_usage_requests VALUES('main','one',1000,?1)",
            [serde_json::to_string(&entry).unwrap()],
        )
        .unwrap();
        let query = Query {
            group: Some("chat".into()),
            ..Default::default()
        };
        assert_eq!(
            report(dir.path(), query.clone()).unwrap().rows[0].label,
            "Actual chat title"
        );
        catalog
            .execute("UPDATE threads SET name='Renamed chat'", [])
            .unwrap();
        let renamed = report(dir.path(), query.clone()).unwrap();
        assert_eq!(renamed.rows[0].label, "Renamed chat");
        assert_eq!(renamed.totals.input, 100);
        catalog
            .execute("UPDATE threads SET name='   '", [])
            .unwrap();
        assert_eq!(
            report(dir.path(), query).unwrap().rows[0].label,
            "First user message"
        );
    }
    #[test]
    fn indexes_only_the_selected_period_until_all_is_requested() {
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test-account")).unwrap();
        let catalog = Connection::open(dir.path().join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,rollout_path TEXT,created_at INTEGER,updated_at INTEGER,thread_source TEXT);
          INSERT INTO threads VALUES('old','Old','missing-old.jsonl',1,2,'user');
          INSERT INTO threads VALUES('current','Current','missing-current.jsonl',100,150,'user');").unwrap();
        let selected = Query {
            from: Some(100000),
            to: Some(200000),
            ..Default::default()
        };
        index(dir.path(), None, &selected, |_, total| assert_eq!(total, 1)).unwrap();
        let db = database(dir.path()).unwrap();
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM scoped_usage_threads WHERE id='old'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0
        );
        index(dir.path(), None, &Query::default(), |_, total| {
            assert_eq!(total, 2)
        })
        .unwrap();
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM scoped_usage_threads WHERE id='old'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
    }
    #[test]
    fn incremental_parent_refresh_indexes_new_and_nested_workers() {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test-account")).unwrap();
        let catalog = Connection::open(dir.path().join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,rollout_path TEXT,model TEXT,cwd TEXT,archived INTEGER,created_at INTEGER,updated_at INTEGER,thread_source TEXT,source TEXT);").unwrap();
        let query = Query {
            thread_ids: Some(vec!["main".into()]),
            ..Default::default()
        };
        for (id, parent) in [
            ("main", None),
            ("child", Some("main")),
            ("leaf", Some("child")),
            ("other", None),
        ] {
            let path = dir.path().join(format!("{id}.jsonl"));
            let source = parent
                .map(|parent| json!({"subagent":{"thread_spawn":{"parent_thread_id":parent}}}));
            let records = [
                json!({"type":"session_meta","payload":{"id":id,"source":source,"thread_source":if parent.is_some(){"subagent"}else{"user"}}}),
                json!({"type":"turn_context","payload":{"turn_id":"own","model":"gpt-6.1-sol"}}),
                json!({"timestamp":"2026-10-23T01:00:00Z","type":"token_usage_record","payload":{"thread_id":id,"turn_id":"own","response_id":"request","usage":{"input_tokens":100,"cached_input_tokens":90,"output_tokens":10,"reasoning_output_tokens":5,"input_tokens_details":{"cache_write_tokens":0}}}}),
            ];
            std::fs::write(
                &path,
                records.iter().map(|r| format!("{r}\n")).collect::<String>(),
            )
            .unwrap();
            catalog
                .execute(
                    "INSERT INTO threads VALUES(?1,?1,?2,'gpt-6.1-sol','',0,1,2,?3,?4)",
                    params![
                        id,
                        path.to_string_lossy(),
                        if parent.is_some() { "subagent" } else { "user" },
                        source.map(|v| v.to_string())
                    ],
                )
                .unwrap();
            if id == "main" {
                index(dir.path(), None, &query, |_, _| {}).unwrap();
                assert_eq!(
                    report(dir.path(), Query::default())
                        .unwrap()
                        .totals
                        .requests,
                    1
                );
            }
        }
        index(dir.path(), None, &query, |_, total| assert_eq!(total, 3)).unwrap();
        let value = report(
            dir.path(),
            Query {
                group: Some("chat".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(value.rows.len(), 1);
        assert_eq!(value.rows[0].thread_id.as_deref(), Some("main"));
        assert_eq!(value.totals.requests, 3);
        assert_eq!(value.totals.subagent_requests, 2);
        index(dir.path(), None, &query, |_, _| {}).unwrap();
        assert_eq!(
            report(dir.path(), Query::default())
                .unwrap()
                .totals
                .requests,
            3,
            "unchanged family refresh never duplicates usage"
        );
        let leaf = candidates(
            dir.path(),
            &Query {
                thread_ids: Some(vec!["leaf".into()]),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            leaf.iter().map(|t| t.0.as_str()).collect::<Vec<_>>(),
            vec!["leaf"],
            "child changes do not scan ancestors or siblings"
        );
    }

    #[test]
    fn indexes_compressed_own_usage_and_refreshes_replacements() {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test-account")).unwrap();
        let catalog = Connection::open(dir.path().join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,rollout_path TEXT,model TEXT,cwd TEXT,archived INTEGER,created_at INTEGER,updated_at INTEGER,thread_source TEXT);").unwrap();
        let path = dir.path().join("main.jsonl");
        let records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            json!({"type":"session_meta","payload":{"id":"ancestor"}}),
            json!({"timestamp":"2026-10-23T00:00:00Z","type":"token_usage_record","payload":{"thread_id":"ancestor","turn_id":"old","response_id":"inherited","usage":{"input_tokens":99999,"cached_input_tokens":0,"output_tokens":99999}}}),
            json!({"type":"session_meta","payload":{"id":"main"}}),
            json!({"type":"turn_context","payload":{"turn_id":"own","model":"gpt-6.1-sol"}}),
            json!({"timestamp":"2026-10-23T01:00:00Z","type":"token_usage_record","payload":{"thread_id":"main","turn_id":"own","response_id":"own-response","usage":{"input_tokens":100,"cached_input_tokens":90,"output_tokens":10,"reasoning_output_tokens":5,"input_tokens_details":{"cache_write_tokens":0}}}}),
            json!({"type":"event_msg","payload":{"type":"turn_aborted","turn_id":"own"}}),
        ];
        let bytes = records
            .iter()
            .map(|r| format!("{r}\n"))
            .collect::<String>()
            .into_bytes();
        let compressed = path.with_extension("jsonl.zst");
        std::fs::write(
            &compressed,
            zstd::stream::encode_all(bytes.as_slice(), 1).unwrap(),
        )
        .unwrap();
        catalog
            .execute(
                "INSERT INTO threads VALUES('main','Main',?1,'gpt-6.1-sol','C:/p',0,1,2,'user')",
                [path.to_string_lossy().as_ref()],
            )
            .unwrap();
        index(dir.path(), None, &Query::default(), |_, _| {}).unwrap();
        let first = report(dir.path(), Query::default()).unwrap();
        assert_eq!(first.totals.requests, 1, "{:?}", first.warnings);
        assert_eq!(first.totals.input, 100);
        assert_eq!(first.undated_requests, 0);
        index(dir.path(), None, &Query::default(), |_, _| {}).unwrap();
        assert_eq!(
            report(dir.path(), Query::default())
                .unwrap()
                .totals
                .requests,
            1
        );
        let mut replaced = records;
        replaced[5]["payload"]["usage"]["output_tokens"] = json!(20);
        let bytes = replaced
            .iter()
            .map(|r| format!("{r}\n"))
            .collect::<String>()
            .into_bytes();
        std::fs::write(
            &compressed,
            zstd::stream::encode_all(bytes.as_slice(), 1).unwrap(),
        )
        .unwrap();
        index(dir.path(), None, &Query::default(), |_, _| {}).unwrap();
        assert_eq!(
            report(dir.path(), Query::default()).unwrap().totals.output,
            20
        );
    }

    #[test]
    #[ignore = "indexes local usage on demand and records a read-only external quota snapshot"]
    fn live_usage_index_and_quota_snapshot() {
        let home = crate::source::codex_home().unwrap();
        let thread = std::env::var("CODEX_PANE_VERIFY_THREAD").unwrap();
        let limits = crate::source::read_live_rate_limits(Some(&thread)).unwrap();
        assert!(limits.reset_credits.is_some());
        super::super::context::confirm(&home, limits.account_id.as_deref()).unwrap();
        super::super::ledger::record(&home, &limits).unwrap();
        let snapshot = crate::source::scan().unwrap();
        let history = super::super::ledger::history(&home).unwrap();
        let from = history
            .cycles
            .iter()
            .filter(|c| c.ended_at.is_none())
            .map(|c| c.started_at.unwrap_or(c.observed_start))
            .min()
            .unwrap();
        let query = Query {
            from: Some(from),
            ..Default::default()
        };
        for pass in 1..=2 {
            let started = std::time::Instant::now();
            index(&home, Some(&snapshot), &query, |done, total| {
                if done % 100 == 0 || done == total {
                    println!("pass={pass} progress={done}/{total}");
                }
            })
            .unwrap();
            let value = report(&home, query.clone()).unwrap();
            println!("pass={pass} ms={} requests={} conversations={} usd={:.4} unpriced={} warnings={} undated={}",started.elapsed().as_millis(),value.totals.requests,value.totals.conversations,value.totals.cost_usd,value.totals.unpriced_requests,value.warnings.len(),value.undated_requests);
            assert!(value.totals.requests > 0);
        }
    }
    #[test]
    fn question_rounds_are_lazy_cached_filtered_and_refreshed_after_compressed_log_changes() {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test-account")).unwrap();
        let catalog = Connection::open(dir.path().join("state_5.sqlite")).unwrap();
        catalog.execute_batch("CREATE TABLE threads(id TEXT,title TEXT,rollout_path TEXT,created_at INTEGER,updated_at INTEGER,thread_source TEXT,cwd TEXT,model TEXT,archived INTEGER DEFAULT 0);").unwrap();
        let path = dir.path().join("main.jsonl");
        catalog
            .execute(
                "INSERT INTO threads(id,title,rollout_path,created_at,updated_at,thread_source) VALUES('main','Main title',?1,0,10,'user')",
                [path.to_string_lossy().as_ref()],
            )
            .unwrap();
        let mut records = vec![
            json!({"type":"session_meta","payload":{"id":"main"}}),
            json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"one"}}),
            json!({"timestamp":"1970-01-01T00:00:00Z","type":"event_msg","payload":{"type":"user_message","message":"First question"}}),
            json!({"type":"token_usage_record","payload":{"turn_id":"one","response_id":"a"}}),
            json!({"type":"event_msg","payload":{"type":"turn_aborted","turn_id":"one"}}),
            json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"resume"}}),
            json!({"type":"event_msg","payload":{"type":"user_message","message":"Continue"}}),
            json!({"type":"token_usage_record","payload":{"turn_id":"resume","response_id":"b"}}),
            json!({"timestamp":"1970-01-01T00:00:03Z","type":"event_msg","payload":{"type":"task_complete","turn_id":"resume"}}),
            json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"two"}}),
            json!({"timestamp":"1970-01-01T00:00:03.500Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"text":"Second question"}]}}),
            json!({"type":"token_usage_record","payload":{"turn_id":"two","response_id":"c"}}),
            json!({"type":"event_msg","payload":{"type":"turn_aborted","turn_id":"two"}}),
        ];
        let write_log = |records: &[serde_json::Value]| {
            let text = records.iter().map(|v| format!("{v}\n")).collect::<String>();
            std::fs::write(
                path.with_extension("jsonl.zst"),
                zstd::stream::encode_all(text.as_bytes(), 1).unwrap(),
            )
            .unwrap();
        };
        write_log(&records);
        let db = database(dir.path()).unwrap();
        for (id, title, parent) in [
            ("main", "Main title", None),
            ("child", "Worker title", Some("main")),
        ] {
            db.execute(
                "INSERT INTO scoped_usage_threads VALUES(?1,'',?2,'p','Project',?3,NULL)",
                params![id, title, parent],
            )
            .unwrap();
        }
        for (id, response, at, input, tier) in [
            ("main", "a", 1000, 100, "default"),
            ("main", "b", 2000, 200, "priority"),
            ("main", "c", 4000, 300, "default"),
            ("child", "child", 2000, 900, "default"),
        ] {
            let entry = Entry {
                model: Some("gpt-6.1-sol".into()),
                tier: Some(tier.into()),
                input,
                cached: input / 2,
                output: input / 10,
                reasoning: Some(input / 20),
                writes: Some(0),
            };
            db.execute(
                "INSERT INTO scoped_usage_requests VALUES(?1,?2,?3,?4)",
                params![id, response, at, serde_json::to_string(&entry).unwrap()],
            )
            .unwrap();
        }
        let selection = Query {
            from: Some(0),
            to: Some(5000),
            group: Some("chat".into()),
            ..Default::default()
        };
        let chats = report(dir.path(), selection.clone()).unwrap();
        assert_eq!(chats.rows.len(), 1);
        assert!(chats.rows.iter().any(|r| r.label == "Main title"
            && r.totals.input == 1500
            && r.totals.subagent_requests == 1));
        assert_eq!(
            db.query_row("SELECT count(*) FROM sqlite_master WHERE name='usage_round_details'", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0,
            "chat grouping only reads the existing usage cache"
        );
        let query = Query {
            group: Some("round".into()),
            source_thread_id: Some("main".into()),
            ..selection
        };
        let details = report(dir.path(), query.clone()).unwrap();
        assert_eq!(details.rows.len(), 2);
        assert_eq!(details.rows[0].round_number, Some(2));
        assert_eq!(details.rows[0].label, "Second question");
        assert_eq!(details.rows[0].status.as_deref(), Some("interrupted"));
        assert_eq!(details.rows[1].label, "First question");
        assert_eq!(
            details.rows[1].totals.input, 300,
            "interrupted and resumed internal turns are one question round"
        );
        assert_eq!(details.rows[1].completed_at, Some(3000));
        assert_eq!(details.totals.input, 600);
        assert_eq!(details.totals.subagent_requests, 0);
        assert_eq!(
            details
                .rows
                .iter()
                .map(|r| r.totals.requests)
                .sum::<usize>(),
            3
        );
        let selected = report(
            dir.path(),
            Query {
                ranges: Some(vec![
                    Range {
                        from: 0,
                        to: Some(1500),
                    },
                    Range {
                        from: 3500,
                        to: Some(5000),
                    },
                ]),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(
            selected.totals.input, 400,
            "unselected intervals never leak into round totals"
        );
        let fast = report(
            dir.path(),
            Query {
                fast_only: Some(true),
                ..query.clone()
            },
        )
        .unwrap();
        assert_eq!(
            fast.rows.len(),
            2,
            "a question with no matching filtered usage remains visible"
        );
        assert_eq!(fast.rows[1].round_number, Some(1));
        assert_eq!(fast.totals.input, 200);
        drop(db);
        assert_eq!(
            rounds::read(dir.path(), "main").unwrap().0.rounds[0].prompt,
            "First question",
            "question boundaries are reconstructed on demand without a persisted prompt cache"
        );
        records[2]["payload"]["message"] = json!("Changed question after compression");
        write_log(&records);
        let updated = report(dir.path(), query).unwrap();
        assert_eq!(
            updated.rows[1].label, "Changed question after compression",
            "boundary changes invalidate cached reports even when token usage is unchanged"
        );
        assert_eq!(updated.totals.input, 600);
        assert!(Query {
            group: Some("round".into()),
            ..Default::default()
        }
        .validate()
        .is_err());
    }

    #[test]
    fn chat_families_and_all_other_groups_share_the_same_role_totals() {
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test-account")).unwrap();
        let db = database(dir.path()).unwrap();
        for (id, title, parent, model) in [
            ("main", "Main title", None, "gpt-6.1-sol"),
            ("worker", "Worker title", Some("main"), "gpt-6.1-sol"),
            ("leaf", "Nested worker", Some("worker"), "unpriced-model"),
            ("other", "Other chat", None, "gpt-6.1-sol"),
            ("orphan", "Unknown parent", Some("missing"), "gpt-6.1-sol"),
        ] {
            db.execute(
                "INSERT INTO scoped_usage_threads VALUES(?1,'',?2,'p','Project',?3,NULL)",
                params![id, title, parent],
            )
            .unwrap();
            let entry = Entry {
                model: Some(model.into()),
                tier: Some("default".into()),
                input: 100000,
                cached: 90000,
                output: 1000,
                reasoning: Some(500),
                writes: Some(0),
            };
            db.execute(
                "INSERT INTO scoped_usage_requests VALUES(?1,'request',1000,?2)",
                params![id, serde_json::to_string(&entry).unwrap()],
            )
            .unwrap();
        }
        for group in ["chat", "model", "project", "day"] {
            let value = report(
                dir.path(),
                Query {
                    group: Some(group.into()),
                    ..Default::default()
                },
            )
            .unwrap();
            assert_eq!(value.totals.requests, 5);
            assert_eq!(value.totals.subagent_requests, 3);
            assert_eq!(value.totals.unpriced_requests, 1);
            assert_eq!(value.totals.subagent_unpriced_requests, 1);
            assert_eq!(
                value.rows.iter().map(|r| r.totals.input).sum::<u64>(),
                500000
            );
            assert_eq!(
                value.rows.iter().map(|r| r.totals.requests).sum::<usize>(),
                5
            );
            assert!(
                (value.totals.main_usd + value.totals.subagent_usd - value.totals.cost_usd).abs()
                    < 1e-9
            );
            assert!(
                (value.rows.iter().map(|r| r.totals.main_usd).sum::<f64>() - value.totals.main_usd)
                    .abs()
                    < 1e-9
            );
            assert!(
                (value
                    .rows
                    .iter()
                    .map(|r| r.totals.subagent_usd)
                    .sum::<f64>()
                    - value.totals.subagent_usd)
                    .abs()
                    < 1e-9
            );
            if group == "chat" {
                assert_eq!(
                    value.rows.len(),
                    3,
                    "known subagents never appear beside their parent"
                );
                let family = value.rows.iter().find(|r| r.key == "main").unwrap();
                assert_eq!(family.label, "Main title");
                assert_eq!(family.thread_id.as_deref(), Some("main"));
                assert_eq!(family.totals.requests, 3);
                assert_eq!(family.totals.subagent_requests, 2);
                assert!(!family.is_subagent);
                assert!(
                    value
                        .rows
                        .iter()
                        .any(|r| r.key == "orphan" && r.is_subagent),
                    "unresolved parents do not discard cached usage"
                );
            }
        }
        let children = report(
            dir.path(),
            Query {
                group: Some("agent".into()),
                thread_id: Some("main".into()),
                agent: Some("subagent".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            children.rows.len(),
            2,
            "nested subagents are each listed once with their own cost"
        );
        assert!(children
            .rows
            .iter()
            .any(|r| r.label == "Worker title" && r.totals.requests == 1));
        assert!(children
            .rows
            .iter()
            .any(|r| r.label == "Nested worker" && r.totals.unpriced_requests == 1));
        assert_eq!(children.totals.requests, 2);
        let own = report(
            dir.path(),
            Query {
                group: Some("chat".into()),
                thread_id: Some("main".into()),
                agent: Some("main".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(own.totals.requests, 1);
        assert_eq!(own.totals.subagent_requests, 0);
        let selected = report(
            dir.path(),
            Query {
                group: Some("chat".into()),
                search: Some("Nested worker".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(selected.rows.len(), 1);
        assert_eq!(selected.rows[0].label, "Main title");
        assert_eq!(selected.totals.requests, 1);
        assert_eq!(
            db.query_row("SELECT count(*) FROM sqlite_master WHERE name='usage_round_details'", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0,
            "these summaries never parse round logs"
        );
    }

    #[test]
    fn groups_settled_interrupted_requests_and_children_once() {
        let dir = tempfile::tempdir().unwrap();
        super::super::context::confirm(dir.path(), Some("test-account")).unwrap();
        let db = database(dir.path()).unwrap();
        for (id, parent) in [("main", None), ("child", Some("main"))] {
            db.execute(
                "INSERT INTO scoped_usage_threads VALUES(?1,'','Chat','p','Project',?2,NULL)",
                params![id, parent],
            )
            .unwrap();
            let entry = Entry {
                model: Some("gpt-6.1-sol".into()),
                tier: Some("default".into()),
                input: 100000,
                cached: 90000,
                output: 1000,
                reasoning: Some(500),
                writes: Some(0),
            };
            db.execute(
                "INSERT INTO scoped_usage_requests VALUES(?1,'r',0,?2)",
                params![id, serde_json::to_string(&entry).unwrap()],
            )
            .unwrap();
        }
        let result = report(
            dir.path(),
            Query {
                group: Some("chat".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(result.rows.len(), 1);
        assert_eq!(result.rows[0].thread_id.as_deref(), Some("main"));
        assert_eq!(result.rows[0].totals.requests, 2);
        assert_eq!(result.totals.requests, 2);
        assert_eq!(result.totals.conversations, 1);
        assert_eq!(result.totals.subagent_requests, 1);
        assert!((result.totals.cost_usd - 0.078).abs() < 1e-9);
        let filtered = report(
            dir.path(),
            Query {
                from: Some(1),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(filtered.totals.requests, 0);
        let project = report(
            dir.path(),
            Query {
                group: Some("project".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(project.rows[0].label, "Project");
    }
}
