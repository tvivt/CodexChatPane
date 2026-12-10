use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};

// Connection-local views preserve the parser/report wire shape without storing JSON copies.
pub(crate) fn bind(db: &Connection, account: &str, source: &str) -> Result<(), String> {
    let source = format!("{:x}", Sha256::digest(source.as_bytes()));
    db.execute_batch("PRAGMA temp_store=MEMORY; CREATE TEMP TABLE current_account(account TEXT NOT NULL,source TEXT NOT NULL); ").map_err(|e|e.to_string())?;
    db.execute(
        "INSERT INTO current_account VALUES(?1,?2)",
        params![account, source],
    )
    .map_err(|e| e.to_string())?;
    db.execute_batch(r#"
        CREATE TEMP VIEW scoped_usage_requests AS SELECT thread_id,response_id,settled_at AS at,
          json_object('model',model,'tier',service_tier,'input',input_tokens,'cached',cached_tokens,'output',output_tokens,'reasoning',reasoning_tokens,'writes',cache_write_tokens) AS data
          FROM main.usage_requests WHERE account=(SELECT account FROM current_account);
        CREATE TEMP TRIGGER scoped_request_insert INSTEAD OF INSERT ON scoped_usage_requests BEGIN
          INSERT INTO usage_requests(account,thread_id,response_id,settled_at,model,service_tier,input_tokens,cached_tokens,output_tokens,reasoning_tokens,cache_write_tokens)
          VALUES((SELECT account FROM current_account),NEW.thread_id,NEW.response_id,NEW.at,json_extract(NEW.data,'$.model'),json_extract(NEW.data,'$.tier'),json_extract(NEW.data,'$.input'),json_extract(NEW.data,'$.cached'),json_extract(NEW.data,'$.output'),json_extract(NEW.data,'$.reasoning'),json_extract(NEW.data,'$.writes'))
          ON CONFLICT(account,thread_id,response_id) DO UPDATE SET settled_at=excluded.settled_at,model=excluded.model,service_tier=excluded.service_tier,input_tokens=excluded.input_tokens,cached_tokens=excluded.cached_tokens,output_tokens=excluded.output_tokens,reasoning_tokens=excluded.reasoning_tokens,cache_write_tokens=excluded.cache_write_tokens;
        END;
        CREATE TEMP TRIGGER scoped_request_delete INSTEAD OF DELETE ON scoped_usage_requests BEGIN
          DELETE FROM usage_requests WHERE account=(SELECT account FROM current_account) AND thread_id=OLD.thread_id AND response_id=OLD.response_id;
        END;
        CREATE TEMP VIEW scoped_usage_threads AS SELECT thread_id AS id,signature,title,project_id,project_name AS project,parent_thread_id AS parent,error FROM main.usage_threads WHERE account=(SELECT account FROM current_account);
        CREATE TEMP TRIGGER scoped_thread_insert INSTEAD OF INSERT ON scoped_usage_threads BEGIN
          INSERT INTO usage_threads(account,thread_id,signature,title,project_id,project_name,parent_thread_id,error,complete)
          VALUES((SELECT account FROM current_account),NEW.id,NEW.signature,NEW.title,NEW.project_id,NEW.project,NEW.parent,NEW.error,NEW.signature<>'' AND NEW.error IS NULL)
          ON CONFLICT(account,thread_id) DO UPDATE SET signature=excluded.signature,title=excluded.title,project_id=excluded.project_id,project_name=excluded.project_name,parent_thread_id=excluded.parent_thread_id,error=excluded.error,complete=excluded.complete;
        END;
        CREATE TEMP TRIGGER scoped_thread_update INSTEAD OF UPDATE ON scoped_usage_threads BEGIN
          UPDATE usage_threads SET signature=NEW.signature,title=NEW.title,project_id=NEW.project_id,project_name=NEW.project,parent_thread_id=NEW.parent,error=NEW.error,complete=NEW.signature<>'' AND NEW.error IS NULL WHERE account=(SELECT account FROM current_account) AND thread_id=OLD.id;
        END;
        CREATE TEMP TRIGGER scoped_thread_delete INSTEAD OF DELETE ON scoped_usage_threads BEGIN
          DELETE FROM usage_threads WHERE account=(SELECT account FROM current_account) AND thread_id=OLD.id;
        END;
        CREATE TEMP VIEW scoped_usage_indexed_ranges AS SELECT range_key AS key,from_at,to_at FROM main.usage_indexed_ranges WHERE account=(SELECT account FROM current_account);
        CREATE TEMP TRIGGER scoped_ranges_insert INSTEAD OF INSERT ON scoped_usage_indexed_ranges BEGIN
          INSERT INTO usage_indexed_ranges(account,range_key,from_at,to_at) VALUES((SELECT account FROM current_account),COALESCE(NEW.key,hex(randomblob(16))),NEW.from_at,NEW.to_at)
          ON CONFLICT(account,range_key) DO UPDATE SET from_at=excluded.from_at,to_at=excluded.to_at;
        END;
        CREATE TEMP TRIGGER scoped_ranges_update INSTEAD OF UPDATE ON scoped_usage_indexed_ranges BEGIN
          UPDATE usage_indexed_ranges SET from_at=NEW.from_at,to_at=NEW.to_at WHERE account=(SELECT account FROM current_account) AND range_key=OLD.key;
        END;
        CREATE TEMP VIEW scoped_quota_log_files AS SELECT thread_id AS id,signature,data,error FROM main.quota_log_files WHERE account=(SELECT account FROM current_account);
        CREATE TEMP TRIGGER scoped_quota_insert INSTEAD OF INSERT ON scoped_quota_log_files BEGIN
          INSERT INTO quota_log_files(account,thread_id,signature,data,error) VALUES((SELECT account FROM current_account),NEW.id,NEW.signature,NEW.data,NEW.error)
          ON CONFLICT(account,thread_id) DO UPDATE SET signature=excluded.signature,data=CASE WHEN excluded.error IS NULL THEN excluded.data ELSE quota_log_files.data END,error=excluded.error;
        END;
        CREATE TEMP VIEW scoped_quota_log_months AS SELECT start FROM main.quota_log_months WHERE account=(SELECT account FROM current_account);
        CREATE TEMP TRIGGER scoped_months_insert INSTEAD OF INSERT ON scoped_quota_log_months BEGIN
          INSERT OR IGNORE INTO quota_log_months VALUES((SELECT account FROM current_account),NEW.start);
        END;
        CREATE TEMP VIEW scoped_quota_log_range AS SELECT 1 AS id,start FROM main.quota_log_range WHERE account=(SELECT account FROM current_account);
        CREATE TEMP TRIGGER scoped_range_insert INSTEAD OF INSERT ON scoped_quota_log_range BEGIN
          INSERT INTO quota_log_range VALUES((SELECT account FROM current_account),NEW.start) ON CONFLICT(account) DO UPDATE SET start=MIN(start,excluded.start);
        END;
        CREATE TEMP VIEW scoped_quota_log_revision AS SELECT 1 AS id,revision FROM main.quota_log_revision WHERE account=(SELECT account FROM current_account);
    "#).map_err(|e|e.to_string())?;
    db.execute(
        "INSERT OR IGNORE INTO quota_log_revision VALUES(?1,0)",
        params![account],
    )
    .map_err(|e| e.to_string())?;
    #[cfg(test)]
    db.execute_batch("
      CREATE TEMP TABLE scoped_usage_log_analysis(thread_id TEXT PRIMARY KEY,data TEXT NOT NULL);
      CREATE TEMP TABLE scoped_usage_log_sources(thread_id TEXT PRIMARY KEY,data TEXT NOT NULL);
      CREATE TEMP TABLE scoped_usage_reports(key TEXT PRIMARY KEY,stamp TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TEMP TABLE scoped_usage_title_totals(thread_id TEXT PRIMARY KEY,signature TEXT NOT NULL,data TEXT NOT NULL);
      CREATE TEMP TABLE scoped_usage_round_details(thread_id TEXT PRIMARY KEY,signature TEXT NOT NULL,data TEXT NOT NULL);").map_err(|e|e.to_string())?;
    Ok(())
}
