use super::ChatMetrics;
use crate::usage::{costs::Charges, pricing};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex, OnceLock,
    },
};

pub(crate) const PAGE_SIZE: usize = 50;

pub(crate) fn read_turn(
    home: &Path,
    id: &str,
    turn_id: &str,
) -> Result<Option<super::Turn>, String> {
    read(home, id, 0, None)?;
    let slot = slot(home, id)?;
    let saved = slot.lock().map_err(|_| "详情缓存锁已损坏")?;
    Ok(saved
        .as_ref()
        .and_then(|entry| entry.data.turns.iter().find(|turn| turn.turn_id == turn_id))
        .cloned())
}

pub(crate) fn read_summary(home: &Path, id: &str) -> Result<ChatMetrics, String> {
    let mut data = read(home,id,0,None)?;
    if let Some(entry)=slot(home,id)?.lock().map_err(|_|"详情缓存锁已损坏")?.as_ref(){data.summary=entry.all_summary.clone();}
    data.turns
        .retain(|turn| Some(&turn.turn_id) == data.latest_turn_id.as_ref());
    data.subagents.clear();
    Ok(data)
}
#[derive(serde::Serialize,serde::Deserialize)]
struct Entry {
    all_summary: super::Summary,
    signature: String,
    context: String,
    revision: String,
    data: ChatMetrics,
    charges: Charges,
    prices: Option<(pricing::Dependencies, String)>,
}
impl Entry {
    fn estimated_bytes(&self)->usize {
        // Reserve conservatively for map buckets, spare capacities and owned strings.
        serde_json::to_vec(&(&self.data,&self.charges)).map_or(usize::MAX,|v|v.len().saturating_mul(4).saturating_add(std::mem::size_of::<Self>()))
    }
    fn new(home: &Path, signature: String, context: String, data: ChatMetrics, charges: Charges,all_summary:super::Summary) -> Self {
        static REVISION: AtomicU64 = AtomicU64::new(1);
        let mut entry = Self { signature, context, revision: REVISION.fetch_add(1, Ordering::Relaxed).to_string(),
            data, charges, prices: None,all_summary };
        entry.reprice(home);
        entry
    }
    fn reprice(&mut self, home: &Path) {
        let book = pricing::book(home);
        if let Some((deps, stamp)) = &self.prices {
            if deps.stamp(&book) == *stamp { deps.check_missing(home); return; }
        }
        let deps = self.charges.apply(&mut self.data, &book);
        deps.check_missing(home);
        self.prices = Some((deps.clone(), deps.stamp(&book)));
    }
}
type Slot = Arc<Mutex<Option<Entry>>>;
type Slots = Vec<(std::path::PathBuf, String, Slot,usize)>;
fn slots() -> &'static Mutex<Slots> {
    static CACHE: OnceLock<Mutex<Slots>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}
