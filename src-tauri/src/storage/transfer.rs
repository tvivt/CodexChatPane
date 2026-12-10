use rusqlite::{
    params_from_iter,
    types::{Value as SqlValue, ValueRef},
    Connection, OpenFlags, OptionalExtension, TransactionBehavior,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    io::Read,
    path::Path,
};

const MAX_BYTES: u64 = 128 * 1024 * 1024;
const ORGANIZATION: &[&str] = &[
    "local_folders",
    "folder_project_order",
    "project_prefs",
    "chat_prefs",
    "dynamic_store",
    "chat_parents",
];
const HISTORY: &[&str] = &[
    "computed_results",
    "quota_cards",
    "usage_requests",
    "usage_threads",
    "usage_indexed_ranges",
    "quota_samples",
    "quota_ack",
    "quota_notice_scan",
    "quota_notice_seen",
    "quota_derivations",
    "quota_event_alias",
    "quota_card_history",
    "quota_card_sync",
    "quota_log_files",
    "quota_log_months",
    "quota_log_range",
    "price_history",
];
pub(crate) const DATA_PREF_FIELDS: &[&str] = &[
    "openProjectId",
    "openProjectBranch",
    "openPinnedProjectIds",
    "openPinnedChatFolders",
    "archiveProjectIds",
    "projectId",
    "recentProjectOrder",
    "recentChatOrder",
    "recentPinnedChatOrder",
    "recentPinnedProjectOrder",
    "dynamicChatOrder",
    "chatProjectFilter",
    "recentExcludedProjectIds",
    "openFolders",
    "openChatFolders",
    "collapsedChatBranches",
    "openStructureChatBranches",
    "recentProjectDays",
    "recentCatalogThrough",
];
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DataFile {
    format: String,
    version: u32,
    tables: BTreeMap<String, Vec<Map<String, Value>>>,
    chat_titles: BTreeMap<String, String>,
    organization_extra: Value,
    #[serde(default)]
    organization_preferences: Map<String, Value>,
}

pub(crate) fn config_only(mut value: Value) -> Value {
    for field in ["layout", "preferences"] {
        if let Some(layout) = value.get_mut(field).and_then(Value::as_object_mut) {
            for key in DATA_PREF_FIELDS {
                layout.remove(*key);
            }
            if let Some(v) = layout
                .get_mut("allChatsControls")
                .and_then(Value::as_object_mut)
            {
                v.remove("recentExcludedProjectIds");
            }
            if let Some(v) = layout
                .get_mut("allChatsDates")
                .and_then(Value::as_object_mut)
            {
                v.remove("recentProjectDays");
            }
        }
    }
    if let Some(root) = value.as_object_mut() {
        root.remove("folders");
        root.remove("dynamic");
    }
    value
}

