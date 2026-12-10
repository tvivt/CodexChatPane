use crate::{is_thread_id, source};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::Path,
};

pub(crate) const FILE: &str = "pane.sqlite";
type Parents = BTreeMap<String, String>;

#[derive(Debug, Serialize)]
pub(crate) struct Error {
    code: &'static str,
    message: String,
}

impl Error {
    fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Self::new("storage_unavailable", error.to_string())
    }
}

#[derive(Default, Serialize)]
pub(crate) struct View {
    revision: u32,
    parents: Parents,
}

fn read(connection: &Connection) -> rusqlite::Result<View> {
    let revision = connection.query_row("SELECT CAST(value AS INTEGER) FROM meta WHERE key='chat_tree_revision'",[],|row|row.get(0))?;
    if revision == 0 {
        return Ok(View::default());
    }
    let mut statement = connection.prepare("SELECT child, parent FROM chat_parents")?;
    let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(View {
        revision,
        parents: rows.collect::<rusqlite::Result<_>>()?,
    })
}

pub(crate) fn view(home: &Path) -> Result<View, Error> {
    let mut db = crate::storage::db::open(home).map_err(|e|Error::new("storage_unavailable",e))?;
    let tx = db.transaction()?;
    let result = read(&tx)?;
    tx.commit()?;
    Ok(result)
}