fn context(home: &Path) -> Result<String, String> {
    Ok(format!(
        "{:?}|{:?}|{:?}|{:?}",
        home.canonicalize().map_err(|e| e.to_string())?,
        crate::usage::context::identity(home).ok(),
        std::fs::metadata(home.join("auth.json"))
            .ok()
            .map(|m| (m.len(), m.modified().ok())),
        std::fs::metadata(home.join("state_5.sqlite"))
            .ok()
            .and_then(|m| m.created().ok())
    ))
}
fn slot(home: &Path, id: &str) -> Result<Slot, String> {
    let mut slots = slots().lock().map_err(|_| "详情缓存锁已损坏")?;
    if let Some(i) = slots.iter().position(|(h, old, _,_)| h == home && old == id) {
        let row = slots.remove(i);
        let result = row.2.clone();
        slots.push(row);
        return Ok(result);
    }
    let result = Arc::new(Mutex::new(None));
    slots.push((home.into(), id.into(), result.clone(),0));
    let summary = id.starts_with("summary:");
    let limit = if summary { 32 } else { 4 };
    if let Some((index, _)) = slots.iter().enumerate().rev()
        .filter(|(_, (h, id, _,_))| h==home && id.starts_with("summary:") == summary).nth(limit) {
        slots.remove(index);
    }
    Ok(result)
}
fn trim_budget(home:&Path,id:&str,bytes:usize)->Result<(),String>{
    const BUDGET:usize=32*1024*1024;
    let mut slots=slots().lock().map_err(|_|"详情缓存锁已损坏")?;
    if let Some(row)=slots.iter_mut().find(|(h,key,_,_)|h==home&&key==id){row.3=bytes;}
    while slots.iter().filter(|(h,_,_,_)|h==home).map(|row|row.3).fold(0usize,usize::saturating_add)>BUDGET {
        if let Some(index)=slots.iter().position(|(h,_,_,_)|h==home){slots.remove(index);}else{break;}
    } Ok(())
}
pub(crate) fn strip(data: &mut ChatMetrics) {
    for turn in &mut data.turns {
        turn.metrics.activity_count = turn.activities.len();
        turn.requests = Vec::new();
        turn.activities = Vec::new();
    }
    data.usage_batches.clear();
}
fn project(mut data: ChatMetrics) -> ChatMetrics {
    strip(&mut data);
    let latest = data.latest_turn_id.clone();
    data.turns.sort_by_key(|t| {
        (
            std::cmp::Reverse(t.started_at),
            Some(&t.turn_id) != latest.as_ref(),
        )
    });
    data
}
fn page(entry: &Entry, offset: usize) -> ChatMetrics {
    // The cache contains summaries only; cloning a page never copies request/activity bodies.
    let source = &entry.data;
    ChatMetrics {
        latest_request: source.latest_request.clone(),
        thread_id: source.thread_id.clone(),
        title: source.title.clone(),
        cwd: source.cwd.clone(),
        model: source.model.clone(),
        effort: source.effort.clone(),
        archived: source.archived,
        created_at: source.created_at,
        updated_at: source.updated_at,
        last_activity_at: source.last_activity_at,
        as_of: source.as_of,
        complete: source.complete,
        warnings: source.warnings.clone(),
        latest_turn_id: source.latest_turn_id.clone(),
        summary: source.summary.clone(),
        turns: source
            .turns
            .iter()
            .skip(offset)
            .take(PAGE_SIZE)
            .cloned()
            .collect(),
        tools: source.tools.clone(),
        subagents: source.subagents.clone(),
        consumption: source.consumption.clone(),
        recent_speed: None,
        detail_revision: Some(entry.revision.clone()),
        turn_offset: Some(offset),
        turn_total: Some(source.turns.len()),
        parent_thread_id: source.parent_thread_id.clone(),
        usage_batches: vec![],
        usage_complete: source.usage_complete,
    }
}
fn signature(home: &Path, id: &str, context: &str) -> Result<String, String> {
    Ok(format!("{context}|{}",crate::storage::results::chat_basis(home,id)?))
}
pub(crate) fn invalidate(home:&Path,id:&str){
    if let Ok(mut rows)=slots().lock(){rows.retain(|(h,key,_,_)|h!=home||(key!=id&&key!=&format!("summary:{id}")));}
}
pub(crate) fn read(
    home: &Path,
    id: &str,
    offset: usize,
    revision: Option<&str>,
) -> Result<ChatMetrics, String> {
    if offset % PAGE_SIZE != 0 {
        return Err("详情分页位置无效".into());
    }
    if revision
        .is_some_and(|v| v.is_empty() || v.len() > 32 || !v.bytes().all(|c| c.is_ascii_digit()))
    {
        return Err("详情快照 ID 无效".into());
    }
    let context = context(home)?;
    let usage_identity=crate::usage::context::identity(home).ok();
    let slot = slot(home, id)?;
    let mut saved = slot.lock().map_err(|_| "详情缓存锁已损坏")?;
    if let Some(revision) = revision {
        let entry = saved
            .as_mut()
            .filter(|e| e.revision == revision && e.context == context)
            .ok_or("详情快照已失效，请重新打开详情")?;
        if offset >= entry.data.turns.len() && offset != 0 {
            return Err("详情分页超出范围".into());
        }
        entry.reprice(home);
        return Ok(page(entry, offset));
    }
    let signature = signature(home, id, &context)?;
    let basis=crate::storage::results::chat_basis(home,id)?;
    if saved.as_ref().is_none_or(|e|e.signature!=signature) {
        if let Some(mut entry)=crate::storage::results::get::<Entry>(home,"chat",id,&basis) {
            entry.context=context.clone();entry.signature=signature.clone();entry.revision=crate::usage::now().to_string();
            let bytes=entry.estimated_bytes();
            *saved=Some(entry);
            trim_budget(home,id,bytes)?;
        }
    }
    if saved.as_ref().is_none_or(|e| e.signature != signature) {
        let _permit=crate::usage::live_memory::Permit::acquire()?;
        let mut data = super::read_at(home, id, true)?;
        if context != self::context(home)? {
            return Err("账号或日志来源已切换，请重新打开详情".into());
        }
        if data.usage_batches.is_empty() {
            data.usage_batches = data
                .turns
                .iter()
                .map(|t| (t.model.clone(), t.service_tier.clone(), t.requests.clone()))
                .collect();
        }
        if let Some(identity)=usage_identity.as_deref() {
            let _ = crate::usage::costs::reuse_current(home, &data,identity);
        }
        let charges = Charges::own(&data);
        let complete=data.usage_complete;
        let requests=data.turns.iter().flat_map(|t|t.requests.iter().cloned()).collect::<Vec<_>>();
        let mut all_summary=super::summarize(&requests);
        all_summary.turn_count=data.summary.turn_count;all_summary.completed_turn_count=data.summary.completed_turn_count;
        let entry=Entry::new(home, signature, context.clone(), project(data), charges,all_summary);
        if complete && basis==crate::storage::results::chat_basis(home,id)? {
            if let Some(identity)=usage_identity.as_deref(){let _=crate::storage::results::put(home,"chat",id,&basis,&entry,identity);}
        }
        let bytes=entry.estimated_bytes();
        *saved = Some(entry);
        trim_budget(home,id,bytes)?;
    }
    let entry = saved.as_mut().unwrap();
    if context!=self::context(home)?{return Err("账号或日志来源已切换，请重新打开详情".into());}
    let (_,header)=super::catalog(home,id)?;
    entry.data.title=header.title;
    entry.reprice(home);
    if offset >= entry.data.turns.len() && offset != 0 {
        return Err("详情分页超出范围".into());
    }
    Ok(page(entry, offset))
}

#[cfg(test)]
mod tests;