fn table_rows(db: &Connection, table: &str) -> Result<Vec<Map<String, Value>>, String> {
    let mut stmt = db
        .prepare(&format!("SELECT * FROM {table}"))
        .map_err(|e| e.to_string())?;
    let cols = stmt
        .column_names()
        .iter()
        .map(|c| c.to_string())
        .collect::<Vec<_>>();
    let mut out = Vec::new();
    let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut value = Map::new();
        for (index, col) in cols.iter().enumerate() {
            let cell = match row.get_ref(index).map_err(|e| e.to_string())? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(n) => json!(n),
                ValueRef::Real(n) => json!(n),
                ValueRef::Text(bytes) => Value::String(
                    std::str::from_utf8(bytes)
                        .map_err(|e| e.to_string())?
                        .into(),
                ),
                ValueRef::Blob(_) => return Err("数据中出现不支持的二进制字段".into()),
            };
            value.insert(col.clone(), cell);
        }
        out.push(value);
    }
    Ok(out)
}
fn local_titles(home: &Path) -> Result<BTreeMap<String, String>, String> {
    let db = Connection::open_with_flags(
        home.join("state_5.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .map_err(|e| e.to_string())?;
    let title = crate::source::thread_title_expression(&db)?;
    let mut stmt = db
        .prepare(&format!("SELECT id,{title} FROM threads"))
        .map_err(|e| e.to_string())?;
    let result = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<BTreeMap<_, _>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(result)
}
pub(crate) fn export(home: &Path, path: &Path) -> Result<(), String> {
    if path
        .extension()
        .and_then(|v| v.to_str())
        .is_none_or(|v| !v.eq_ignore_ascii_case("json"))
        || path
            .file_name()
            .is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("folders.json"))
    {
        return Err("请选择独立的 JSON 导出文件".into());
    }
    if path.exists()
        && std::fs::symlink_metadata(path)
            .map_err(|e| e.to_string())?
            .file_type()
            .is_symlink()
    {
        return Err("不能覆盖链接文件".into());
    }
    let db = super::db::open(home)?;
    db.execute_batch("BEGIN").map_err(|e| e.to_string())?;
    let mut file = DataFile {
        format: "CodexChatPane.data".into(),
        version: 2,
        tables: BTreeMap::new(),
        chat_titles: BTreeMap::new(),
        organization_extra: json!({}),
        organization_preferences: Map::new(),
    };
    for table in ORGANIZATION.iter().chain(HISTORY) {
        let mut rows = table_rows(&db, table)?;
        for row in &mut rows {
            if ["usage_threads", "usage_requests", "quota_log_files"].contains(table) {
                if row.contains_key("source") {
                    row.insert("source".into(), json!(""));
                }
                if row.contains_key("signature") {
                    row.insert("signature".into(), json!(""));
                }
            }
            let title = if *table == "chat_prefs" {
                Some(("chat_id", "last_title"))
            } else if *table == "usage_threads" {
                Some(("thread_id", "title"))
            } else {
                None
            };
            if let Some((id, title)) = title {
                if let (Some(id), Some(title)) = (
                    row[id].as_str(),
                    row[title].as_str().filter(|v| !v.is_empty()),
                ) {
                    file.chat_titles.insert(id.into(), title.into());
                }
            }
        }
        file.tables.insert((*table).into(), rows);
    }
    let extra: Option<String> = db
        .query_row(
            "SELECT value FROM meta WHERE key='folder_layout_extra'",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    file.organization_extra =
        serde_json::from_str(extra.as_deref().unwrap_or("{}")).map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT key,value_json FROM ui_preferences")
        .map_err(|e| e.to_string())?;
    for row in stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?
    {
        let (key, body) = row.map_err(|e| e.to_string())?;
        let value: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
        if DATA_PREF_FIELDS.contains(&key.as_str()) {
            file.organization_preferences.insert(key, value);
        } else if key == "allChatsControls" {
            if let Some(value) = value.get("recentExcludedProjectIds") {
                file.organization_preferences
                    .insert("allChatsControlsProjectIds".into(), value.clone());
            }
        } else if key == "allChatsDates" {
            if let Some(value) = value.get("recentProjectDays") {
                file.organization_preferences
                    .insert("allChatsDatesProjectDays".into(), value.clone());
            }
        }
    }
    file.chat_titles
        .extend(local_titles(home).unwrap_or_default());
    db.execute_batch("COMMIT").map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec_pretty(&file).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("数据文件超过 128 MiB".into());
    }
    std::fs::write(path, bytes).map_err(|e| e.to_string())
}
fn read(path: &Path) -> Result<(DataFile, String), String> {
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    if file.metadata().map_err(|e| e.to_string())?.len() > MAX_BYTES {
        return Err("数据文件超过 128 MiB".into());
    }
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("数据文件超过 128 MiB".into());
    }
    let hash = format!("{:x}", Sha256::digest(&bytes));
    let mut data: DataFile = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    if data.format != "CodexChatPane.data" || ![1,2].contains(&data.version) {
        return Err("不支持的数据文件版本".into());
    }
    if data.version==1 {
        data.tables.entry("computed_results".into()).or_default();data.tables.entry("quota_cards".into()).or_default();
        let points:BTreeMap<_,_>=data.tables.get("quota_samples").into_iter().flatten().filter_map(|r|Some((r["id"].as_i64()?.to_string(),r["at"].as_i64()?.to_string()))).collect();
        for table in ["quota_ack","quota_notice_seen","quota_event_alias"] {
            for row in data.tables.get_mut(table).into_iter().flatten(){
                for field in ["event_id","old_id"] {
                    if let Some(Value::String(id))=row.get_mut(field){
                        if !id.starts_with('-') {let (head,tail)=id.split_once('-').map_or((id.as_str(),String::new()),|(a,b)|(a,format!("-{b}")));if let Some(at)=points.get(head){*id=format!("{at}{tail}");}}
                    }
                }
            }
        }
    }
    // Derivations are local recognizer state, never portable event identity.
    if let Some(rows)=data.tables.get_mut("quota_derivations"){rows.clear();}
    if ORGANIZATION
        .iter()
        .chain(HISTORY)
        .any(|table| !data.tables.contains_key(*table))
        || data
            .tables
            .keys()
            .any(|t| !ORGANIZATION.contains(&t.as_str()) && !HISTORY.contains(&t.as_str()))
    {
        return Err("数据表清单不完整或无效".into());
    }
    if !data.organization_extra.is_object() {
        return Err("组织数据格式无效".into());
    }
    validate_preferences(&data.organization_preferences)?;
    Ok((data, hash))
}
fn validate_preferences(prefs: &Map<String, Value>) -> Result<(), String> {
    for (key, value) in prefs {
        let valid = match key.as_str() {
            "openProjectId" | "openProjectBranch" | "projectId" => value.is_string(),
            "recentCatalogThrough" => {
                value.is_null() || value.as_f64().is_some_and(|n| n.is_finite() && n >= 0.0)
            }
            "chatProjectFilter" => {
                value.is_null()
                    || value
                        .as_array()
                        .is_some_and(|a| a.iter().all(Value::is_string))
            }
            "recentProjectDays" | "allChatsDatesProjectDays" => {
                value.as_object().is_some_and(|m| {
                    m.values().all(|v| {
                        v.as_u64().is_some()
                            || v.as_array()
                                .is_some_and(|a| a.len() == 2 && a.iter().all(Value::is_string))
                    })
                })
            }
            key if DATA_PREF_FIELDS.contains(&key) || key == "allChatsControlsProjectIds" => value
                .as_array()
                .is_some_and(|a| a.iter().all(Value::is_string)),
            _ => false,
        };
        if !valid {
            return Err(format!("组织偏好格式无效：{key}"));
        }
    }
    Ok(())
}
fn columns(db: &Connection, table: &str) -> Result<(Vec<String>, Vec<String>), String> {
    let mut stmt = db
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(1)?, r.get::<_, i64>(5)?)))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let mut primary = rows.iter().filter(|r| r.1 > 0).cloned().collect::<Vec<_>>();
    primary.sort_by_key(|r| r.1);
    Ok((
        rows.into_iter().map(|r| r.0).collect(),
        primary.into_iter().map(|r| r.0).collect(),
    ))
}
fn sql_value(v: &Value) -> Result<SqlValue, String> {
    Ok(match v {
        Value::Null => SqlValue::Null,
        Value::String(s) => SqlValue::Text(s.clone()),
        Value::Number(n) => {
            if let Some(v) = n.as_i64() {
                SqlValue::Integer(v)
            } else {
                return Err("数据数字超出整数范围".into());
            }
        }
        _ => return Err("数据字段类型无效".into()),
    })
}
fn parents(home: &Path, data: &DataFile) -> Result<(), String> {
    let mut edges = BTreeMap::new();
    for row in &data.tables["chat_parents"] {
        let child = row
            .get("child")
            .and_then(Value::as_str)
            .filter(|v| crate::is_thread_id(v))
            .ok_or("对话树ID无效")?;
        let parent = row
            .get("parent")
            .and_then(Value::as_str)
            .filter(|v| crate::is_thread_id(v))
            .ok_or("对话树ID无效")?;
        if edges.insert(child, parent).is_some() {
            return Err("对话树包含重复节点".into());
        }
    }
    let ids: HashSet<String> = edges
        .iter()
        .flat_map(|(child, parent)| [child.to_string(), parent.to_string()])
        .collect();
    for child in edges.keys() {
        let mut seen = HashSet::new();
        let mut current = Some(*child);
        while let Some(id) = current {
            if !seen.insert(id) {
                return Err("对话树存在循环".into());
            }
            current = edges.get(id).copied();
        }
    }
    if !ids.is_empty() && home.join("state_5.sqlite").is_file() {
        let (projects, _) = crate::source::chat_project_memberships(home, &ids)?;
        for (child, parent) in edges {
            if let (Some(a), Some(b)) = (projects.get(child), projects.get(parent)) {
                if a != b || a == "synthetic:uncategorized" {
                    return Err("对话树存在跨项目挂载".into());
                }
            }
        }
    }
    Ok(())
}
fn conflicts(db: &Connection, table: &str, rows: &[Map<String, Value>]) -> Result<usize, String> {
    let (cols, keys) = columns(db, table)?;
    let mut count = 0;
    let mut seen = HashSet::new();
    for row in rows {
        if row.len() != cols.len() || cols.iter().any(|c| !row.contains_key(c)) {
            return Err(format!("{table} 字段不完整"));
        }
        for cell in row.values() {
            sql_value(cell)?;
        }
        if table=="quota_samples" {
            let different:bool=db.query_row("SELECT EXISTS(SELECT 1 FROM quota_samples WHERE account=?1 AND at=?2 AND data<>?3)",rusqlite::params![row["account"].as_str(),row["at"].as_i64(),row["data"].as_str()],|r|r.get(0)).map_err(|e|e.to_string())?;
            count+=usize::from(different);continue;
        }
        if ["quota_derivations","computed_results"].contains(&table){continue;}
        let identity = keys
            .iter()
            .map(|k| row[k].to_string())
            .collect::<Vec<_>>()
            .join("|");
        if !seen.insert(identity) {
            return Err(format!("{table} 有重复主键"));
        }
        if ORGANIZATION.contains(&table) {
            continue;
        }
        let where_sql = keys
            .iter()
            .map(|k| format!("{k} IS ?"))
            .collect::<Vec<_>>()
            .join(" AND ");
        let values = keys
            .iter()
            .map(|k| sql_value(&row[k]))
            .collect::<Result<Vec<_>, _>>()?;
        let old: Option<Vec<SqlValue>> = db
            .query_row(
                &format!("SELECT {} FROM {table} WHERE {where_sql}", cols.join(",")),
                params_from_iter(values),
                |r| (0..cols.len()).map(|i| r.get(i)).collect(),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some(old) = old {
            let incoming=cols.iter().map(|c|sql_value(&row[c])).collect::<Result<Vec<_>,_>>()?;
            if cols.iter().enumerate().any(|(i,column)|!matches!(column.as_str(),"source"|"signature")&&old[i]!=incoming[i]) {
                count += 1;
            }
        }
    }
    Ok(count)
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Preview {
    content_hash: String,
    missing_count: usize,
    sample_missing_titles: Vec<String>,
    archived_usage_only_count: usize,
    catalog_unavailable: bool,
    conflict_count: usize,
}
pub(crate) fn inspect(home: &Path, path: &Path) -> Result<Preview, String> {
    let (data, hash) = read(path)?;
    let db = super::db::open(home)?;
    parents(home, &data)?;
    let mut conflict_count = 0;
    for (table, rows) in &data.tables {
        conflict_count += conflicts(&db, table, rows)?;
    }
    let local = local_titles(home);
    let unavailable = local.is_err();
    let local = local.unwrap_or_default();
    let mut org = HashSet::new();
    for row in &data.tables["chat_prefs"] {
        if let Some(id) = row["chat_id"].as_str() {
            org.insert(id.to_string());
        }
    }
    for row in &data.tables["chat_parents"] {
        for field in ["child", "parent"] {
            if let Some(id) = row[field].as_str() {
                org.insert(id.to_string());
            }
        }
    }
    fn collect(v: &Value, ids: &mut HashSet<String>) {
        match v {
            Value::String(s) if crate::is_thread_id(s) => {
                ids.insert(s.clone());
            }
            Value::Array(a) => {
                for v in a {
                    collect(v, ids);
                }
            }
            Value::Object(m) => {
                for (k, v) in m {
                    if crate::is_thread_id(k) {
                        ids.insert(k.clone());
                    }
                    collect(v, ids);
                }
            }
            _ => {}
        }
    }
    for field in ["recentIncludedChatIds", "recentExcludedChatIds"] {
        collect(&data.organization_extra[field], &mut org);
    }
    for field in [
        "recentChatOrder",
        "recentPinnedChatOrder",
        "dynamicChatOrder",
    ] {
        if let Some(value) = data.organization_preferences.get(field) {
            collect(value, &mut org);
        }
    }
    for row in &data.tables["dynamic_store"] {
        if let Some(body) = row["data_json"].as_str() {
            let value: Value = serde_json::from_str(body).map_err(|e| e.to_string())?;
            for id in value["members"]["chats"]
                .as_object()
                .into_iter()
                .flatten()
                .map(|(key, _)| key)
            {
                if crate::is_thread_id(id) {
                    org.insert(id.clone());
                }
            }
            for (scope, view) in value["views"].as_object().into_iter().flatten() {
                if scope != "projects" {
                    collect(&view["order"], &mut org);
                    for ids in view["orders"]
                        .as_object()
                        .into_iter()
                        .flatten()
                        .map(|(_, value)| value)
                    {
                        collect(ids, &mut org);
                    }
                }
            }
        }
    }
    let mut missing = org
        .iter()
        .filter(|id| !local.contains_key(*id))
        .cloned()
        .collect::<Vec<_>>();
    missing.sort();
    let old_usage = data.tables["usage_threads"]
        .iter()
        .filter_map(|r| r["thread_id"].as_str())
        .filter(|id| !org.contains(*id) && !local.contains_key(*id))
        .collect::<HashSet<_>>()
        .len();
    Ok(Preview {
        content_hash: hash,
        missing_count: missing.len(),
        sample_missing_titles: missing
            .iter()
            .take(3)
            .map(|id| {
                data.chat_titles
                    .get(id)
                    .filter(|t| !t.is_empty())
                    .cloned()
                    .unwrap_or_else(|| format!("[{}]", id.chars().take(4).collect::<String>()))
            })
            .collect(),
        archived_usage_only_count: old_usage,
        catalog_unavailable: unavailable,
        conflict_count,
    })
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Summary {
    inserted: usize,
    conflicts: usize,
    backup_path: String,
}
pub(crate) fn apply(home: &Path, path: &Path, expected_hash: &str) -> Result<Summary, String> {
    let (data, hash) = read(path)?;
    if hash != expected_hash {
        return Err("文件内容已变化，请重新预检".into());
    }
    let mut db = super::db::open(home)?;
    parents(home, &data)?;
    for (table, rows) in &data.tables {
        conflicts(&db, table, rows)?;
    }
    let backup = super::paths::data_dir(home)
        .join(format!("pane.sqlite.before-import-{}", crate::usage::now()));
    db.execute("VACUUM INTO ?1", [backup.to_string_lossy().as_ref()])
        .map_err(|e| e.to_string())?;
    let tx = db
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    parents(home, &data)?;
    let mut summary = Summary {
        inserted: 0,
        conflicts: 0,
        backup_path: backup.to_string_lossy().into(),
    };
    for table in ORGANIZATION.iter().chain(HISTORY) {
        if *table=="quota_derivations"{continue;}
        let rows = &data.tables[*table];
        summary.conflicts += conflicts(&tx, table, rows)?;
        if ORGANIZATION.contains(table) {
            tx.execute(&format!("DELETE FROM {table}"), [])
                .map_err(|e| e.to_string())?;
        }
        let (cols, _) = columns(&tx, table)?;
        let sql = format!(
            "INSERT INTO {table}({}) VALUES({}) ON CONFLICT DO NOTHING",
            cols.join(","),
            vec!["?"; cols.len()].join(",")
        );
        for row in rows {
            if *table=="quota_samples" {
                if conflicts(&tx,table,std::slice::from_ref(row))?>0 {continue;}
                let (account,at,data)=(row["account"].as_str().ok_or("额度账号无效")?,row["at"].as_i64().ok_or("额度时间无效")?,row["data"].as_str().ok_or("额度数据无效")?);
                let existing:Option<i64>=tx.query_row("SELECT id FROM quota_samples WHERE account=?1 AND at=?2 AND data=?3",rusqlite::params![account,at,data],|r|r.get(0)).optional().map_err(|e|e.to_string())?;
                if let Some(id)=existing {tx.execute("UPDATE quota_samples SET until=MAX(until,?2) WHERE id=?1",rusqlite::params![id,row["until"].as_i64()]).map_err(|e|e.to_string())?;}
                else{summary.inserted+=tx.execute("INSERT INTO quota_samples(at,until,account,data) VALUES(?1,?2,?3,?4)",rusqlite::params![at,row["until"].as_i64(),account,data]).map_err(|e|e.to_string())?;}
                continue;
            }
            let values = cols
                .iter()
                .map(|c| {
                    if *table=="chat_prefs" && c=="last_title" && row[c].as_str()==Some("") {
                        if let Some(title)=row["chat_id"].as_str().and_then(|id|data.chat_titles.get(id)){return Ok(SqlValue::Text(title.clone()));}
                    }
                    sql_value(&row[c])
                })
                .collect::<Result<Vec<_>, _>>()?;
            summary.inserted += tx
                .execute(&sql, params_from_iter(values))
                .map_err(|e| e.to_string())?;
        }
    }
    tx.execute("INSERT INTO meta VALUES('folder_layout_extra',?1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[data.organization_extra.to_string()]).map_err(|e|e.to_string())?;
    for key in DATA_PREF_FIELDS {
        tx.execute("DELETE FROM ui_preferences WHERE key=?1", [*key])
            .map_err(|e| e.to_string())?;
    }
    for (key, value) in &data.organization_preferences {
        let (key, value) = match key.as_str() {
            "allChatsControlsProjectIds" | "allChatsDatesProjectDays" => {
                let (field, child) = if key == "allChatsControlsProjectIds" {
                    ("allChatsControls", "recentExcludedProjectIds")
                } else {
                    ("allChatsDates", "recentProjectDays")
                };
                let old: Option<String> = tx
                    .query_row(
                        "SELECT value_json FROM ui_preferences WHERE key=?1",
                        [field],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;
                let mut old: Value = serde_json::from_str(old.as_deref().unwrap_or("{}"))
                    .map_err(|e| e.to_string())?;
                old[child] = value.clone();
                (field, old)
            }
            key if DATA_PREF_FIELDS.contains(&key) => (key, value.clone()),
            _ => return Err("数据文件包含非组织偏好字段".into()),
        };
        tx.execute("INSERT INTO ui_preferences VALUES(?1,?2,?3) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at",rusqlite::params![key,value.to_string(),crate::usage::now()]).map_err(|e|e.to_string())?;
    }
    tx.execute("UPDATE meta SET value=CAST(CAST(value AS INTEGER)+1 AS TEXT) WHERE key='chat_tree_revision'",[]).map_err(|e|e.to_string())?;
    tx.execute("DELETE FROM quota_derivations",[]).map_err(|e|e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[ignore="explicit round trip of a marked copied home"]
    fn copied_database_export_import_round_trip(){
        let home=std::path::PathBuf::from(std::env::var("PANE_STORAGE_BENCH_HOME").unwrap());assert!(home.join(".storage-benchmark").is_file());
        let path=home.join("database-round-trip.json");export(&home,&path).unwrap();
        let target=tempfile::tempdir().unwrap();let view=inspect(target.path(),&path).unwrap();let result=apply(target.path(),&path,&view.content_hash).unwrap();assert_eq!(result.conflicts,0);
        let original=super::super::db::open(&home).unwrap();let imported=super::super::db::open(target.path()).unwrap();
        for table in ORGANIZATION.iter().chain(HISTORY){
            let clean=|db:&Connection|{let mut rows=table_rows(db,table).unwrap();for row in &mut rows{row.remove("source");row.remove("signature");}let mut rows=rows.iter().map(|r|serde_json::to_string(r).unwrap()).collect::<Vec<_>>();rows.sort();rows};
            assert_eq!(clean(&original),clean(&imported),"{table}");
        }
        let second=inspect(target.path(),&path).unwrap();assert_eq!(second.conflict_count,0,"cleared local source signatures are not data conflicts");
        println!("STORAGE_ROUND_TRIP bytes={} tables={} inserted={}",std::fs::metadata(path).unwrap().len(),ORGANIZATION.len()+HISTORY.len(),result.inserted);
    }
    fn sample(count: usize) -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let db = super::super::db::open(dir.path()).unwrap();
        let mut layout = json!({"localProjectFolders":["Tools"],"localChatFolders":[],"recycledChatFolders":[],"projectOrder":{},"projects":{},"chats":{}});
        for i in 0..count {
            layout["chats"][format!("01a21c1b-1291-7613-92c5-{i:012x}")] =
                json!({"folder":"","starred":true,"lastTitle":format!("Title {i}")});
        }
        super::super::prefs::write_layout(&db, &layout).unwrap();
        let path = dir.path().join("data.json");
        export(dir.path(), &path).unwrap();
        (dir, path)
    }
    #[test]
    fn preflight_lists_up_to_three_titles_and_binds_exact_file() {
        for n in [0, 1, 3, 5] {
            let (dir, path) = sample(n);
            let view = inspect(dir.path(), &path).unwrap();
            assert_eq!(view.missing_count, n);
            assert_eq!(view.sample_missing_titles.len(), n.min(3));
            let mut bytes = std::fs::read(&path).unwrap();
            bytes.push(b' ');
            std::fs::write(&path, bytes).unwrap();
            assert!(apply(dir.path(), &path, &view.content_hash)
                .unwrap_err()
                .contains("变化"));
        }
    }
    #[test]
    fn organization_replaces_history_conflicts_preserve_local_and_no_cache_exports() {
        let (source, path) = sample(1);
        let target = tempfile::tempdir().unwrap();
        let db = super::super::db::open(source.path()).unwrap();
        db.execute("INSERT INTO quota_samples VALUES(1,1,1,'a','{}')", [])
            .unwrap();
        export(source.path(), &path).unwrap();
        let db = super::super::db::open(target.path()).unwrap();
        db.execute("INSERT INTO quota_samples VALUES(1,2,2,'a','{}')", [])
            .unwrap();
        let view = inspect(target.path(), &path).unwrap();
        assert_eq!(view.conflict_count, 0,"sample IDs are local; different observation times are merged");
        let summary = apply(target.path(), &path, &view.content_hash).unwrap();
        assert_eq!(summary.conflicts, 0);
        assert_eq!(db.query_row("SELECT COUNT(*) FROM quota_samples",[],|r|r.get::<_,i64>(0)).unwrap(),2);
        assert_eq!(
            db.query_row("SELECT at FROM quota_samples WHERE id=1", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            db.query_row("SELECT count(*) FROM chat_prefs", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
        let (data, _) = read(&path).unwrap();
        assert!(!data.tables.contains_key("usage_log_analysis"));
        assert!(!data.tables.contains_key("ui_preferences"));
    }
    #[test]
    fn cyclic_tree_is_rejected_without_changing_organization() {
        let (dir, path) = sample(0);
        let (mut data, _) = read(&path).unwrap();
        let a = "01a21c1b-1291-7613-92c5-515b3f347d33";
        let b = "01a1f8a1-50fa-7112-a44d-773e603880ec";
        data.tables.insert(
            "chat_parents".into(),
            vec![
                json!({"child":a,"parent":b}).as_object().unwrap().clone(),
                json!({"child":b,"parent":a}).as_object().unwrap().clone(),
            ],
        );
        std::fs::write(&path, serde_json::to_vec(&data).unwrap()).unwrap();
        assert!(inspect(dir.path(), &path).is_err());
        assert_eq!(
            super::super::db::open(dir.path())
                .unwrap()
                .query_row("SELECT count(*) FROM chat_parents", [], |r| r
                    .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn organization_preferences_and_sample_conflicts_are_safe() {
        let (source, path) = sample(1);
        let target = tempfile::tempdir().unwrap();
        let db = super::super::db::open(source.path()).unwrap();
        db.execute(
            "INSERT INTO ui_preferences VALUES('recentChatOrder',?1,0)",
            [json!(["01a21c1b-1291-7613-92c5-000000000000"]).to_string()],
        )
        .unwrap();
        db.execute(
            "INSERT INTO ui_preferences VALUES('recentProjectOrder',?1,0)",
            [json!(["01a21c1b-1291-7613-92c5-000000000001"]).to_string()],
        )
        .unwrap();
        db.execute("INSERT INTO quota_samples VALUES(1,1,1,'a','{}')", [])
            .unwrap();
        db.execute("INSERT INTO quota_ack VALUES('1')", []).unwrap();
        db.execute("INSERT INTO quota_notice_seen VALUES('a','2')", []).unwrap();
        export(source.path(), &path).unwrap();
        let target_db = super::super::db::open(target.path()).unwrap();
        target_db
            .execute("INSERT INTO quota_samples VALUES(1,2,2,'a','{}')", [])
            .unwrap();
        let view = inspect(target.path(), &path).unwrap();
        assert_eq!(view.missing_count, 1, "project UUID is not a missing chat");
        let result = apply(target.path(), &path, &view.content_hash).unwrap();
        assert_eq!(result.conflicts, 0);
        assert_eq!(
            target_db
                .query_row("SELECT count(*) FROM quota_ack", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        assert_eq!(
            target_db
                .query_row(
                    "SELECT value_json FROM ui_preferences WHERE key='recentChatOrder'",
                    [],
                    |r| r.get::<_, String>(0)
                )
                .unwrap(),
            json!(["01a21c1b-1291-7613-92c5-000000000000"]).to_string()
        );
        let config = config_only(
            json!({"layout":{"recentChatOrder":["id"],"recentChatSort":"custom","allChatsDates":{"chatDays":0,"recentProjectDays":{"p":7}}},"folders":{}}),
        );
        assert!(config["layout"].get("recentChatOrder").is_none());
        assert!(config.get("folders").is_none());
        assert_eq!(config["layout"]["recentChatSort"], "custom");
        assert!(config["layout"]["allChatsDates"]
            .get("recentProjectDays")
            .is_none());
        let (mut data, _) = read(&path).unwrap();
        data.organization_preferences
            .insert("recentChatOrder".into(), json!(4));
        std::fs::write(&path, serde_json::to_vec(&data).unwrap()).unwrap();
        assert!(inspect(target.path(), &path).is_err());
        assert!(export(source.path(), &super::super::paths::db_path(source.path())).is_err());
    }
}
