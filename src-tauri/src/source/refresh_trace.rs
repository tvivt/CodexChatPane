use super::{SourceSnapshot, ThreadActivity};
use crate::diagnostics::Logger;
use serde_json::{json, Value};
use std::path::Path;

#[derive(Clone, Debug, Default)]
pub(crate) struct Reads {
    pub(super) checkpoint: Option<Result<(), String>>,
    rollouts: Vec<(String, &'static str, Option<String>)>,
}

impl Reads {
    pub(super) fn rollout(
        &mut self,
        id: &str,
        path: &Path,
        source: &'static str,
        missing: bool,
        result: &Result<Option<ThreadActivity>, String>,
    ) {
        if path.as_os_str().is_empty() {
            return;
        }
        let error = match result {
            Ok(_) if missing => Some("open kind=NotFound".into()),
            Ok(_) => None,
            Err(error) => Some(error.clone()),
        };
        self.rollouts.push((id.to_owned(), source, error));
    }

    pub(crate) fn record(logger: &Logger, snapshot: &mut SourceSnapshot, batch: Option<u64>) {
        let reads = std::mem::take(&mut snapshot.refresh_reads);
        if let Some(result) = reads.checkpoint {
            let error = result.as_ref().err().map(String::as_str);
            if let Some(attempts) = logger.issue("checkpoint_load", error) {
                let batch = json!(batch);
                match error {
                    Some("missing") => logger.debug(format!("activity_checkpoint batch={batch} operation=load result=missing fallback=read_history")),
                    Some(reason @ ("version_mismatch" | "source_identity_mismatch" | "history_checkpoint_unusable")) =>
                        logger.info(format!("activity_checkpoint batch={batch} operation=load result={reason} fallback=read_history previous_attempts={attempts}")),
                    Some(reason) => logger.warn(format!("activity_checkpoint batch={batch} operation=load result=failed fallback=read_history previous_attempts={attempts} error={reason}")),
                    None => logger.info(format!("activity_checkpoint batch={batch} operation=load result=recovered previous_attempts={attempts}")),
                }
            } else if result.is_ok() {
                logger.debug(format!(
                    "activity_checkpoint batch={} operation=load result=used",
                    json!(batch)
                ));
            }
        }
        let (mut failed, mut recovered) = (Vec::new(), Vec::new());
        for (id, source, error) in reads.rollouts {
            let key = format!("rollout:{id}");
            let (turn, working, status) = if let Some(chat) =
                snapshot.chats.iter().find(|chat| chat.id == id)
            {
                (&chat.turn_id, chat.working, &chat.execution_status)
            } else if let Some(agent) = snapshot.agent_catalog.iter().find(|agent| agent.id == id) {
                let activity = &agent.activity;
                (
                    &activity.turn_id,
                    activity.working,
                    &activity.execution_status,
                )
            } else {
                continue;
            };
            let fallback = if working {
                "working"
            } else {
                status.as_deref().unwrap_or("no_work_evidence")
            };
            let signature = error
                .as_ref()
                .map(|error| json!([error, source, turn, fallback]).to_string());
            let Some(attempts) = logger.issue(&key, signature.as_deref()) else {
                continue;
            };
            if let Some(error) = error {
                failed.push(
                    json!({"chat":id, "turn":turn, "source":source, "error":error,
                    "fallback":fallback,
                    "previous_attempts":attempts}),
                );
            } else {
                recovered.push(
                    json!({"chat":id, "turn":turn, "source":source, "failed_attempts":attempts}),
                );
            }
        }
        for (rows, label) in [(failed, "failed"), (recovered, "recovered")] {
            if rows.is_empty() {
                continue;
            }
            let message = format!(
                "rollout_read batch={} result={label} rows={}",
                json!(batch),
                Value::Array(rows)
            );
            if label == "failed" {
                logger.warn(message);
            } else {
                logger.info(message);
            }
        }
    }
}

pub(crate) fn checkpoint_saved(logger: &Logger, batch: Option<u64>, result: Result<bool, String>) {
    let batch = json!(batch);
    match result {
        Ok(false) => {}
        Ok(true) => {
            if let Some(attempts) = logger.issue("checkpoint_save", None) {
                logger.info(format!("activity_checkpoint batch={batch} operation=save result=recovered failed_attempts={attempts}"));
            }
        }
        Err(error) => {
            if let Some(attempts) = logger.issue("checkpoint_save", Some(&error)) {
                logger.warn(format!("activity_checkpoint batch={batch} operation=save result=failed previous_attempts={attempts} error={error}"));
            }
        }
    }
}
