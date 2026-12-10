use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

static ISOLATED: AtomicBool = AtomicBool::new(false);
pub(crate) fn set_isolated(value: bool) {
    ISOLATED.store(value, Ordering::Relaxed);
}
pub(crate) fn data_dir(home: &Path) -> PathBuf {
    home.join(".codex-chat-pane")
}
pub(crate) fn db_path(home: &Path) -> PathBuf {
    data_dir(home).join("pane.sqlite")
}
pub(crate) fn runtime_dir(home: &Path) -> PathBuf {
    let default_home = std::env::var_os("USERPROFILE").map(|p| PathBuf::from(p).join(".codex"));
    let explicit = std::env::var_os("CODEX_HOME").is_some_and(|v| !v.is_empty());
    if ISOLATED.load(Ordering::Relaxed) || explicit || default_home.as_deref() != Some(home) {
        return data_dir(home);
    }
    std::env::var_os("LOCALAPPDATA")
        .map(|p| PathBuf::from(p).join("CodexChatPane"))
        .unwrap_or_else(|| data_dir(home))
}
pub(crate) fn startup_checkpoint_path(home: &Path) -> PathBuf {
    runtime_dir(home).join("cache/startup-activity-v1.json")
}
pub(crate) fn webview_data_dir(home: &Path) -> Result<PathBuf, String> {
    Ok(runtime_dir(home))
}
