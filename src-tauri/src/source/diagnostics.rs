use crate::desktop_logs::{Coverage, Reader, Source};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    path::Path,
    sync::Mutex,
};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

fn is_reconnect_error(code: &str, message: &str) -> bool {
    [
        "responsestreamconnectionfailed",
        "responsestreamdisconnected",
    ]
    .iter()
    .any(|name| code.contains(name))
        || [
            "stream disconnected",
            "connection reset",
            "connection refused",
            "connection closed",
            "websocket",
        ]
        .iter()
        .any(|text| message.contains(text))
}

#[derive(Clone, Debug, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub kind: String,
    pub severity: String,
    pub message: String,
    pub at: i64,
    pub source: String,
    pub retry: Option<u64>,
    pub max_retries: Option<u64>,
    pub resets_at: Option<i64>,
}

impl Diagnostic {
    pub(super) fn from_error(value: &Value, at: i64, source: &str) -> Self {
        let message = value
            .get("message")
            .and_then(Value::as_str)
            .or_else(|| value.as_str())
            .unwrap_or("Codex 返回失败，但未记录错误原因")
            .to_string();
        let code = value
            .get("codexErrorInfo")
            .or_else(|| value.get("codex_error_info"))
            .unwrap_or(&Value::Null)
            .to_string()
            .to_ascii_lowercase()
            .replace('_', "");
        let lower = message.to_ascii_lowercase();
        let kind = if code.contains("usagelimitexceeded")
            || lower.starts_with("you've hit your usage limit")
        {
            "quota"
        } else if is_reconnect_error(&code, &lower) {
            "reconnect"
        } else if [
            "httpconnectionfailed",
            "responsestreamconnectionfailed",
            "responsestreamdisconnected",
            "responsetoomanyfailedattempts",
        ]
        .iter()
        .any(|name| code.contains(name))
            || [
                "stream disconnected",
                "connection reset",
                "connection refused",
                "network error",
                "request timed out",
            ]
            .iter()
            .any(|text| lower.contains(text))
        {
            "network"
        } else if lower.starts_with("invalid prompt:")
            && (lower.contains("usage policy") || lower.contains("flagged"))
        {
            "promptRejected"
        } else {
            "other"
        };
        Self {
            kind: kind.into(),
            severity: "error".into(),
            message,
            at,
            source: source.into(),
            retry: None,
            max_retries: None,
            resets_at: value
                .get("resets_at")
                .or_else(|| value.get("resetsAt"))
                .and_then(Value::as_i64),
        }
    }

    pub(super) fn no_response(since: i64) -> Self {
        Self {
            kind: "noResponse".into(),
            severity: "error".into(),
            message: "上次有效模型或工具进展后 120 秒未有新进展；工具执行期间不计入此判断。".into(),
            at: since + 120_000,
            source: "activity-watch".into(),
            retry: None,
            max_retries: None,
            resets_at: None,
        }
    }
}

pub(super) fn timestamp(value: &str) -> Option<i64> {
    OffsetDateTime::parse(value, &Rfc3339)
        .ok()
        .map(|at| (at.unix_timestamp_nanos() / 1_000_000) as i64)
}

// Only warnings that identify the model request and exact turn are relevant.
fn retry_record(line: &str) -> Option<(String, Diagnostic)> {
    if !line.contains("hostId=local") {
        return None;
    }
    let encoded = line.split_once("error=")?.1;
    let outer = serde_json::Deserializer::from_str(encoded)
        .into_iter::<Value>()
        .next()?
        .ok()?;
    let inner: Value = serde_json::from_str(outer.get("message")?.as_str()?).ok()?;
    if inner.get("target")?.as_str()? != "codex_core::responses_retry" {
        return None;
    }
    let fields = inner.get("fields")?;
    let turn = fields.get("turn_id")?.as_str()?.to_string();
    let message = fields
        .get("sampling_error")
        .or_else(|| fields.get("message"))?
        .as_str()?
        .to_string();
    let kind = if is_reconnect_error("", &message.to_ascii_lowercase()) {
        "reconnect"
    } else {
        "retry"
    };
    let at = timestamp(inner.get("timestamp")?.as_str()?)?;
    Some((
        turn,
        Diagnostic {
            kind: kind.into(),
            severity: "warning".into(),
            message,
            at,
            source: "desktop-log".into(),
            retry: fields.get("retries").and_then(Value::as_u64),
            max_retries: fields.get("max_retries").and_then(Value::as_u64),
            resets_at: None,
        },
    ))
}

#[derive(Default)]
struct RetryCache {
    reader: Reader,
    turns: HashMap<String, Diagnostic>,
}

impl RetryCache {
    fn read(
        &mut self,
        source: &Source,
        active: &HashSet<String>,
        cutoff: i64,
    ) -> (HashMap<String, Diagnostic>, Coverage) {
        let coverage = self.reader.read(source, true, |line| {
            if let Some((turn, diagnostic)) = retry_record(line) {
                if diagnostic.at >= cutoff
                    && self
                        .turns
                        .get(&turn)
                        .is_none_or(|old| diagnostic.at >= old.at)
                {
                    self.turns.insert(turn, diagnostic);
                }
            }
        });
        // A desktop warning can arrive before the catalog associates the turn with a chat.
        let matched = active
            .iter()
            .filter_map(|turn| {
                self.turns
                    .get(turn)
                    .filter(|diagnostic| diagnostic.at >= cutoff)
                    .map(|diagnostic| (turn.clone(), diagnostic.clone()))
            })
            .collect();
        (matched, coverage)
    }
}

