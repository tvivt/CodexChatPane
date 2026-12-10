use rusqlite::{Connection, OpenFlags, TransactionBehavior};
use std::path::Path;

pub(crate) fn open(home: &Path) -> Result<Connection, String> {
    let path = super::paths::db_path(home);
    std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    let mut db = Connection::open(path).map_err(|e| e.to_string())?;
    db.busy_timeout(std::time::Duration::from_secs(3))
        .map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
        .map_err(|e| e.to_string())?;
    let migrated: bool = db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='meta')",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !migrated {
        let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|e|e.to_string())?;
        tx.execute_batch(include_str!("schema.sql")).map_err(|e|e.to_string())?;
        #[cfg(test)]
        super::migrate::run(home,&tx)?;
        tx.pragma_update(None,"user_version",1).map_err(|e|e.to_string())?;
        tx.commit().map_err(|e|e.to_string())?;
    }
    let version: i64 = db
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if version < 2 {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| e.to_string())?;
        tx.execute_batch("DROP TRIGGER IF EXISTS usage_insert; DROP TRIGGER IF EXISTS usage_update; DROP TRIGGER IF EXISTS usage_delete; DROP TRIGGER IF EXISTS metadata_insert; DROP TRIGGER IF EXISTS metadata_update; DROP TABLE IF EXISTS usage_log_analysis; DROP TABLE IF EXISTS usage_log_sources; DROP TABLE IF EXISTS usage_reports; DROP TABLE IF EXISTS usage_days; DROP TABLE IF EXISTS usage_metadata; DROP TABLE IF EXISTS usage_title_totals; DROP TABLE IF EXISTS usage_round_details;").map_err(|e|e.to_string())?;
        tx.pragma_update(None, "user_version", 2)
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        db.execute_batch("VACUUM").map_err(|e| e.to_string())?;
    }
    if version<3 {
    let tx=db.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|e|e.to_string())?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS computed_results(account TEXT NOT NULL,kind TEXT NOT NULL,item_id TEXT NOT NULL,basis TEXT NOT NULL,data TEXT NOT NULL,computed_at INTEGER NOT NULL,PRIMARY KEY(account,kind,item_id));").map_err(|e|e.to_string())?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS quota_cards(account TEXT NOT NULL,card_id TEXT NOT NULL,status TEXT NOT NULL,granted_at INTEGER,expires_at INTEGER,PRIMARY KEY(account,card_id));").map_err(|e|e.to_string())?;
    tx.execute_batch("CREATE TABLE IF NOT EXISTS result_revisions(account TEXT PRIMARY KEY,revision INTEGER NOT NULL);
      CREATE TRIGGER IF NOT EXISTS result_request_insert AFTER INSERT ON usage_requests BEGIN INSERT INTO result_revisions VALUES(NEW.account,1) ON CONFLICT(account) DO UPDATE SET revision=revision+1; END;
      CREATE TRIGGER IF NOT EXISTS result_request_update AFTER UPDATE ON usage_requests WHEN OLD.settled_at IS NOT NEW.settled_at OR OLD.model IS NOT NEW.model OR OLD.service_tier IS NOT NEW.service_tier OR OLD.input_tokens IS NOT NEW.input_tokens OR OLD.cached_tokens IS NOT NEW.cached_tokens OR OLD.output_tokens IS NOT NEW.output_tokens OR OLD.reasoning_tokens IS NOT NEW.reasoning_tokens OR OLD.cache_write_tokens IS NOT NEW.cache_write_tokens BEGIN INSERT INTO result_revisions VALUES(NEW.account,1) ON CONFLICT(account) DO UPDATE SET revision=revision+1; END;
      CREATE TRIGGER IF NOT EXISTS result_request_delete AFTER DELETE ON usage_requests BEGIN INSERT INTO result_revisions VALUES(OLD.account,1) ON CONFLICT(account) DO UPDATE SET revision=revision+1; END;
      CREATE TRIGGER IF NOT EXISTS result_thread_update AFTER UPDATE ON usage_threads WHEN OLD.title IS NOT NEW.title OR OLD.project_id IS NOT NEW.project_id OR OLD.project_name IS NOT NEW.project_name OR OLD.error IS NOT NEW.error BEGIN INSERT INTO result_revisions VALUES(NEW.account,1) ON CONFLICT(account) DO UPDATE SET revision=revision+1; END;").map_err(|e|e.to_string())?;
    tx.pragma_update(None,"user_version",3).map_err(|e|e.to_string())?;
    tx.commit().map_err(|e|e.to_string())?;
    }
    Ok(db)
}
pub(crate) fn open_readonly(home: &Path) -> Result<Connection, String> {
    let db = Connection::open_with_flags(
        super::paths::db_path(home),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .map_err(|e| e.to_string())?;
    db.busy_timeout(std::time::Duration::from_secs(3))
        .map_err(|e| e.to_string())?;
    Ok(db)
}
pub(crate) fn checkpoint(home: &Path) -> Result<(), String> {
    let db = open(home)?;
    let (busy, _, _): (i64, i64, i64) = db
        .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .map_err(|e| e.to_string())?;
    if busy != 0 {
        return Err("database still in use; WAL retained".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_legacy_is_valid_and_temporary_home_is_isolated() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            super::super::paths::runtime_dir(dir.path()),
            super::super::paths::data_dir(dir.path())
        );
        let db = open(dir.path()).unwrap();
        assert_eq!(
            db.query_row(
                "SELECT value FROM meta WHERE key='legacy_migrated_v1'",
                [],
                |r| r.get::<_, String>(0)
            )
            .unwrap(),
            "1"
        );
        drop(db);
        checkpoint(dir.path()).unwrap();
        open(dir.path()).unwrap();
    }
    #[test]
    fn corrupt_legacy_rolls_back_and_can_retry() {
        let dir = tempfile::tempdir().unwrap();
        let root = super::super::paths::data_dir(dir.path());
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("folders.json"), b"broken").unwrap();
        assert!(open(dir.path()).is_err());
        std::fs::write(root.join("folders.json"), b"{}").unwrap();
        assert!(open(dir.path()).is_ok());
        assert_eq!(std::fs::read(root.join("folders.json")).unwrap(), b"{}");
    }
    #[test]
    fn folder_migration_preserves_folder_order_and_unknown_preferences() {
        let dir = tempfile::tempdir().unwrap();
        let root = super::super::paths::data_dir(dir.path());
        std::fs::create_dir_all(&root).unwrap();
        let value = serde_json::json!({"localProjectFolders":["Z","A"],"localChatFolders":["p\u{1f}C"],"recycledChatFolders":[],"recentIncludedChatIds":["one"],"recentExcludedChatIds":["two"],"starredProjectIds":["p"],"projectOrder":{"Z":["p"]},"projects":{"p":{"folder":"Z","folders":["Z"],"order":2}},"chats":{"one":{"folder":"C","starred":true,"manualOrder":3,"openedAt":4}},"dynamic":{"version":1,"groups":[]},"openFolders":["Z"]});
        std::fs::write(root.join("folders.json"), value.to_string()).unwrap();
        let db = open(dir.path()).unwrap();
        assert_eq!(super::super::prefs::read_layout(&db).unwrap(), Some(value));
        assert_eq!(
            db.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))
                .unwrap(),
            3
        );
    }
    #[test]
    #[ignore = "explicit audit of a marked copied home; never reads default user data"]
    fn copied_legacy_storage_audit() {
        let home = std::path::PathBuf::from(std::env::var("PANE_STORAGE_BENCH_HOME").unwrap());
        assert!(home.join(".storage-benchmark").is_file());
        let root = super::super::paths::data_dir(&home);
        let mut expected = std::collections::BTreeMap::new();
        let mut files = std::fs::read_dir(&root)
            .unwrap()
            .map(|e| e.unwrap().path())
            .filter(|p| {
                p.file_name()
                    .unwrap()
                    .to_string_lossy()
                    .starts_with("usage-cache-")
                    && p.extension().is_some_and(|e| e == "sqlite")
            })
            .collect::<Vec<_>>();
        files.sort_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok());
        for path in &files {
            let old = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
            let identity: String = old
                .query_row("SELECT value FROM cache_identity", [], |r| r.get(0))
                .unwrap();
            let account = identity.rsplit('|').next().unwrap().to_string();
            let mut stmt = old
                .prepare("SELECT thread_id,response_id,at,data FROM usage_requests")
                .unwrap();
            for row in stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<i64>>(2)?,
                        r.get::<_, String>(3)?,
                    ))
                })
                .unwrap()
            {
                let (id, response, at, body) = row.unwrap();
                let body: serde_json::Value = serde_json::from_str(&body).unwrap();
                expected.insert(
                    (account.clone(), id, response),
                    serde_json::json!([
                        at,
                        body["model"],
                        body["tier"],
                        body["input"],
                        body["cached"],
                        body["output"],
                        body["reasoning"],
                        body["writes"]
                    ]),
                );
            }
        }
        let started = std::time::Instant::now();
        let db = open(&home).unwrap();
        let mut actual = std::collections::BTreeMap::new();
        let mut stmt=db.prepare("SELECT account,thread_id,response_id,settled_at,model,service_tier,input_tokens,cached_tokens,output_tokens,reasoning_tokens,cache_write_tokens FROM usage_requests").unwrap();
        for row in stmt
            .query_map([], |r| {
                Ok((
                    (
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ),
                    serde_json::json!([
                        r.get::<_, Option<i64>>(3)?,
                        r.get::<_, Option<String>>(4)?,
                        r.get::<_, Option<String>>(5)?,
                        r.get::<_, i64>(6)?,
                        r.get::<_, i64>(7)?,
                        r.get::<_, i64>(8)?,
                        r.get::<_, Option<i64>>(9)?,
                        r.get::<_, Option<i64>>(10)?
                    ]),
                ))
            })
            .unwrap()
        {
            let (key, value) = row.unwrap();
            actual.insert(key, value);
        }
        assert_eq!(actual, expected);
        let forbidden:i64=db.query_row("SELECT count(*) FROM sqlite_master WHERE name IN ('usage_log_analysis','usage_log_sources','usage_title_totals','usage_reports','usage_round_details','usage_days','usage_metadata')",[],|r|r.get(0)).unwrap();
        assert_eq!(forbidden, 0);
        println!(
            "MIGRATION_AUDIT old_caches={} requests={} migration_and_compare_ms={}",
            files.len(),
            actual.len(),
            started.elapsed().as_millis()
        );
        drop(stmt);
        drop(db);
        checkpoint(&home).unwrap();
        println!(
            "MIGRATION_AUDIT pane_bytes={}",
            std::fs::metadata(super::super::paths::db_path(&home))
                .unwrap()
                .len()
        );
    }
}
