use rusqlite::{
    params, params_from_iter, types::Value as SqlValue, Connection, OpenFlags, OptionalExtension,
};
use sha2::{Digest, Sha256};
use std::path::Path;

fn old(path: &Path) -> Result<Option<Connection>, String> {
    match std::fs::metadata(path) {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| format!("legacy {}: {e}", path.display()))?;
    db.execute_batch("BEGIN").map_err(|e| e.to_string())?;
    Ok(Some(db))
}
pub(super) fn exists(db: &Connection, table: &str) -> Result<bool, String> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name=?1 AND type='table')",
        [table],
        |r| r.get(0),
    )
    .map_err(|e| e.to_string())
}
fn copy(db: &Connection, source: &Connection, table: &str) -> Result<(), String> {
    if !exists(source, table)? {
        return Ok(());
    }
    let mut stmt = source
        .prepare(&format!("SELECT * FROM {table}"))
        .map_err(|e| e.to_string())?;
    let columns = stmt
        .column_names()
        .iter()
        .map(|c| c.to_string())
        .collect::<Vec<_>>();
    let placeholders = vec!["?"; columns.len()].join(",");
    let sql = format!(
        "INSERT OR IGNORE INTO {table}({}) VALUES({placeholders})",
        columns.join(",")
    );
    for row in stmt
        .query_map([], |r| {
            (0..columns.len())
                .map(|i| r.get::<_, SqlValue>(i))
                .collect::<Result<Vec<_>, _>>()
        })
        .map_err(|e| e.to_string())?
    {
        db.execute(&sql, params_from_iter(row.map_err(|e| e.to_string())?))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
pub(super) fn run(home: &Path, db: &Connection) -> Result<(), String> {
    if db
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM meta WHERE key='legacy_migrated_v1' AND value='1')",
            [],
            |r| r.get::<_, bool>(0),
        )
        .map_err(|e| e.to_string())?
    {
        return Ok(());
    }
    let root = super::paths::data_dir(home);
    match std::fs::read(root.join("folders.json")) {
        Ok(bytes) => super::prefs::write_layout(
            db,
            &serde_json::from_slice(&bytes).map_err(|e| e.to_string())?,
        )?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(e.to_string()),
    }
    if let Some(old) = old(&root.join("chat-tree.sqlite"))? {
        copy(db, &old, "chat_parents")?;
        let version: i64 = old
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .map_err(|e| e.to_string())?;
        db.execute(
            "UPDATE meta SET value=?1 WHERE key='chat_tree_revision'",
            [version.to_string()],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(old) = old(&root.join("pricing.sqlite"))? {
        copy(db, &old, "price_history")?;
    }
    if let Some(old) = old(&root.join("usage.sqlite"))? {
        for table in [
            "quota_samples",
            "quota_ack",
            "quota_notice_scan",
            "quota_notice_seen",
            "quota_event_alias",
        ] {
            copy(db, &old, table)?;
        }
        for table in ["quota_card_history", "quota_card_sync", "quota_derivations"] {
            if !exists(&old, table)? {
                continue;
            }
            let mut stmt = old
                .prepare(&format!("SELECT * FROM {table}"))
                .map_err(|e| e.to_string())?;
            let columns = stmt
                .column_names()
                .iter()
                .map(|v| v.to_string())
                .collect::<Vec<_>>();
            let scope = columns.iter().position(|v| v == "scope").unwrap();
            for row in stmt
                .query_map([], |r| {
                    (0..columns.len())
                        .map(|i| r.get::<_, SqlValue>(i))
                        .collect::<Result<Vec<_>, _>>()
                })
                .map_err(|e| e.to_string())?
            {
                let mut values = row.map_err(|e| e.to_string())?;
                if let SqlValue::Text(value) = &values[scope] {
                    let normalized = if table == "quota_derivations" {
                        value.rsplit('|').next().unwrap().to_string()
                    } else {
                        let (identity, user) =
                            value.rsplit_once("|user:").ok_or("invalid card scope")?;
                        let account = identity.rsplit('|').next().ok_or("invalid account")?;
                        format!("{account}|user:{user}")
                    };
                    values[scope] = SqlValue::Text(normalized);
                }
                let suffix=if table=="quota_derivations"{" ON CONFLICT(account,scope) DO UPDATE SET version=excluded.version,inputs=excluded.inputs,fingerprint=excluded.fingerprint,state=excluded.state WHERE excluded.version>version OR (excluded.version=version AND excluded.inputs>inputs)"}else{""};
                db.execute(
                    &format!("INSERT {} INTO {table}({}) VALUES({}){suffix}",if suffix.is_empty(){"OR IGNORE"}else{""},columns.join(","),vec!["?";columns.len()].join(",")),
                    params_from_iter(values),
                )
                .map_err(|e| e.to_string())?;
            }
        }
    }
    let mut files = std::fs::read_dir(&root)
        .map_err(|e| e.to_string())?
        .map(|entry| entry.map(|entry| entry.path()))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    files.retain(|p| {
        p.file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.starts_with("usage-cache-") && n.ends_with(".sqlite"))
    });
    files.sort_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok());
    for path in files {
        let old = old(&path)?.ok_or("legacy cache disappeared")?;
        let identity: String = old
            .query_row("SELECT value FROM cache_identity LIMIT 1", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        let (source, account) = identity
            .rsplit_once('|')
            .filter(|(_, a)| !a.is_empty())
            .ok_or("invalid legacy cache identity")?;
        let source = format!("{:x}", Sha256::digest(source.as_bytes()));
        if exists(&old, "usage_threads")? {
            let mut stmt = old
                .prepare(
                    "SELECT id,signature,title,project_id,project,parent,error FROM usage_threads",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, Option<String>>(5)?,
                        r.get::<_, Option<String>>(6)?,
                    ))
                })
                .map_err(|e| e.to_string())?;
            for row in rows {
                let (id, signature, title, project, project_name, parent, error) =
                    row.map_err(|e| e.to_string())?;
                db.execute(
                    "INSERT OR REPLACE INTO usage_threads VALUES(?1,?2,?3,?4,1,?5,?6,?7,?8,?9,?10)",
                    params![
                        account,
                        id,
                        source,
                        signature,
                        !signature.is_empty() && error.is_none(),
                        title,
                        project,
                        project_name,
                        parent,
                        error
                    ],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        if exists(&old, "usage_requests")? {
            let mut stmt = old
                .prepare("SELECT thread_id,response_id,at,data FROM usage_requests")
                .map_err(|e| e.to_string())?;
            for row in stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<i64>>(2)?,
                        r.get::<_, String>(3)?,
                    ))
                })
                .map_err(|e| e.to_string())?
            {
                let (thread, response, at, body) = row.map_err(|e| e.to_string())?;
                let value: serde_json::Value =
                    serde_json::from_str(&body).map_err(|e| e.to_string())?;
                let tokens = |key: &str| {
                    value[key]
                        .as_i64()
                        .ok_or_else(|| format!("invalid legacy usage {key}"))
                };
                let before:Option<(Option<i64>,Option<String>,Option<String>,i64,i64,i64,Option<i64>,Option<i64>)>=db.query_row("SELECT settled_at,model,service_tier,input_tokens,cached_tokens,output_tokens,reasoning_tokens,cache_write_tokens FROM usage_requests WHERE account=?1 AND thread_id=?2 AND response_id=?3",params![account,thread,response],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,r.get(6)?,r.get(7)?))).optional().map_err(|e|e.to_string())?;
                let after = (
                    at,
                    value["model"].as_str().map(str::to_owned),
                    value["tier"].as_str().map(str::to_owned),
                    tokens("input")?,
                    tokens("cached")?,
                    tokens("output")?,
                    value["reasoning"].as_i64(),
                    value["writes"].as_i64(),
                );
                if before.as_ref().is_some_and(|b| b != &after) {
                    super::warn(home,&format!("usage_migration conflict thread={thread} response={response}; newer cache retained"));
                }
                db.execute("INSERT OR REPLACE INTO usage_requests VALUES(?1,?2,?3,?4,NULL,?5,?6,?7,?8,?9,?10,?11,?12)",params![account,source,thread,response,after.0,after.1,after.2,after.3,after.4,after.5,after.6,after.7]).map_err(|e|e.to_string())?;
            }
        }
        if exists(&old, "quota_log_files")? {
            let mut stmt = old
                .prepare("SELECT id,signature,data,error FROM quota_log_files")
                .map_err(|e| e.to_string())?;
            for row in stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<String>>(3)?,
                    ))
                })
                .map_err(|e| e.to_string())?
            {
                let (id, signature, body, error) = row.map_err(|e| e.to_string())?;
                let previous:Option<String>=db.query_row("SELECT data FROM quota_log_files WHERE account=?1 AND thread_id=?2",params![account,id],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
                let observations:Vec<crate::usage::ledger::logs::Observation>=serde_json::from_str(&body).map_err(|e|e.to_string())?;
                let body=serde_json::to_string(&crate::usage::ledger::logs::combine_observations(previous.as_deref(),&observations)?).map_err(|e|e.to_string())?;
                db.execute(
                    "INSERT OR REPLACE INTO quota_log_files VALUES(?1,?2,?3,?4,?5,?6)",
                    params![account, id, source, signature, body, error],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        for (table, sql) in [
            ("quota_log_months", "SELECT start FROM quota_log_months"),
            ("quota_log_range", "SELECT start FROM quota_log_range"),
        ] {
            if exists(&old, table)? {
                let mut stmt = old.prepare(sql).map_err(|e| e.to_string())?;
                for start in stmt
                    .query_map([], |r| r.get::<_, i64>(0))
                    .map_err(|e| e.to_string())?
                {
                    db.execute(
                        &format!("INSERT OR IGNORE INTO {table}(account,start) VALUES(?1,?2)"),
                        params![account, start.map_err(|e| e.to_string())?],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
        }
        if exists(&old, "usage_indexed_ranges")? {
            let mut stmt = old
                .prepare("SELECT key,from_at,to_at FROM usage_indexed_ranges")
                .map_err(|e| e.to_string())?;
            for row in stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, Option<i64>>(1)?,
                        r.get::<_, Option<i64>>(2)?,
                    ))
                })
                .map_err(|e| e.to_string())?
            {
                let (key, from, to) = row.map_err(|e| e.to_string())?;
                db.execute(
                    "INSERT OR IGNORE INTO usage_indexed_ranges VALUES(?1,?2,?3,?4,1)",
                    params![account, key, from, to],
                )
                .map_err(|e| e.to_string())?;
            }
        }
    }
    let backfill = (|| -> Result<(), String> {
        if let Some(catalog) = old(&home.join("state_5.sqlite"))? {
            let title = crate::source::thread_title_expression(&catalog)?;
            let mut stmt = catalog
                .prepare(&format!("SELECT id,{title} FROM threads"))
                .map_err(|e| e.to_string())?;
            for row in stmt
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .map_err(|e| e.to_string())?
            {
                let (id, title) = row.map_err(|e| e.to_string())?;
                db.execute(
                    "UPDATE chat_prefs SET last_title=?2 WHERE chat_id=?1 AND last_title=''",
                    params![id, title],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    })();
    if let Err(error) = backfill {
        super::warn(
            home,
            &format!("migration title backfill unavailable: {error}"),
        );
    }
    db.execute("INSERT INTO meta VALUES('legacy_migrated_v1','1')", [])
        .map_err(|e| e.to_string())?;
    Ok(())
}
