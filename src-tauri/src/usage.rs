pub mod context;
pub mod costs;
pub mod ledger;
pub(crate) mod pricing;

use rusqlite::Connection;
use std::{
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn database(home: &Path) -> Result<Connection, String> {
    let directory = home.join(".codex-chat-pane");
    std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    open_database(&directory.join("usage.sqlite"))
}

fn open_database(path: &Path) -> Result<Connection, String> {
    let db = Connection::open(path).map_err(|e| e.to_string())?;
    db.busy_timeout(Duration::from_secs(3))
        .map_err(|e| e.to_string())?;
    db.execute_batch(
        "PRAGMA journal_mode=WAL;
         CREATE TABLE IF NOT EXISTS quota_samples(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,until INTEGER NOT NULL,account TEXT NOT NULL,data TEXT NOT NULL);
         CREATE INDEX IF NOT EXISTS quota_account ON quota_samples(account,id);
         CREATE TABLE IF NOT EXISTS quota_ack(event_id TEXT PRIMARY KEY);
         CREATE TABLE IF NOT EXISTS quota_notice_scan(account TEXT PRIMARY KEY,since INTEGER NOT NULL,through INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS quota_notice_seen(account TEXT NOT NULL,event_id TEXT NOT NULL,PRIMARY KEY(account,event_id));
         CREATE TABLE IF NOT EXISTS quota_derivations(account TEXT NOT NULL,scope TEXT NOT NULL,version INTEGER NOT NULL,inputs INTEGER NOT NULL,fingerprint TEXT NOT NULL,state TEXT NOT NULL,PRIMARY KEY(account,scope));
         CREATE TABLE IF NOT EXISTS quota_event_alias(account TEXT NOT NULL,minutes INTEGER NOT NULL,old_id TEXT NOT NULL,event_id TEXT NOT NULL,PRIMARY KEY(account,minutes,old_id));
         CREATE TABLE IF NOT EXISTS quota_card_history(scope TEXT NOT NULL,event_id TEXT NOT NULL,kind TEXT NOT NULL,occurred_at INTEGER NOT NULL,PRIMARY KEY(scope,event_id));
         CREATE TABLE IF NOT EXISTS quota_card_sync(scope TEXT PRIMARY KEY,checked_at INTEGER NOT NULL,completed_at INTEGER NOT NULL,retry_until INTEGER NOT NULL,pending INTEGER NOT NULL,cursor TEXT,last_limits TEXT);
         CREATE TABLE IF NOT EXISTS usage_threads(id TEXT PRIMARY KEY,signature TEXT NOT NULL,title TEXT NOT NULL,project_id TEXT NOT NULL,project TEXT NOT NULL,parent TEXT,error TEXT);
         CREATE TABLE IF NOT EXISTS usage_requests(thread_id TEXT NOT NULL,response_id TEXT NOT NULL,at INTEGER,data TEXT NOT NULL,PRIMARY KEY(thread_id,response_id));
         CREATE INDEX IF NOT EXISTS usage_time ON usage_requests(at);
         CREATE TABLE IF NOT EXISTS usage_round_details(thread_id TEXT PRIMARY KEY,signature TEXT NOT NULL,data TEXT NOT NULL);"
    ).map_err(|e| e.to_string())?;
    Ok(db)
}