fn write(
    home: &Path,
    edit: impl FnOnce(&View) -> Result<Parents, Error>,
) -> Result<View, Error> {
    let mut db = crate::storage::db::open(home).map_err(|e|Error::new("storage_unavailable",e))?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    tx.execute(
        "CREATE TABLE IF NOT EXISTS chat_parents(child TEXT PRIMARY KEY, parent TEXT NOT NULL)",
        [],
    )?;
    let mut result = read(&tx)?;
    let edits = edit(&result)?;
    if !edits.is_empty() {
        for (child, parent) in edits {
            if parent.is_empty() {
                tx.execute("DELETE FROM chat_parents WHERE child=?1", [&child])?;
                result.parents.remove(&child);
            } else {
                tx.execute(
                    "INSERT OR REPLACE INTO chat_parents VALUES (?1,?2)",
                    params![child, parent],
                )?;
                result.parents.insert(child, parent);
            }
        }
        result.revision += 1;
        tx.execute("UPDATE meta SET value=?1 WHERE key='chat_tree_revision'",[result.revision.to_string()])?;
    }
    tx.commit()?;
    Ok(result)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Attach {
    parent_id: String,
    chat_ids: Vec<String>,
}

#[derive(Clone, Copy)]
pub(crate) enum Operation<'a> {
    Attach(&'a str, bool),
    Top,
    Dissolve { all: bool, revision: u32 },
}

fn memberships(home: &Path, ids: &HashSet<String>) -> Result<source::ChatTreeMemberships, Error> {
    source::chat_project_memberships(home, ids)
        .map_err(|error| Error::new("source_unavailable", error))
}

pub(crate) fn change(
    home: &Path,
    ids: Vec<String>,
    operation: Operation<'_>,
) -> Result<(View, Vec<String>, Vec<String>), Error> {
    if ids.is_empty()
        || ids.len() > 4096
        || ids.iter().any(|id| !is_thread_id(id))
        || matches!(operation, Operation::Attach(id, _) if !is_thread_id(id))
    {
        return Err(Error::new(
            "invalid_params",
            "Supply a parent ID and 1–4096 valid chat IDs for chat.attach.",
        ));
    }
    let mut selected = HashSet::new();
    let ids: Vec<_> = ids
        .into_iter()
        .filter(|id| selected.insert(id.clone()))
        .collect();
    let mut changed = Vec::new();
    let view = write(home, |view| {
        if matches!(operation, Operation::Dissolve { revision, .. } if revision != view.revision) {
            return Err(Error::new("tree_changed", "The chat tree changed. Reopen the menu."));
        }
        let parents = &view.parents;
        let mut edits = Parents::new();
        let mut required = selected.clone();
        let mut targets = HashSet::new();
        let mut covered = HashSet::new();
        let mut independent = HashSet::new();
        let mut dissolve_roots = Vec::new();
        for id in &ids {
            let mut path = Vec::new();
            let mut ancestor = parents.get(id).map(String::as_str);
            while let Some(parent) = ancestor {
                if selected.contains(parent)
                    || covered.contains(parent)
                    || independent.contains(parent)
                {
                    break;
                }
                path.push(parent);
                ancestor = parents.get(parent).map(String::as_str);
            }
            if ancestor.is_some_and(|parent| selected.contains(parent) || covered.contains(parent))
            {
                covered.extend(path);
                continue;
            }
            independent.extend(path);
            let old = parents.get(id);
            let target = match operation {
                Operation::Attach(parent, reject_current_parent) => {
                    if reject_current_parent && old.is_some_and(|old| old == parent) {
                        return Err(Error::new(
                            "target_current_parent",
                            "The target is already the parent of a selected branch.",
                        ));
                    }
                    Some(parent)
                }
                Operation::Top => None,
                Operation::Dissolve { .. } => {
                    dissolve_roots.push(id.as_str());
                    continue;
                }
            };
            if let Some(target) = target {
                required.insert(target.to_owned());
                if targets.insert(target.to_owned()) {
                    let mut endpoint = Some(target);
                    while let Some(node) = endpoint {
                        if selected.contains(node) {
                            return Err(Error::new(
                                "cycle",
                                "A chat cannot be attached to itself or its descendant.",
                            ));
                        }
                        endpoint = parents.get(node).map(String::as_str);
                    }
                }
            }
            if old.map(String::as_str) != target {
                edits.insert(id.clone(), target.unwrap_or_default().to_owned());
                changed.push(id.clone());
            }
        }
        let (projects, archived) = memberships(home, &required)?;
        if !required.iter().all(|id| projects.contains_key(id)) {
            return Err(Error::new(
                "membership_unknown",
                "A chat is absent or its project is not confirmed.",
            ));
        }
        let project = &projects[&ids[0]];
        if project == "synthetic:uncategorized"
            || required.iter().any(|id| &projects[id] != project)
        {
            return Err(Error::new(
                "different_project",
                "All chats and their destinations must belong to the same Codex project.",
            ));
        }
        if targets.iter().any(|id| archived.contains(id)) {
            return Err(Error::new(
                "target_unavailable",
                "The parent chat is archived.",
            ));
        }
        if let Operation::Dissolve { all, .. } = operation {
            let mut children = HashMap::<&str, Vec<&str>>::new();
            for (child, parent) in parents {
                children.entry(parent).or_default().push(child);
            }
            while let Some(root) = dissolve_roots.pop() {
                for &child in children.get(root).into_iter().flatten() {
                    edits.insert(child.to_owned(), String::new());
                    changed.push(child.to_owned());
                    if all {
                        dissolve_roots.push(child);
                    }
                }
            }
        }
        Ok(edits)
    })?;
    let changed_ids: HashSet<_> = changed.iter().collect();
    let unchanged = ids
        .into_iter()
        .filter(|id| !changed_ids.contains(id))
        .collect();
    Ok((view, changed, unchanged))
}

pub(crate) fn prune(home: &Path, candidates: Vec<String>) -> Result<View, Error> {
    write(home, |view| {
        let parents = &view.parents;
        let mut ids = HashSet::new();
        for child in &candidates {
            if let Some(parent) = parents.get(child) {
                ids.extend([child.clone(), parent.clone()]);
            }
        }
        if ids.is_empty() {
            return Ok(Parents::new());
        }
        let (projects, _) = memberships(home, &ids)?;
        Ok(candidates
            .into_iter()
            .filter(|child| {
                let Some((from, to)) = projects
                    .get(child)
                    .zip(parents.get(child).and_then(|id| projects.get(id)))
                else {
                    return false;
                };
                from != to || from == "synthetic:uncategorized"
            })
            .map(|child| (child, String::new()))
            .collect())
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: u32,
    action: String,
    params: Value,
}

pub fn dispatch(input: &[u8]) -> (bool, Value) {
    dispatch_at(input, source::codex_home())
}

fn dispatch_at(input: &[u8], home: Result<std::path::PathBuf,String>) -> (bool, Value) {
    let result = (|| {
        let request: Request = serde_json::from_slice(input).map_err(|_| {
            Error::new(
                "invalid_request",
                "Expected a JSON object with version, action and params.",
            )
        })?;
        if request.version != 1 {
            return Err(Error::new(
                "unsupported_version",
                "Protocol version 1 is supported.",
            ));
        }
        let home=home.map_err(|e|Error::new("source_unavailable",e))?;
        match request.action.as_str() {
            "chat.tree" => {
                Ok(json!({"version":1,"ok":true,"result":view(&home)?}))
            }
            "chat.top" | "chat.dissolve" => {
                #[derive(Deserialize)]
                #[serde(rename_all="camelCase", deny_unknown_fields)]
                struct Params { chat_ids: Vec<String>, #[serde(default)] all: bool, revision: Option<u32> }
                let p: Params = serde_json::from_value(request.params)
                    .map_err(|_| Error::new("invalid_params", "Expected chatIds, optional all and revision."))?;
                let operation = if request.action == "chat.top" { Operation::Top } else {
                    Operation::Dissolve { all:p.all, revision:p.revision.ok_or_else(|| Error::new("invalid_params", "Read chat.tree and supply its revision."))? }
                };
                let (tree,changed,unchanged)=change(&home,p.chat_ids,operation)?;
                Ok(json!({"version":1,"ok":true,"result":{"tree":tree,"changed":changed,"unchanged":unchanged}}))
            }
            "chat.attach" => {
                let Attach {
                    parent_id,
                    chat_ids,
                } = serde_json::from_value(request.params)
                    .map_err(|_| Error::new("invalid_params", "Expected parentId and chatIds."))?;
                let (_, changed, unchanged) =
                    change(&home, chat_ids, Operation::Attach(&parent_id, false))?;
                Ok(
                    json!({"version":1,"ok":true,"result":{"parentId":parent_id,"changed":changed,"unchanged":unchanged}}),
                )
            }
            _ => Err(Error::new(
                "unknown_action",
                "This action is not supported.",
            )),
        }
    })();
    match result {
        Ok(reply) => (true, reply),
        Err(error) => (false, json!({"version":1,"ok":false,"error":error})),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chat_tree_reparent_and_dissolve_persist_only_the_requested_edges() {
        let scratch = tempfile::tempdir().unwrap();
        let home = scratch.path();
        let source = Connection::open(home.join("state_5.sqlite")).unwrap();
        source.execute_batch("CREATE TABLE threads (id TEXT PRIMARY KEY,title TEXT,name TEXT,created_at INTEGER,updated_at INTEGER,archived INTEGER,rollout_path TEXT,source TEXT,thread_source TEXT,cwd TEXT,project_id TEXT)").unwrap();
        for (id, project, archived) in [
            ("top", "project", 0), ("root", "project", 0), ("branch", "project", 0),
            ("leaf", "project", 1), ("loose", "project", 0), ("external", "other", 0),
        ] {
            source.execute("INSERT INTO threads VALUES (?1,?1,NULL,1,1,?2,'','vscode','user','',?3)",
                params![id, archived, project]).unwrap();
        }
        drop(source);
        std::fs::write(home.join(".codex-global-state.json"), r#"{"local-projects":{"project":{"name":"Project"},"other":{"name":"Other"}}}"#).unwrap();
        let ids = |values: &[&str]| values.iter().map(|id| id.to_string()).collect();
        let apply = |values: &[&str], operation| change(home, ids(values), operation).map(|(view, _, _)| view);
        for (child, parent) in [("leaf", "branch"), ("branch", "root"), ("root", "top")] {
            apply(&[child], Operation::Attach(parent, false)).unwrap();
        }

        assert_eq!(apply(&["branch", "loose"], Operation::Attach("root", true)).err().unwrap().code, "target_current_parent");
        assert_eq!(apply(&["root"], Operation::Attach("branch", true)).err().unwrap().code, "cycle");
        assert_eq!(apply(&["root"], Operation::Attach("external", true)).err().unwrap().code, "different_project");
        let moved = apply(&["branch", "leaf", "loose"], Operation::Attach("top", true)).unwrap();
        assert_eq!(moved.parents["branch"], "top");
        assert_eq!(moved.parents["loose"], "top");
        assert_eq!(moved.parents["leaf"], "branch");
        assert_eq!(apply(&["top"], Operation::Dissolve { all: true, revision: moved.revision-1 }).err().unwrap().code, "tree_changed");
        assert_eq!(view(home).unwrap().parents, moved.parents);
        let direct = apply(&["top", "branch"], Operation::Dissolve { all: false, revision: moved.revision }).unwrap();
        assert_eq!(direct.parents, Parents::from([("leaf".into(), "branch".into())]));
        apply(&["root"], Operation::Attach("top", false)).unwrap();
        let anchored = apply(&["branch"], Operation::Attach("root", false)).unwrap();
        let all = apply(&["root"], Operation::Dissolve { all: true, revision: anchored.revision }).unwrap();
        assert_eq!(all.parents, Parents::from([("root".into(), "top".into())]));
        assert_eq!(view(home).unwrap().parents, all.parents);
        let api=|action:&str,params:Value| dispatch_at(&serde_json::to_vec(&json!({"version":1,"action":action,"params":params})).unwrap(),Ok(home.into()));
        assert!(api("chat.attach",json!({"parentId":"top","chatIds":["branch"]})).0);
        assert_eq!(api("chat.tree",json!({})).1["result"]["parents"]["branch"],"top");
        assert!(api("chat.top",json!({"chatIds":["branch"]})).0);
        assert!(!view(home).unwrap().parents.contains_key("branch"));
        let revision=view(home).unwrap().revision;
        assert!(!api("chat.dissolve",json!({"chatIds":["top"],"revision":revision-1})).0);
        assert!(api("chat.dissolve",json!({"chatIds":["top"],"revision":revision})).0);
        assert!(view(home).unwrap().parents.is_empty());
    }
}