#[derive(Default)]
struct DesktopCache {
    source: Option<(std::path::PathBuf, Source)>,
    retry: RetryCache,
    report: Option<String>,
    reported: Option<String>,
}

static DESKTOP: Mutex<Option<DesktopCache>> = Mutex::new(None);

pub(super) fn read_retries(
    home: &Path,
    active_turns: &HashSet<String>,
    cutoff: Option<i64>,
    desktop: Option<crate::desktop_logs::DesktopInstance>,
) -> HashMap<String, Diagnostic> {
    if active_turns.is_empty() {
        return HashMap::new();
    }
    let Ok(mut state) = DESKTOP.lock() else {
        return HashMap::new();
    };
    let cache = state.get_or_insert_with(DesktopCache::default);
    let Some(cutoff) = cutoff else {
        cache.report =
            Some("desktop logs unavailable: 无法确认当前 Codex app-server 的启动边界".into());
        return HashMap::new();
    };
    let source = match Source::for_activity(desktop) {
        Ok(source) => source,
        Err(error) => {
            cache.report = Some(format!("desktop logs unavailable: {error}"));
            return HashMap::new();
        }
    };
    if cache
        .source
        .as_ref()
        .is_none_or(|(cached_home, cached)| cached_home != home || cached != &source)
    {
        cache.source = Some((home.to_path_buf(), source.clone()));
        cache.retry = RetryCache::default();
    }
    let (matched, coverage) = cache.retry.read(
        &source,
        active_turns,
        super::seconds_or_millis(cutoff.max(source.started())),
    );
    cache.report = Some(format!("desktop logs {coverage:?}: {source:?}"));
    matched
}

pub(super) fn report_desktop_coverage(logger: &crate::diagnostics::Logger) {
    if let Ok(mut state) = DESKTOP.lock() {
        if let Some(cache) = state.as_mut() {
            if cache.report != cache.reported {
                if let Some(report) = cache.report.as_ref() {
                    logger.info(report);
                }
                cache.reported = cache.report.clone();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn retry_log_reader_follows_appends_without_crossing_turns() {
        use std::fs::{self, File};
        use std::io::Write;
        let directory = tempfile::tempdir().unwrap();
        let now = OffsetDateTime::now_utc();
        let folder = directory.path().join(format!(
            "{:04}/{:02}/{:02}",
            now.year(),
            now.month() as u8,
            now.day()
        ));
        fs::create_dir_all(&folder).unwrap();
        let source = Source::fixture(directory.path(), now.unix_timestamp() - 1);
        let path = folder.join("codex-desktop-00000000-0000-0000-0000-000000000001-1-0.log");
        let inner = json!({"timestamp":now.format(&Rfc3339).unwrap(),"target":"codex_core::responses_retry","fields":{"turn_id":"retry-fixture","sampling_error":"connection closed","retries":2,"max_retries":5}});
        let line = format!(
            "error={} hostId=local",
            json!({"message":inner.to_string()})
        );
        fs::write(&path, &line).unwrap();
        let active = HashSet::from(["retry-fixture".to_string()]);
        let cutoff = now.unix_timestamp() * 1000 - 1000;
        let mut cache = RetryCache::default();
        assert!(cache.read(&source, &active, cutoff).0.is_empty());
        writeln!(File::options().append(true).open(&path).unwrap()).unwrap();
        assert!(cache
            .read(&source, &HashSet::from(["another-turn".into()]), cutoff)
            .0
            .is_empty());
        let result = cache.read(&source, &active, cutoff).0;
        assert_eq!(result["retry-fixture"].retry, Some(2));
        assert_eq!(cache.read(&source, &active, cutoff).0.len(), 1);
    }

    #[test]
    fn classifies_errors_and_scopes_network_retries() {
        for (value, kind) in [
            (
                json!({"codex_error_info":"usage_limit_exceeded","message":"limit"}),
                "quota",
            ),
            (
                json!({"codexErrorInfo":{"responseStreamDisconnected":{"httpStatusCode":502}},"message":"lost"}),
                "reconnect",
            ),
            (
                json!({"codexErrorInfo":"other","message":"Invalid prompt: flagged by our usage policy"}),
                "promptRejected",
            ),
            (
                json!({"codexErrorInfo":"other","message":"unrelated error"}),
                "other",
            ),
        ] {
            assert_eq!(Diagnostic::from_error(&value, 1, "test").kind, kind);
        }
        let inner = json!({"timestamp":"2026-08-31T10:00:00Z","target":"codex_core::responses_retry","fields":{"turn_id":"turn-a","sampling_error":"connection closed","retries":1,"max_retries":5}});
        let line = format!(
            "info error={} hostId=local state=connected",
            json!({"message":inner.to_string()})
        );
        let (turn, issue) = retry_record(&line).unwrap();
        assert_eq!(turn, "turn-a");
        assert_eq!(issue.kind, "reconnect");
        assert_eq!(issue.retry, Some(1));
        assert_eq!(issue.max_retries, Some(5));
        assert!(retry_record(&line.replace("hostId=local", "hostId=remote")).is_none());
        assert!(retry_record(&line.replace("codex_core::responses_retry", "statsig")).is_none());
    }
}
