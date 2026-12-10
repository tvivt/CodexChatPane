use rusqlite::{params, OptionalExtension};
use serde::{de::DeserializeOwned, Serialize};
use std::path::Path;

pub(crate) fn chat_basis(home: &Path, id: &str) -> Result<String,String> {
    let (path,header)=crate::metrics::catalog(home,id)?;
    // Codex's source timestamp, not our calculation time or the date painted in the row.
    Ok(match header.updated_at {
        Some(at)=>at.to_string(),
        None=>format!("{:?}",std::fs::metadata(path).ok().and_then(|m|m.modified().ok())),
    })
}
pub(crate) fn invalidate_chat(home: &Path,id:&str)->Result<(),String>{
    let account=crate::usage::context::account(home)?;
    super::db::open(home)?.execute("UPDATE computed_results SET basis='stale:'||basis WHERE account=?1 AND item_id=?2 AND kind IN ('chat','title') AND basis NOT LIKE 'stale:%'",params![account,id]).map_err(|e|e.to_string())?;
    crate::metrics::details::invalidate(home,id);
    crate::usage::live_memory::clear(home);
    Ok(())
}

// Formal results survive cache eviction and are portable with the business database.
pub(crate) fn get<T: DeserializeOwned>(home: &Path, kind: &str, id: &str, basis: &str) -> Option<T> {
    let account = crate::usage::context::account(home).ok()?;
    let db = super::db::open_readonly(home).ok()?;
    let body: Option<String> = db.query_row(
        "SELECT data FROM computed_results WHERE account=?1 AND kind=?2 AND item_id=?3 AND basis=?4",
        params![account, kind, id, basis], |r| r.get(0)).optional().ok()?;
    serde_json::from_str(&body?).ok()
}

pub(crate) fn put<T: Serialize>(home: &Path, kind: &str, id: &str, basis: &str, value: &T,identity:&str) -> Result<(), String> {
    let account = crate::usage::context::account(home)?;
    let db = super::db::open(home)?;
    crate::usage::context::with_current(home,identity,||db.execute("INSERT INTO computed_results VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(account,kind,item_id) DO UPDATE SET basis=excluded.basis,data=excluded.data,computed_at=excluded.computed_at",
        params![account,kind,id,basis,serde_json::to_string(value).map_err(|e|e.to_string())?,crate::usage::now()]).map_err(|e|e.to_string()))?;
    Ok(())
}

fn cache(home: &Path) -> Result<rusqlite::Connection, String> {
    let path = super::paths::runtime_dir(home).join("cache/stats-cache.sqlite");
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e|e.to_string())?;
    let db = rusqlite::Connection::open(path).map_err(|e|e.to_string())?;
    db.busy_timeout(std::time::Duration::from_secs(3)).map_err(|e|e.to_string())?;
    db.execute_batch("PRAGMA auto_vacuum=INCREMENTAL; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS reports(key TEXT PRIMARY KEY,basis TEXT NOT NULL,data TEXT NOT NULL,used_at INTEGER NOT NULL);").map_err(|e|e.to_string())?;
    Ok(db)
}
pub(crate) fn cached<T: DeserializeOwned>(home: &Path, key: &str, basis: &str) -> Option<T> {
    let db = cache(home).ok()?;
    let body: String = db.query_row("SELECT data FROM reports WHERE key=?1 AND basis=?2",params![key,basis],|r|r.get(0)).ok()?;
    let _ = db.execute("UPDATE reports SET used_at=?2 WHERE key=?1",params![key,crate::usage::now()]);
    serde_json::from_str(&body).ok()
}
pub(crate) fn cache_put<T: Serialize>(home: &Path, key: &str, basis: &str, value: &T) -> Result<(), String> {
    let mut db = cache(home)?;
    let tx = db.transaction().map_err(|e|e.to_string())?;
    tx.execute("INSERT OR REPLACE INTO reports VALUES(?1,?2,?3,?4)",params![key,basis,serde_json::to_string(value).map_err(|e|e.to_string())?,crate::usage::now()]).map_err(|e|e.to_string())?;
    while tx.query_row("SELECT COALESCE(SUM(length(CAST(data AS BLOB))),0) FROM reports",[],|r|r.get::<_,i64>(0)).map_err(|e|e.to_string())? > 50*1024*1024 {
        tx.execute("DELETE FROM reports WHERE key IN (SELECT key FROM reports ORDER BY used_at,key LIMIT 400)",[]).map_err(|e|e.to_string())?;
    }
    tx.commit().map_err(|e|e.to_string())?;
    db.execute_batch("PRAGMA incremental_vacuum(256)").map_err(|e|e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn results_survive_cache_eviction_and_are_account_scoped() {
        let dir=tempfile::tempdir().unwrap(); let home=dir.path();
        crate::usage::context::confirm(home,Some("a")).unwrap();
        put(home,"chat","one","100",&vec![1,2],&crate::usage::context::identity(home).unwrap()).unwrap();
        assert_eq!(get::<Vec<i32>>(home,"chat","one","100"),Some(vec![1,2]));
        assert!(get::<Vec<i32>>(home,"chat","one","101").is_none());
        for n in 0..402 {cache_put(home,&n.to_string(),"x",&"a".repeat(140_000)).unwrap();}
        let db=cache(home).unwrap();
        let count:i64=db.query_row("SELECT COUNT(*) FROM reports",[],|r|r.get(0)).unwrap();
        assert!(count<400);
        assert!(get::<Vec<i32>>(home,"chat","one","100").is_some());
        crate::usage::context::confirm(home,Some("b")).unwrap();
        assert!(get::<Vec<i32>>(home,"chat","one","100").is_none());
    }
}
