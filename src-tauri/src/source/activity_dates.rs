use rusqlite::{Connection, OpenFlags};
use serde_json::Value;
use std::{collections::HashMap, path::Path};

#[derive(Clone, Debug, Default, serde::Serialize, serde::Deserialize)]
pub(crate) struct Dates {
    positions: HashMap<String, i64>,
    values: HashMap<String, i64>,
    inputs: HashMap<String, i64>,
    #[serde(default)]
    history_created: Option<std::time::SystemTime>,
    #[serde(default)]
    offsets: HashMap<String, i64>,
}
impl Dates {
    pub fn get(&self, id: &str) -> i64 {
        self.values.get(id).copied().unwrap_or(0)
    }
    pub fn input_at(&self, id: &str) -> i64 {
        self.inputs.get(id).copied().unwrap_or(0)
    }
    fn observe_input(&mut self, id: String, at: i64) {
        if at > 0 {
            self.inputs
                .entry(id)
                .and_modify(|old| *old = (*old).max(at))
                .or_insert(at);
        }
    }
    fn observe(&mut self, id: String, at: i64) {
        if at > 0 {
            self.values
                .entry(id)
                .and_modify(|old| *old = (*old).max(at))
                .or_insert(at);
        }
    }
    pub fn refresh(&mut self, database: &Path) -> Result<bool, String> {
        if !database.is_file() {
            let invalidated = self.history_created.is_some();
            if invalidated {
                *self = Self::default();
            }
            return Ok(invalidated);
        }
        let db = Connection::open_with_flags(
            database,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .map_err(|e| e.to_string())?;
        let created = std::fs::metadata(database).and_then(|m| m.created()).ok();
        let replaced = self.history_created.is_some() && self.history_created != created;
        if replaced {
            *self = Self::default();
        }
        let rewound = self.read_at(&db, None).map_err(|e| e.to_string())?;
        self.history_created = created;
        Ok(replaced || rewound)
    }
    pub fn changes(&self, database: &Path) -> Option<Vec<String>> {
        let created = std::fs::metadata(database).ok()?.created().ok()?;
        if self.history_created != Some(created) || self.positions.is_empty() {
            return None;
        }
        let db = Connection::open_with_flags(
            database,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .ok()?;
        let mut stmt = db
            .prepare("SELECT thread_id,next_rollout_ordinal FROM thread_history_projection_state")
            .ok()?;
        let current: HashMap<String, i64> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .ok()?
            .collect::<Result<_, _>>()
            .ok()?;
        if self
            .positions
            .iter()
            .any(|(id, old)| current.get(id).is_none_or(|at| at < old))
        {
            return None;
        }
        let offsets = projection_offsets(&db).ok()?;
        if self
            .offsets
            .iter()
            .any(|(id, old)| offsets.get(id).is_none_or(|at| at < old))
        {
            return None;
        }
        Some(
            current
                .into_iter()
                .filter(|(id, at)| {
                    self.positions.get(id) != Some(at) || self.offsets.get(id) != offsets.get(id)
                })
                .map(|(id, _)| id)
                .collect(),
        )
    }

    pub fn recent(database: &Path, since: i64) -> Result<Self, String> {
        let mut dates = Self::default();
        if !database.is_file() {
            return Ok(dates);
        }
        let db = Connection::open_with_flags(
            database,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .map_err(|e| e.to_string())?;
        dates.read_at(&db, Some(since)).map_err(|e| e.to_string())?;
        Ok(dates)
    }
    #[cfg(test)]
    fn read(&mut self, db: &Connection) -> rusqlite::Result<()> {
        self.read_at(db, None).map(|_| ())
    }
    fn read_at(&mut self, db: &Connection, since: Option<i64>) -> rusqlite::Result<bool> {
        let columns: Vec<String> = db
            .prepare("PRAGMA table_info(thread_items)")?
            .query_map([], |row| row.get(1))?
            .collect::<Result<_, _>>()?;
        if !columns.iter().any(|c| c == "item_json") {
            return Ok(false);
        }
        let projected:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='thread_history_projection_state')",[],|row|row.get(0))?;
        let positions: HashMap<String, i64> = db
            .prepare(if projected {
                "SELECT thread_id,next_rollout_ordinal FROM thread_history_projection_state"
            } else {
                "SELECT thread_id,MAX(rollout_ordinal)+1 FROM thread_items GROUP BY thread_id"
            })?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
            .collect::<Result<_, _>>()?;
        let offsets = if projected {
            projection_offsets(db)?
        } else {
            HashMap::new()
        };
        let rewound = self
            .positions
            .iter()
            .any(|(id, old)| positions.get(id).is_none_or(|at| at < old))
            || self
                .offsets
                .iter()
                .any(|(id, old)| offsets.get(id).is_none_or(|at| at < old));
        if rewound {
            self.positions.clear();
            self.values.clear();
            self.inputs.clear();
        }
        let completed = if columns.iter().any(|c| c == "completed_at_ms") {
            "COALESCE(completed_at_ms,created_at_ms)"
        } else {
            "created_at_ms"
        };
        let receipt_at = if columns.iter().any(|c| c == "completed_at_ms") {
            "completed_at_ms"
        } else {
            "NULL"
        };
        // Output/message records are observable on creation; a tool placeholder is not a result.
        let activity_at=format!("CASE WHEN item_type IN ('userMessage','agentMessage','reasoning','functionCallOutput') THEN MAX(created_at_ms,{completed}) ELSE {receipt_at} END");
        if let Some(since) = since {
            let sql = format!("SELECT thread_id,{activity_at},CASE WHEN item_type='userMessage' THEN created_at_ms END,{receipt_at},
                CASE WHEN item_type='mcpToolCall' AND {receipt_at}>=?1 THEN CASE WHEN instr(item_json,'send_message_to_thread')>0 AND json_valid(item_json) AND json_extract(item_json,'$.tool')='send_message_to_thread' THEN json_remove(item_json,'$.arguments.prompt') END END
                FROM thread_items NOT INDEXED WHERE (created_at_ms>=?1 OR {receipt_at}>=?1) AND item_type IN ('userMessage','agentMessage','reasoning','commandExecution','fileChange','mcpToolCall','functionCallOutput','customToolCall','dynamicToolCall','imageView','webSearch','contextCompaction')");
            let mut statement = db.prepare(&sql)?;
            let mut rows = statement.query([since])?;
            while let Some(row) = rows.next()? {
                let id: String = row.get(0)?;
                if let Some(input) = row.get::<_, Option<i64>>(2)? {
                    self.observe_input(id.clone(), input);
                }
                if let Some(at) = row.get::<_, Option<i64>>(1)? {
                    self.observe(id, at);
                }
                if let Some((target, received)) = row
                    .get::<_, Option<String>>(4)?
                    .and_then(|json| serde_json::from_str::<Value>(&json).ok())
                    .and_then(|item| receipt(&item, row.get::<_, i64>(3).ok()?))
                {
                    self.observe_input(target.clone(), received);
                    self.observe(target, received);
                }
            }
            return Ok(false);
        }
        let updated = if columns.iter().any(|c| c == "updated_at_ordinal") {
            " OR updated_at_ordinal>=?2"
        } else {
            ""
        };
        if self.positions.is_empty() {
            let since = 0;
            // A cold table scan avoids hundreds of random per-thread index walks.
            let mut own=db.prepare(&format!("SELECT thread_id,MAX({activity_at}),MAX(CASE WHEN item_type='userMessage' THEN created_at_ms END) FROM thread_items NOT INDEXED WHERE (created_at_ms>=?1 OR {receipt_at}>=?1) AND item_type IN ('userMessage','agentMessage','reasoning','commandExecution','fileChange','mcpToolCall','functionCallOutput','customToolCall','dynamicToolCall','imageView','webSearch','contextCompaction') GROUP BY thread_id"))?;
            for row in own.query_map([since], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<i64>>(1)?,
                    r.get::<_, Option<i64>>(2)?,
                ))
            })? {
                let (id, at, input) = row?;
                if let Some(input) = input {
                    self.observe_input(id.clone(), input);
                }
                if let Some(at) = at {
                    self.observe(id, at);
                }
            }
            let mut incoming=db.prepare(&format!("SELECT {receipt_at},json_remove(item_json,'$.arguments.prompt') FROM thread_items NOT INDEXED WHERE CASE WHEN {receipt_at}>0 AND {receipt_at}>=?1 AND item_type='mcpToolCall' THEN instr(item_json,'send_message_to_thread')>0 AND json_valid(item_json) AND json_extract(item_json,'$.tool')='send_message_to_thread' ELSE 0 END"))?;
            for row in incoming.query_map([since], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
            })? {
                let (at, item) = row?;
                if let Some((target, received)) = serde_json::from_str::<Value>(&item)
                    .ok()
                    .and_then(|item| receipt(&item, at))
                {
                    self.observe_input(target.clone(), received);
                    self.observe(target, received);
                }
            }
            self.positions = positions;
            self.offsets = offsets;
            return Ok(rewound);
        }
        let scope = if updated.is_empty() {
            "thread_id=?1 AND rollout_ordinal>=?2"
        } else {
            "rowid IN (SELECT rowid FROM thread_items WHERE thread_id=?1 AND rollout_ordinal>=?2 UNION SELECT rowid FROM thread_items WHERE thread_id=?1 AND updated_at_ordinal>=?2)"
        };
        let mut activity=db.prepare(&format!("SELECT MAX({activity_at}),MAX(CASE WHEN item_type='userMessage' THEN created_at_ms END) FROM thread_items WHERE {scope} AND item_type IN ('userMessage','agentMessage','reasoning','commandExecution','fileChange','mcpToolCall','functionCallOutput','customToolCall','dynamicToolCall','imageView','webSearch','contextCompaction')"))?;
        let mut receipts=db.prepare(&format!("SELECT {receipt_at},json_remove(item_json,'$.arguments.prompt') FROM thread_items WHERE {scope} AND {receipt_at}>0 AND item_type='mcpToolCall' AND instr(item_json,'send_message_to_thread')>0 AND json_valid(item_json) AND json_extract(item_json,'$.tool')='send_message_to_thread'"))?;
        for (id, position) in &positions {
            let previous = if updated.is_empty() {
                0
            } else {
                self.positions.get(id).copied().unwrap_or(0)
            };
            if projected
                && self.positions.get(id) == Some(position)
                && self.offsets.get(id) == offsets.get(id)
            {
                continue;
            }
            // Projection ordinals include updates to an already-created tool item.
            let (at, input) = activity.query_row(rusqlite::params![id, previous], |row| {
                Ok((row.get::<_, Option<i64>>(0)?, row.get::<_, Option<i64>>(1)?))
            })?;
            if let Some(input) = input {
                self.observe_input(id.clone(), input);
            }
            if let Some(at) = at {
                self.observe(id.clone(), at);
            }
            let rows = receipts.query_map(rusqlite::params![id, previous], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })?;
            for row in rows {
                let (at, item) = row?;
                if let Some((target, received)) = serde_json::from_str::<Value>(&item)
                    .ok()
                    .and_then(|item| receipt(&item, at))
                {
                    self.observe_input(target.clone(), received);
                    self.observe(target, received);
                }
            }
        }
        self.positions = positions;
        self.offsets = offsets;
        Ok(false)
    }
}
fn projection_offsets(db: &Connection) -> rusqlite::Result<HashMap<String, i64>> {
    let has_offsets: bool = db.query_row("SELECT EXISTS(SELECT 1 FROM pragma_table_info('thread_history_projection_state') WHERE name='next_rollout_byte_offset')",[],|r|r.get(0))?;
    if !has_offsets {
        return Ok(HashMap::new());
    }
    let mut stmt = db.prepare(
        "SELECT thread_id,next_rollout_byte_offset FROM thread_history_projection_state",
    )?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
    rows.collect()
}
fn receipt(item: &Value, at: i64) -> Option<(String, i64)> {
    if item["server"] != "codex_app"
        || item["tool"] != "send_message_to_thread"
        || item["status"] != "completed"
        || !item["error"].is_null()
        || item["result"]["isError"] == true
    {
        return None;
    }
    if item["arguments"]["hostId"]
        .as_str()
        .is_some_and(|host| host != "local")
    {
        return None;
    }
    let target = item["arguments"]["threadId"].as_str()?;
    if target.is_empty() {
        return None;
    }
    let confirmed = item["result"]["content"].as_array()?.iter().any(|block| {
        block["text"]
            .as_str()
            .and_then(|text| serde_json::from_str::<Value>(text).ok())
            .is_some_and(|value| value["threadId"] == target)
    });
    confirmed.then(|| (target.to_string(), at))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pending_tool_metadata_does_not_advance_cold_or_incremental_activity() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE thread_items(thread_id TEXT,item_type TEXT,rollout_ordinal INTEGER,updated_at_ordinal INTEGER,created_at_ms INTEGER,completed_at_ms INTEGER,item_json TEXT);CREATE TABLE thread_history_projection_state(thread_id TEXT,next_rollout_ordinal INTEGER);
        INSERT INTO thread_history_projection_state VALUES('chat',1);INSERT INTO thread_history_projection_state VALUES('only-tool',1);
        INSERT INTO thread_items VALUES('chat','userMessage',0,0,1795881599000,NULL,'{}');
        INSERT INTO thread_items VALUES('only-tool','mcpToolCall',0,0,1795881601000,NULL,'{\"status\":\"inProgress\"}');").unwrap();
        let mut incremental = Dates::default();
        incremental.read(&db).unwrap();
        assert_eq!(
            incremental.get("only-tool"),
            0,
            "a lone tool placeholder supplies no activity boundary"
        );
        for (index, kind) in [
            "mcpToolCall",
            "commandExecution",
            "fileChange",
            "customToolCall",
            "dynamicToolCall",
            "imageView",
            "webSearch",
            "contextCompaction",
        ]
        .iter()
        .enumerate()
        {
            db.execute("INSERT INTO thread_items VALUES('chat',?1,?2,?2,1795881601000,NULL,'{\"status\":\"inProgress\"}')",rusqlite::params![kind,index+1]).unwrap();
        }
        db.execute("UPDATE thread_history_projection_state SET next_rollout_ordinal=10 WHERE thread_id='chat'",[]).unwrap();
        let mut cold = Dates::default();
        cold.read(&db).unwrap();
        incremental.read(&db).unwrap();
        assert_eq!(cold.get("chat"), 1795881599000);
        assert_eq!(
            incremental.get("chat"),
            1795881599000,
            "tool creation across midnight must not change the day"
        );
        db.execute("UPDATE thread_items SET completed_at_ms=1795881605000,updated_at_ordinal=10 WHERE thread_id='chat' AND item_type='mcpToolCall'",[]).unwrap();
        db.execute("UPDATE thread_history_projection_state SET next_rollout_ordinal=11 WHERE thread_id='chat'",[]).unwrap();
        incremental.read(&db).unwrap();
        let mut completed = Dates::default();
        completed.read(&db).unwrap();
        assert_eq!(incremental.get("chat"), 1795881605000);
        assert_eq!(
            completed.get("chat"),
            1795881605000,
            "a real result boundary advances both paths"
        );
        db.execute("INSERT INTO thread_items VALUES('chat','functionCallOutput',11,11,1795881606000,NULL,'{}')",[]).unwrap();
        db.execute("UPDATE thread_history_projection_state SET next_rollout_ordinal=12 WHERE thread_id='chat'",[]).unwrap();
        incremental.read(&db).unwrap();
        assert_eq!(
            incremental.get("chat"),
            1795881606000,
            "an output record is itself a result, not a placeholder"
        );
        db.execute_batch("ALTER TABLE thread_items DROP COLUMN updated_at_ordinal;UPDATE thread_items SET completed_at_ms=1795881607000 WHERE thread_id='chat' AND item_type='mcpToolCall';UPDATE thread_history_projection_state SET next_rollout_ordinal=13 WHERE thread_id='chat';").unwrap();
        incremental.read(&db).unwrap();
        assert_eq!(
            incremental.get("chat"),
            1795881607000,
            "legacy schemas without an update ordinal reread only the changed source"
        );
    }
    #[test]
    fn receipt_dates_follow_confirmed_delivery_without_starting_receiver_or_faking_user_input() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE thread_items(thread_id TEXT,item_type TEXT,rollout_ordinal INTEGER,updated_at_ordinal INTEGER,created_at_ms INTEGER,completed_at_ms INTEGER,item_json TEXT);CREATE TABLE thread_history_projection_state(thread_id TEXT,next_rollout_ordinal INTEGER);
        INSERT INTO thread_history_projection_state VALUES('sender',3);INSERT INTO thread_items VALUES('sender','userMessage',0,0,100,NULL,'{}');").unwrap();
        let item = serde_json::json!({"server":"codex_app","tool":"send_message_to_thread","status":"inProgress","arguments":{"threadId":"receiver"},"result":{"content":[{"text":"{\"threadId\":\"receiver\"}"}]}});
        db.execute(
            "INSERT INTO thread_items VALUES('sender','mcpToolCall',1,1,200,NULL,?1)",
            [item.to_string()],
        )
        .unwrap();
        let mut dates = Dates::default();
        dates.read(&db).unwrap();
        assert_eq!(dates.get("receiver"), 0);
        assert_eq!(dates.input_at("receiver"), 0);
        assert_eq!(dates.input_at("sender"), 100);
        let mut done = item;
        done["status"] = "completed".into();
        db.execute(
            "UPDATE thread_items SET item_json=?1 WHERE rollout_ordinal=1",
            [done.to_string()],
        )
        .unwrap();
        let mut no_end = Dates::default();
        no_end.read(&db).unwrap();
        assert_eq!(
            no_end.get("receiver"),
            0,
            "tool creation time is not proof of delivery time"
        );
        db.execute("UPDATE thread_items SET updated_at_ordinal=3,completed_at_ms=400,item_json=?1 WHERE rollout_ordinal=1",[done.to_string()]).unwrap();
        db.execute(
            "UPDATE thread_history_projection_state SET next_rollout_ordinal=4",
            [],
        )
        .unwrap();
        dates.read(&db).unwrap();
        assert_eq!(dates.get("receiver"), 400);
        assert_eq!(dates.get("sender"), 400);
        assert_eq!(dates.input_at("receiver"), 400);
        assert_eq!(
            dates.input_at("sender"),
            100,
            "a successful send is input to its receiver, not its sender"
        );
        let mut cold = Dates::default();
        cold.read(&db).unwrap();
        assert_eq!(cold.input_at("receiver"), 400);
        dates.read(&db).unwrap();
        assert_eq!(
            dates.get("receiver"),
            400,
            "no event or cursor change must not advance activity"
        );
        for patch in [
            serde_json::json!({"status":"failed"}),
            serde_json::json!({"error":"failure"}),
            serde_json::json!({"result":{"isError":true}}),
            serde_json::json!({"arguments":{"threadId":"receiver","hostId":"remote"}}),
        ] {
            let mut invalid = done.clone();
            for (k, v) in patch.as_object().unwrap() {
                invalid[k] = v.clone();
            }
            assert!(receipt(&invalid, 900).is_none());
        }
        db.execute_batch("INSERT INTO thread_items VALUES('receiver','userMessage',0,0,850,NULL,'{}');INSERT INTO thread_items VALUES('receiver','agentMessage',1,1,900,950,'{}');INSERT INTO thread_history_projection_state VALUES('receiver',2);").unwrap();
        dates.read(&db).unwrap();
        assert_eq!(
            dates.input_at("receiver"),
            850,
            "direct user input can supersede a receipt, while AI output is not input"
        );
        assert_eq!(dates.get("receiver"), 950);
        db.execute_batch("ALTER TABLE thread_items DROP COLUMN updated_at_ordinal;INSERT INTO thread_items VALUES('receiver','userMessage',2,975,NULL,'{}');UPDATE thread_history_projection_state SET next_rollout_ordinal=3 WHERE thread_id='receiver';").unwrap();
        dates.read(&db).unwrap();
        assert_eq!(
            dates.input_at("receiver"),
            975,
            "legacy incrementals retain the input definition"
        );
    }
    #[test]
    #[ignore = "reads real history into an isolated in-memory replay"]
    fn live_input_sort_replay() {
        let home = super::super::codex_home().unwrap();
        let db = Connection::open_with_flags(
            home.join("thread_history_1.sqlite"),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .unwrap();
        let ids = [
            "01a2223b-331f-73f2-a786-3a40a777ed71",
            "01a222b6-1ecf-7fb1-b9c5-196dc54efff2",
            "01a222b5-f421-7870-b0f1-686c66117fd1",
            "01a218a8-1572-7ee0-94f7-8f9140eb34d0",
        ];
        let at = |s: &str| {
            (time::OffsetDateTime::parse(s, &time::format_description::well_known::Rfc3339)
                .unwrap()
                .unix_timestamp_nanos()
                / 1_000_000) as i64
        };
        let cutoff = at("2026-11-29T18:16:30+08:00");
        let replay = Connection::open_in_memory().unwrap();
        replay.execute_batch("CREATE TABLE thread_items(thread_id TEXT,item_type TEXT,rollout_ordinal INTEGER,updated_at_ordinal INTEGER,created_at_ms INTEGER,completed_at_ms INTEGER,item_json TEXT);").unwrap();
        let mut rows=db.prepare("SELECT thread_id,item_type,rollout_ordinal,created_at_ms,CASE WHEN completed_at_ms<=?5 THEN completed_at_ms END,CASE WHEN item_type='userMessage' THEN '{}' ELSE json_remove(item_json,'$.arguments.prompt') END FROM thread_items WHERE created_at_ms<=?5 AND ((item_type='userMessage' AND thread_id IN (?1,?2,?3,?4)) OR (item_type='mcpToolCall' AND json_valid(item_json) AND json_extract(item_json,'$.tool')='send_message_to_thread' AND json_extract(item_json,'$.arguments.threadId') IN (?1,?2,?3,?4)))").unwrap();
        for row in rows
            .query_map(
                rusqlite::params![ids[0], ids[1], ids[2], ids[3], cutoff],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, i64>(3)?,
                        r.get::<_, Option<i64>>(4)?,
                        r.get::<_, String>(5)?,
                    ))
                },
            )
            .unwrap()
        {
            let (id, kind, ordinal, created, completed, item) = row.unwrap();
            replay
                .execute(
                    "INSERT INTO thread_items VALUES(?1,?2,?3,?3,?4,?5,?6)",
                    rusqlite::params![id, kind, ordinal, created, completed, item],
                )
                .unwrap();
        }
        let mut dates = Dates::default();
        dates.read(&replay).unwrap();
        assert_eq!(dates.input_at(ids[0]), at("2026-11-29T18:16:29.511+08:00"));
        assert_eq!(dates.input_at(ids[1]), at("2026-11-29T18:16:29.033+08:00"));
        for (index, stamp) in [
            (2, "2026-11-29T18:09:28+08:00"),
            (3, "2026-11-29T15:31:17+08:00"),
        ] {
            assert!((at(stamp)..at(stamp) + 1000).contains(&dates.input_at(ids[index])));
        }
        let mut order = ids.to_vec();
        order.sort_by_key(|id| std::cmp::Reverse(dates.input_at(id)));
        assert_eq!(order, ids);
        let users: i64 = replay
            .query_row(
                "SELECT COUNT(*) FROM thread_items WHERE thread_id=?1 AND item_type='userMessage'",
                [ids[1]],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(users, 0);
        for id in ids {
            let(count,user):(i64,Option<i64>)=replay.query_row("SELECT COUNT(*),MAX(created_at_ms) FROM thread_items WHERE thread_id=?1 AND item_type='userMessage'",[id],|r|Ok((r.get(0)?,r.get(1)?))).unwrap();
            if id == ids[2] {
                assert!(
                    (at("2026-11-29T12:55:06+08:00")..at("2026-11-29T12:55:07+08:00"))
                        .contains(&user.unwrap())
                );
            }
            println!(
                "historic input {id}: {}, direct users {count}, last direct {user:?}",
                dates.input_at(id)
            );
        }
        let mut current = Dates::default();
        current
            .refresh(&home.join("thread_history_1.sqlite"))
            .unwrap();
        let mut current_order = ids.to_vec();
        current_order.sort_by_key(|id| std::cmp::Reverse(current.input_at(id)));
        println!("current input capture {}", time::OffsetDateTime::now_utc());
        for id in current_order {
            println!("current input {id}: {}", current.input_at(id));
        }
    }
    #[test]
    #[ignore = "reads real projected history without changing Codex data"]
    fn live_activity_dates() {
        let home = super::super::codex_home().unwrap();
        let mut dates = Dates::default();
        let start = std::time::Instant::now();
        dates
            .refresh(&home.join("thread_history_1.sqlite"))
            .unwrap();
        println!(
            "initial projected activity scan: {:?}, {} threads",
            start.elapsed(),
            dates.values.len()
        );
        for id in [
            "01a1f8a1-50fa-7112-a44d-773e603880ec",
            "01a216de-584d-7332-ab96-ed30a191a8b5",
            "01a21c1b-1291-7613-92c5-515b3f347d33",
        ] {
            assert!(dates.get(id) > 0);
            println!("{id}: {}", dates.get(id));
        }
        let old = dates.values.clone();
        let start = std::time::Instant::now();
        dates
            .refresh(&home.join("thread_history_1.sqlite"))
            .unwrap();
        println!("unchanged cursor refresh: {:?}", start.elapsed());
        assert!(dates
            .values
            .iter()
            .all(|(id, at)| *at >= old.get(id).copied().unwrap_or(0)));
    }
}
