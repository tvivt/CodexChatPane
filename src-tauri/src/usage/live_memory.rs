use std::{
    collections::{HashMap, VecDeque},
    path::Path,
    sync::{Arc, Condvar, Mutex, OnceLock},
};

pub(crate) const MAX_CONCURRENT_CHAT_PARSES: usize = 3;
const TOTALS: usize = 4 * 1024 * 1024;
const CURSORS: usize = 32 * 1024 * 1024;
const SINGLE: usize = 16 * 1024 * 1024;
#[derive(Default)]
struct BytesCache {
    rows: VecDeque<(String, Arc<Vec<u8>>)>,
    bytes: usize,
}
impl BytesCache {
    fn get(&mut self, key: &str) -> Option<Arc<Vec<u8>>> {
        let index = self.rows.iter().position(|r| r.0 == key)?;
        let row = self.rows.remove(index)?;
        let result = row.1.clone();
        self.rows.push_back(row);
        Some(result)
    }
    fn put(&mut self, key: String, body: Vec<u8>, budget: usize, single: usize) {
        if let Some(index) = self.rows.iter().position(|r| r.0 == key) {
            let (key, old) = self.rows.remove(index).unwrap();
            self.bytes -= old.capacity() + key.capacity();
        }
        let size = body.capacity() + key.capacity();
        if size > single || size > budget {
            return;
        }
        while self.bytes + size > budget {
            if let Some((key, body)) = self.rows.pop_front() {
                self.bytes -= key.capacity() + body.capacity();
            } else {
                break;
            }
        }
        self.bytes += size;
        self.rows.push_back((key, Arc::new(body)));
    }
}
fn totals() -> &'static Mutex<BytesCache> {
    static CACHE: OnceLock<Mutex<BytesCache>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}
fn cursors() -> &'static Mutex<BytesCache> {
    static CACHE: OnceLock<Mutex<BytesCache>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}
pub(crate) fn totals_get(key: &str) -> Option<Arc<Vec<u8>>> {
    totals().lock().ok()?.get(key)
}
pub(crate) fn totals_put(key: String, body: Vec<u8>) {
    if let Ok(mut cache) = totals().lock() {
        cache.put(key, body, TOTALS, TOTALS);
    }
}
pub(crate) fn cursor_get(key: &str) -> Option<Arc<Vec<u8>>> {
    cursors().lock().ok()?.get(key)
}
// Store compact bytes in RAM so the retained payload budget measures real allocated capacity.
pub(crate) fn cursor_put(key: String, body: Vec<u8>) {
    if let Ok(mut cache) = cursors().lock() {
        cache.put(key, body, CURSORS, SINGLE);
    }
}
pub(crate) fn clear(home: &Path) {
    let home = home.canonicalize().unwrap_or_else(|_| home.into());
    let marker = format!("|{}|", home.display());
    for cache in [totals(), cursors()] {
        if let Ok(mut cache) = cache.lock() {
            cache.rows.retain(|(key, _)| !key.contains(&marker));
            cache.bytes = cache
                .rows
                .iter()
                .map(|(key, body)| key.capacity() + body.capacity())
                .sum();
        }
    }
}
pub(crate) fn context(home: &Path) -> Result<String, String> {
    let source = std::fs::metadata(home.join("state_5.sqlite"))
        .ok()
        .and_then(|m| m.created().ok());
    Ok(format!(
        "{}|{source:?}|{}",
        home.canonicalize().map_err(|e| e.to_string())?.display(),
        super::context::cache_identity(home)?
    ))
}
thread_local! {static DEPTH:std::cell::Cell<usize>=const {std::cell::Cell::new(0)};}
pub(crate) struct Permit;
fn gate() -> &'static (Mutex<usize>, Condvar) {
    static GATE: OnceLock<(Mutex<usize>, Condvar)> = OnceLock::new();
    GATE.get_or_init(Default::default)
}
impl Permit {
    pub(crate) fn acquire() -> Result<Self, String> {
        if DEPTH.with(|n|n.get()>0){DEPTH.with(|n|n.set(n.get()+1));return Ok(Self);}
        let (lock, ready) = gate();
        let mut n = lock.lock().map_err(|_| "解析队列锁已损坏")?;
        while *n >= MAX_CONCURRENT_CHAT_PARSES {
            n = ready.wait(n).map_err(|_| "解析队列锁已损坏")?;
        }
        *n += 1;
        DEPTH.with(|n|n.set(1));
        Ok(Self)
    }
}
impl Drop for Permit {
    fn drop(&mut self) {
        if DEPTH.with(|n|{n.set(n.get().saturating_sub(1));n.get()>0}){return;}
        let (lock, ready) = gate();
        if let Ok(mut n) = lock.lock() {
            *n = n.saturating_sub(1);
            ready.notify_one();
        }
    }
}
type Parsed = (crate::metrics::ChatMetrics, super::costs::rounds::Details);
pub(crate) fn run(
    key: String,
    work: impl FnOnce() -> Result<Parsed, String>,
) -> Result<Arc<Parsed>, String> {
    type Job = Arc<OnceLock<Result<Arc<Parsed>, String>>>;
    static JOBS: OnceLock<Mutex<HashMap<String, Job>>> = OnceLock::new();
    let jobs = JOBS.get_or_init(Default::default);
    let job = jobs
        .lock()
        .map_err(|_| "解析任务锁已损坏")?
        .entry(key.clone())
        .or_default()
        .clone();
    let result = job
        .get_or_init(|| {
            let _permit = Permit::acquire()?;
            work().map(Arc::new)
        })
        .clone();
    let mut jobs = jobs.lock().map_err(|_| "解析任务锁已损坏")?;
    if jobs.get(&key).is_some_and(|old| Arc::ptr_eq(old, &job)) {
        jobs.remove(&key);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn byte_budget_evicts_oldest_and_rejects_oversized() {
        let mut cache = BytesCache::default();
        cache.put("a".into(), vec![0; 10], 24, 20);
        cache.put("b".into(), vec![0; 10], 24, 20);
        assert!(cache.get("a").is_some());
        cache.put("c".into(), vec![0; 10], 24, 20);
        assert!(cache.get("b").is_none());
        assert!(cache.bytes <= 24);
        cache.put("huge".into(), vec![0; 30], 24, 20);
        assert!(cache.get("huge").is_none());
    }
    #[test]
    fn parser_gate_never_exceeds_three() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let active = AtomicUsize::new(0);
        let peak = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| {
                    let _permit = Permit::acquire().unwrap();
                    let n = active.fetch_add(1, Ordering::SeqCst) + 1;
                    peak.fetch_max(n, Ordering::SeqCst);
                    std::thread::sleep(std::time::Duration::from_millis(5));
                    active.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });
        assert!(peak.load(Ordering::SeqCst) <= 3);
    }
}
