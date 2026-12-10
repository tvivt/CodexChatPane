use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde_json::{json, Map, Value};
use std::path::Path;

const FIELDS: [(&str, &str); 3] = [
    ("localProjectFolders", "project"),
    ("localChatFolders", "chat"),
    ("recycledChatFolders", "recycled_chat"),
];
pub(crate) fn write_layout(db: &Connection, layout: &Value) -> Result<(), String> {
    let mut extra = layout.as_object().ok_or("文件夹布局无效")?.clone();
    for (field, kind) in FIELDS {
        db.execute("DELETE FROM local_folders WHERE kind=?1", [kind])
            .map_err(|e| e.to_string())?;
        for (index, key) in layout[field]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .enumerate()
        {
            db.execute(
                "INSERT INTO local_folders VALUES(?1,?2,?3)",
                params![kind, key, index as i64],
            )
            .map_err(|e| e.to_string())?;
        }
        extra.remove(field);
    }
    let mut titles = std::collections::HashMap::new();
    {
        let mut stmt = db
            .prepare("SELECT chat_id,last_title FROM chat_prefs")
            .map_err(|e| e.to_string())?;
        for row in stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?
        {
            let (id, title) = row.map_err(|e| e.to_string())?;
            titles.insert(id, title);
        }
    }
    db.execute_batch(
        "DELETE FROM folder_project_order; DELETE FROM project_prefs; DELETE FROM chat_prefs;",
    )
    .map_err(|e| e.to_string())?;
    for (key, order) in layout["projectOrder"].as_object().into_iter().flatten() {
        db.execute(
            "INSERT INTO folder_project_order VALUES(?1,?2)",
            params![key, order.to_string()],
        )
        .map_err(|e| e.to_string())?;
    }
    for (id, pref) in layout["projects"].as_object().into_iter().flatten() {
        let starred = layout["starredProjectIds"]
            .as_array()
            .or(layout["pinnedProjectIds"].as_array())
            .is_some_and(|ids| ids.iter().any(|value| value.as_str() == Some(id)));
        db.execute(
            "INSERT INTO project_prefs VALUES(?1,?2,?3,?4,?5)",
            params![
                id,
                pref["folder"].as_str().unwrap_or(""),
                pref.get("folders").unwrap_or(&json!([])).to_string(),
                pref["order"].as_i64(),
                starred
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    for (id, pref) in layout["chats"].as_object().into_iter().flatten() {
        let pin = if layout["recentExcludedChatIds"]
            .as_array()
            .is_some_and(|ids| ids.iter().any(|value| value.as_str() == Some(id)))
        {
            "exclude"
        } else if layout["recentIncludedChatIds"]
            .as_array()
            .is_some_and(|ids| ids.iter().any(|value| value.as_str() == Some(id)))
        {
            "include"
        } else {
            ""
        };
        db.execute(
            "INSERT INTO chat_prefs VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![
                id,
                pref["folder"].as_str().unwrap_or(""),
                pref["starred"].as_bool().unwrap_or(false),
                pref["manualOrder"].as_i64(),
                pref["errorReadKey"].as_str().unwrap_or(""),
                pref["openedAt"].as_i64(),
                pin,
                pref["lastTitle"]
                    .as_str()
                    .or_else(|| titles.get(id).map(String::as_str))
                    .unwrap_or("")
            ],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(dynamic) = layout.get("dynamic") {
        db.execute("INSERT INTO dynamic_store VALUES(1,?1,?2) ON CONFLICT(id) DO UPDATE SET data_json=excluded.data_json,updated_at=excluded.updated_at",params![dynamic.to_string(),crate::usage::now()]).map_err(|e|e.to_string())?;
    }
    for field in ["projectOrder", "projects", "chats", "dynamic"] {
        extra.remove(field);
    }
    db.execute("INSERT INTO meta VALUES('folder_layout_extra',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[Value::Object(extra).to_string()]).map_err(|e|e.to_string())?;
    Ok(())
}
pub(crate) fn read_layout(db: &Connection) -> Result<Option<Value>, String> {
    let extra: Option<String> = db
        .query_row(
            "SELECT value FROM meta WHERE key='folder_layout_extra'",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some(extra) = extra else {
        return Ok(None);
    };
    let mut layout: Value = serde_json::from_str(&extra).map_err(|e| e.to_string())?;
    for (field, kind) in FIELDS {
        let mut stmt = db
            .prepare(
                "SELECT folder_key FROM local_folders WHERE kind=?1 ORDER BY sort_order,folder_key",
            )
            .map_err(|e| e.to_string())?;
        layout[field] = json!(stmt
            .query_map([kind], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?);
    }
    let mut orders = Map::new();
    let mut stmt = db
        .prepare("SELECT folder_key,order_json FROM folder_project_order")
        .map_err(|e| e.to_string())?;
    for row in stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?
    {
        let (key, body) = row.map_err(|e| e.to_string())?;
        orders.insert(key, serde_json::from_str(&body).map_err(|e| e.to_string())?);
    }
    layout["projectOrder"] = Value::Object(orders);
    let mut projects = Map::new();
    let mut stmt = db
        .prepare("SELECT project_id,folder,folders_json,sort_order FROM project_prefs")
        .map_err(|e| e.to_string())?;
    for row in stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<i64>>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?
    {
        let (id, folder, folders, order) = row.map_err(|e| e.to_string())?;
        let mut value = json!({"folder":folder,"folders":serde_json::from_str::<Value>(&folders).map_err(|e|e.to_string())?});
        if let Some(order) = order {
            value["order"] = json!(order);
        }
        projects.insert(id, value);
    }
    layout["projects"] = Value::Object(projects);
    let mut chats = Map::new();
    let mut stmt = db
        .prepare(
            "SELECT chat_id,folder,starred,manual_order,error_read_key,opened_at FROM chat_prefs",
        )
        .map_err(|e| e.to_string())?;
    for row in stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, bool>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, Option<i64>>(5)?,
            ))
        })
        .map_err(|e| e.to_string())?
    {
        let (id, folder, starred, order, error, opened) = row.map_err(|e| e.to_string())?;
        let mut value = json!({"folder":folder,"starred":starred});
        if let Some(order) = order {
            value["manualOrder"] = json!(order);
        }
        if !error.is_empty() {
            value["errorReadKey"] = json!(error);
        }
        if let Some(opened) = opened {
            value["openedAt"] = json!(opened);
        }
        chats.insert(id, value);
    }
    layout["chats"] = Value::Object(chats);
    let dynamic: Option<String> = db
        .query_row("SELECT data_json FROM dynamic_store WHERE id=1", [], |r| {
            r.get(0)
        })
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(body) = dynamic {
        layout["dynamic"] = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    }
    Ok(Some(layout))
}
pub(crate) fn save_layout(home: &Path, layout: &Value) -> Result<(), String> {
    let mut db = super::db::open(home)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    if read_layout(&tx)?.as_ref() != Some(layout) {
        write_layout(&tx, layout)?;
    }
    tx.commit().map_err(|e| e.to_string())
}
pub(crate) fn get(home: &Path) -> Result<Map<String, Value>, String> {
    let db = super::db::open(home)?;
    let mut out = Map::new();
    let mut stmt = db
        .prepare("SELECT key,value_json FROM ui_preferences")
        .map_err(|e| e.to_string())?;
    for row in stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?
    {
        let (key, body) = row.map_err(|e| e.to_string())?;
        out.insert(key, serde_json::from_str(&body).map_err(|e| e.to_string())?);
    }
    Ok(out)
}
pub(crate) fn patch(home: &Path, patch: &Map<String, Value>) -> Result<(), String> {
    let mut db = super::db::open(home)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    for (key, value) in patch {
        tx.execute("INSERT INTO ui_preferences VALUES(?1,?2,?3) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at WHERE value_json IS NOT excluded.value_json",params![key,value.to_string(),crate::usage::now()]).map_err(|e|e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())
}
pub(crate) fn patch_chat(home: &Path, id: &str, patch: &Map<String, Value>) -> Result<(), String> {
    if !crate::is_thread_id(id) {
        return Err("对话ID无效".into());
    }
    let columns = [
        ("folder", "folder"),
        ("starred", "starred"),
        ("manualOrder", "manual_order"),
        ("errorReadKey", "error_read_key"),
        ("openedAt", "opened_at"),
        ("lastTitle", "last_title"),
    ];
    if patch
        .keys()
        .any(|key| !columns.iter().any(|(field, _)| field == key) && key != "deleted")
    {
        return Err("对话偏好字段无效".into());
    }
    let mut db = super::db::open(home)?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    if patch.get("deleted").and_then(Value::as_bool) == Some(true) {
        tx.execute("DELETE FROM chat_prefs WHERE chat_id=?1", [id])
            .map_err(|e| e.to_string())?;
    } else {
        tx.execute("INSERT OR IGNORE INTO chat_prefs(chat_id) VALUES(?1)", [id])
            .map_err(|e| e.to_string())?;
        for (field, column) in columns {
            if let Some(value) = patch.get(field) {
                let value = match field {
                    "starred" => rusqlite::types::Value::Integer(i64::from(
                        value.as_bool().ok_or("星标值无效")?,
                    )),
                    "openedAt" | "manualOrder" => {
                        if value.is_null() {
                            rusqlite::types::Value::Null
                        } else {
                            rusqlite::types::Value::Integer(
                                value.as_i64().ok_or("对话顺序或时间无效")?,
                            )
                        }
                    }
                    _ => rusqlite::types::Value::Text(
                        value
                            .as_str()
                            .filter(|s| s.len() <= 16384)
                            .ok_or("对话偏好文本无效")?
                            .into(),
                    ),
                };
                tx.execute(
                    &format!(
                        "UPDATE chat_prefs SET {column}=?2 WHERE chat_id=?1 AND {column} IS NOT ?2"
                    ),
                    params![id, value],
                )
                .map_err(|e| e.to_string())?;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())
}
