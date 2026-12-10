pub mod chat_tree;
mod local_api;
mod codex_app_mcp;
mod chat_list_align;
mod desktop_logs;
mod diagnostics;
mod metrics;
mod preview;
mod radar;
mod rollout_log;
mod source;
mod source_watch;
mod storage;
mod usage;
mod window_attach;

use serde::{Deserialize, Serialize};
use source::SourceSnapshot;
use std::{
    fs,
    path::PathBuf,
    process::Command,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

#[derive(Default)]
struct SnapshotState(Mutex<Option<SourceSnapshot>>, AtomicU64, Mutex<source::backend_trace::Journal>);

#[derive(Default)]
struct ChatTreePicker(tauri::async_runtime::Mutex<Option<serde_json::Value>>);

const CHAT_TREE_PICKER_LABEL: &str = "chat-tree-picker";

struct RemoteDebuggingPort(u16);
struct WebviewDataDir(PathBuf);

#[derive(Clone, Deserialize, Serialize)]
struct InternalTestEvent {
    event: String,
    #[serde(default)]
    data: serde_json::Value,
}

fn parse_internal_test_event(bytes: &[u8]) -> Result<InternalTestEvent, String> {
    if bytes.len() > 64 * 1024 {
        return Err("测试事件文件过大".into());
    }
    let event: InternalTestEvent =
        serde_json::from_slice(bytes).map_err(|error| format!("测试事件格式无效：{error}"))?;
    if event.event.is_empty()
        || event.event.len() > 64
        || !event
            .event
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_'))
    {
        return Err("测试事件名称无效".into());
    }
    Ok(event)
}

fn read_internal_test_event(args: &[String]) -> Result<Option<InternalTestEvent>, String> {
    let Some(path) = args
        .iter()
        .find_map(|arg| arg.strip_prefix("--internal-test-file="))
    else {
        return Ok(None);
    };
    if fs::metadata(path)
        .map_err(|error| format!("无法读取测试事件文件：{error}"))?
        .len()
        > 64 * 1024
    {
        return Err("测试事件文件过大".into());
    }
    let bytes = fs::read(path).map_err(|error| format!("无法读取测试事件文件：{error}"))?;
    parse_internal_test_event(&bytes).map(Some)
}

#[tauri::command]
fn report_internal_test_event(
    event_name: String,
    handled: bool,
    logger: tauri::State<'_, diagnostics::Logger>,
) {
    if event_name.len() <= 64
        && event_name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_'))
    {
        logger.info(format!(
            "internal test event name={event_name} handled={handled}"
        ));
    }
}

fn debug_browser_args(port: u16) -> Option<String> {
    (port != 0).then(|| format!(
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-address=127.0.0.1 --remote-debugging-port={port}"
    ))
}

fn default_font_tab() -> f64 {
    15.0
}
fn default_font_pane() -> f64 {
    13.0
}
fn default_font_row() -> f64 {
    11.5
}
fn default_show_date_bars() -> bool {
    true
}

const FONT_MIN: f64 = 8.0;
const FONT_MAX: f64 = 20.0;
const WINDOW_WIDTH_MIN: f64 = 320.0;
const WINDOW_WIDTH_MAX: f64 = 4000.0;
const WINDOW_HEIGHT_MIN: f64 = 240.0;
const WINDOW_HEIGHT_MAX: f64 = 4000.0;

fn clamp_font(size: f64) -> Option<f64> {
    size.is_finite()
        .then(|| ((size * 2.0).round() / 2.0).clamp(FONT_MIN, FONT_MAX))
}

fn clamp_window_width(width: f64) -> Option<f64> {
    width
        .is_finite()
        .then(|| width.round().clamp(WINDOW_WIDTH_MIN, WINDOW_WIDTH_MAX))
}

fn clamp_window_height(height: f64) -> Option<f64> {
    height
        .is_finite()
        .then(|| height.round().clamp(WINDOW_HEIGHT_MIN, WINDOW_HEIGHT_MAX))
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct ToolConfig {
    language: String,
    theme: String,
    theme_family: String,
    window_pinned: bool,
    #[serde(default = "missing_window_mode")]
    window_mode: String,
    #[serde(default = "default_font_tab")]
    font_tab: f64,
    #[serde(default = "default_font_pane")]
    font_pane: f64,
    #[serde(default = "default_font_row")]
    font_row: f64,
    font_row_bold: bool,
    window_width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    window_physical_x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    window_physical_y: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    window_height: Option<f64>,
    #[serde(default = "default_show_date_bars")]
    show_date_bars: bool,
    preview_enabled: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    codex_radar_enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    codex_mcp_enabled: Option<bool>,
    #[serde(default)]
    log_level: diagnostics::Level,
    quota_refresh_minutes: u8,
    remote_debugging_port: u16,
}

fn missing_window_mode() -> String {
    String::new()
}

fn is_false(value: &bool) -> bool {
    !*value
}

impl Default for ToolConfig {
    fn default() -> Self {
        Self {
            language: "zh".into(),
            theme: "dark".into(),
            theme_family: "tokyo".into(),
            window_pinned: false,
            window_mode: "codex".into(),
            font_tab: default_font_tab(),
            font_pane: default_font_pane(),
            font_row: default_font_row(),
            font_row_bold: true,
            window_width: None,
            window_physical_x: None,
            window_physical_y: None,
            window_height: None,
            show_date_bars: true,
            preview_enabled: false,
            codex_radar_enabled: false,
            codex_mcp_enabled: None,
            log_level: diagnostics::Level::default(),
            quota_refresh_minutes: 3,
            remote_debugging_port: 0,
        }
    }
}

fn normalize_tool_config(mut config: ToolConfig) -> Result<ToolConfig, String> {
    if !matches!(config.language.as_str(), "zh" | "en")
        || !matches!(config.theme.as_str(), "light" | "dark" | "system")
    {
        return Err("工具配置值无效".into());
    }
    config.theme_family = "tokyo".into();
    if !matches!(config.window_mode.as_str(), "normal" | "codex" | "global") {
        return Err("工具配置值无效".into());
    }
    config.font_tab = clamp_font(config.font_tab).ok_or("工具配置值无效")?;
    config.font_pane = clamp_font(config.font_pane).ok_or("工具配置值无效")?;
    config.font_row = clamp_font(config.font_row).ok_or("工具配置值无效")?;
    config.quota_refresh_minutes = config.quota_refresh_minutes.clamp(1, 10);
    if let Some(width) = config.window_width {
        config.window_width = Some(clamp_window_width(width).ok_or("工具配置值无效")?);
    }
    for coordinate in [&mut config.window_physical_x, &mut config.window_physical_y] {
        if let Some(value) = coordinate {
            if !value.is_finite() {
                return Err("工具配置值无效".into());
            }
            *value = value.round();
        }
    }
    if let Some(height) = config.window_height {
        config.window_height = Some(clamp_window_height(height).ok_or("工具配置值无效")?);
    }
    Ok(config)
}

fn app_data_dir() -> Result<PathBuf, String> {
    Ok(source::codex_home()?.join(".codex-chat-pane"))
}

fn app_config_path(_: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join(name))
}

fn tool_config_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app_config_path(app, "settings.toml")
}

fn read_tool_config(app: &tauri::AppHandle) -> Result<Option<ToolConfig>, String> {
    let path = tool_config_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    toml::from_str(&fs::read_to_string(path).map_err(|error| error.to_string())?)
        .map(Some)
        .map_err(|error| error.to_string())
}

fn write_tool_config(app: &tauri::AppHandle, config: &ToolConfig) -> Result<(), String> {
    let path = tool_config_path(app)?;
    fs::create_dir_all(path.parent().ok_or("工具配置目录无效")?)
        .map_err(|error| error.to_string())?;
    fs::write(
        path,
        toml::to_string_pretty(config).map_err(|error| error.to_string())?,
    )
    .map_err(|error| error.to_string())
}

#[tauri::command]
fn get_tool_config(app: tauri::AppHandle) -> Result<Option<ToolConfig>, String> {
    read_tool_config(&app)
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.request_restart();
}

#[tauri::command]
fn save_tool_config(
    app: tauri::AppHandle,
    logger: tauri::State<'_, diagnostics::Logger>,
    config: ToolConfig,
) -> Result<(), String> {
    let mut config = normalize_tool_config(config)?;
    // Visible settings must preserve a flag managed directly in the config file.
    let saved = read_tool_config(&app)?;
    if let Some(saved) = &saved {
        config.codex_radar_enabled = saved.codex_radar_enabled;
    }
    write_tool_config(&app, &config)?;
    if saved.as_ref().is_none_or(|saved| saved.theme != config.theme) {
        let _ = app.emit("pane-theme-changed", &config.theme);
    }
    logger.set_level(config.log_level);
    logger.info(format!(
        "tool config saved logLevel={}",
        config.log_level.as_str()
    ));
    Ok(())
}

#[tauri::command]
async fn get_snapshot(app: tauri::AppHandle, batch_id: Option<u64>) -> SourceSnapshot {
    load_snapshot(app, false, batch_id).await
}

#[tauri::command]
async fn get_catalog_snapshot(app: tauri::AppHandle, batch_id: Option<u64>) -> SourceSnapshot {
    load_snapshot(app, true, batch_id).await
}

#[tauri::command]
async fn get_codex_chat_selection(window: tauri::WebviewWindow) -> Option<(String, String)> {
    if window.label() != "main" {
        return None;
    }
    #[cfg(windows)]
    {
        let app = window.app_handle().clone();
        return tauri::async_runtime::spawn_blocking(move || desktop_logs::selection::current(app)).await.ok().flatten();
    }
    #[cfg(not(windows))]
    None
}

async fn load_snapshot(app: tauri::AppHandle, _catalog_only: bool, batch_id: Option<u64>) -> SourceSnapshot {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SnapshotState>();
        for _ in 0..2 {
            let (previous, version) = {
                let guard = state.0.lock().expect("snapshot lock poisoned");
                (guard.clone(), state.1.load(Ordering::SeqCst))
            };
            let identity = source::snapshot_identity().ok();
            let result = source::scan_catalog(previous.as_ref());
            let same_source = identity == source::snapshot_identity().ok();
            let mut guard = state.0.lock().expect("snapshot lock poisoned");
            if state.1.load(Ordering::SeqCst) != version || !same_source {
                continue;
            }
            state.1.fetch_add(1, Ordering::SeqCst);
            match result {
                Ok(mut snapshot) => {
                    let source_changed = previous.as_ref().is_some_and(|old| old.source_identity != snapshot.source_identity);
                    let logger = app.state::<diagnostics::Logger>();
                    if let Ok(mut journal) = state.2.lock() {
                        journal.record(&logger, guard.as_ref(), &mut snapshot, source::backend_trace::Apply::Catalog, batch_id);
                    }
                    source::refresh_trace::Reads::record(&logger, &mut snapshot, batch_id);
                    if let Some(batch) = batch_id {
                        logger.debug(format!("source_refresh batch={batch} step=catalog_read result=ready chats={}", snapshot.chats.len()));
                    }
                    if let Some(attempts) = logger.issue("source_catalog_read", None) {
                        logger.info(format!("source_refresh batch={batch_id:?} step=catalog_read result=recovered failed_attempts={attempts}"));
                    }
                    *guard = Some(snapshot.clone());
                    drop(guard);
                    if source_changed { let _ = app.emit("usage-context-changed", ()); }
                    return snapshot;
                }
                Err(error) => {
                    let logger = app.state::<diagnostics::Logger>();
                    if let Some(attempts) = logger.issue("source_catalog_read", Some("read_failed")) {
                        logger.warn(format!("source_refresh batch={batch_id:?} step=catalog_read result=failed previous_attempts={attempts} fallback={}",
                            if guard.is_some() { "kept" } else { "empty" }));
                    }
                    if let Some(snapshot) = guard.as_mut() {
                        snapshot.state = if error.contains("Unsupported") {
                            "Unsupported"
                        } else {
                            "Stale"
                        }
                        .to_string();
                        snapshot.error = Some(error);
                        return snapshot.clone();
                    } else {
                        return SourceSnapshot {
                            state: if error.contains("Unsupported") {
                                "Unsupported"
                            } else {
                                "Unavailable"
                            }
                            .to_string(),
                            error: Some(error),
                            projects: Vec::new(),
                            chats: Vec::new(),
                            speed_agents: vec![],
                            speed_agent_ids: vec![],
                            agent_catalog: vec![],
                            speed_agents_initialized: false,
                            history_summaries: Default::default(),
                            history_loaded: false,
                            activity_pending: vec![],
                            source_identity: identity,
                            backend: None,
                            backend_observation: None,
                            checkpoint_repair_pending: false,
                            refresh_reads: Default::default(),
                            unverified_runs: Default::default(),
                            title_sources: Default::default(),
                            activity_dates: Default::default(),
                            startup_stamps: Default::default(),
                        };
                    }
                }
            }
        }
        let result = state
            .0
            .lock()
            .expect("snapshot lock poisoned")
            .clone()
            .unwrap_or_else(|| SourceSnapshot {
                state: "Unavailable".into(),
                error: Some("日志来源在读取期间变化，请重试".into()),
                projects: vec![],
                chats: vec![],
                speed_agents: vec![],
                speed_agent_ids: vec![],
                agent_catalog: vec![],
                speed_agents_initialized: false,
                history_summaries: Default::default(),
                history_loaded: false,
                activity_pending: vec![],
                source_identity: None,
                backend: None,
                backend_observation: None,
                checkpoint_repair_pending: false,
                refresh_reads: Default::default(),
                unverified_runs: Default::default(),
                title_sources: Default::default(),
                            activity_dates: Default::default(),
                            startup_stamps: Default::default(),
            });
        result
    })
    .await
    .expect("snapshot task failed")
}

#[tauri::command]
async fn get_chat_tree() -> Result<chat_tree::View, serde_json::Value> {
    let home = source::codex_home()?;
    tauri::async_runtime::spawn_blocking(move || chat_tree::view(&home))
        .await.map_err(|error| error.to_string())?.map_err(|error| serde_json::json!(error))
}

#[tauri::command]
async fn change_chat_tree(
    app: tauri::AppHandle,
    window: tauri::Window,
    ids: Vec<String>,
    action: String,
    parent_id: String,
    revision: Option<u32>,
) -> Result<chat_tree::View, serde_json::Value> {
    let home = source::codex_home()?;
    let view = tauri::async_runtime::spawn_blocking(move || {
        use chat_tree::Operation;
        let operation = match action.as_str() {
            "chat-tree-attach" => Operation::Attach(&parent_id, true),
            "chat-tree-root" => Operation::Top,
            "chat-tree-dissolve" | "chat-tree-dissolve-all" => Operation::Dissolve {
                all: action == "chat-tree-dissolve-all",
                revision: revision.ok_or_else(|| serde_json::json!("Expected a chat tree revision"))?,
            },
            "prune" => return chat_tree::prune(&home, ids).map_err(|error| serde_json::json!(error)),
            _ => return Err(serde_json::json!("Unknown chat-tree action")),
        };
        chat_tree::change(&home, ids, operation).map(|(view, _, _)| view).map_err(|error| serde_json::json!(error))
    }).await.map_err(|error| error.to_string())??;
    if window.label() == CHAT_TREE_PICKER_LABEL {
        let _ = app.emit_to("main", "pane-chat-tree-changed", ());
    }
    Ok(view)
}

#[tauri::command]
async fn get_chat_tree_picker(window: tauri::Window, state: tauri::State<'_, ChatTreePicker>) -> Result<serde_json::Value, String> {
    if window.label() != CHAT_TREE_PICKER_LABEL {
        return Err("Expected the chat tree picker window".into());
    }
    state.0.lock().await.clone().ok_or_else(|| "No active chat tree picker".into())
}

#[tauri::command]
async fn open_chat_tree_picker(
    app: tauri::AppHandle,
    state: tauri::State<'_, ChatTreePicker>,
    offer: serde_json::Value,
) -> Result<(), String> {
    let mut active = state.0.lock().await;
    *active = Some(offer);
    let result = open_chat_tree_picker_window(&app);
    if result.is_err() {
        *active = None;
    }
    result
}

fn open_chat_tree_picker_window(app: &tauri::AppHandle) -> Result<(), String> {
    if let Some(picker) = app.get_webview_window(CHAT_TREE_PICKER_LABEL) {
        picker.show().map_err(|error| error.to_string())?;
        picker.unminimize().map_err(|error| error.to_string())?;
        picker.set_focus().map_err(|error| error.to_string())?;
        return app.emit_to(CHAT_TREE_PICKER_LABEL, "chat-tree-picker-open", ())
            .map_err(|error| error.to_string());
    }
    let main = app.get_webview_window("main").ok_or("Pane window unavailable")?;
    let mut builder = WebviewWindowBuilder::new(
        app,
        CHAT_TREE_PICKER_LABEL,
        WebviewUrl::App("index.html?chat-tree-picker=1".into()),
    )
    .title("CodexChatPane · Chat tree")
    .inner_size(420.0, 500.0)
    .min_inner_size(300.0, 260.0)
    .decorations(false)
    .drag_and_drop(false)
    .skip_taskbar(true)
    .visible(false)
    .center()
    .data_directory(app.state::<WebviewDataDir>().0.clone());
    #[cfg(windows)]
    {
        builder = builder.owner(&main).map_err(|error| error.to_string())?;
    }
    if let Some(args) = debug_browser_args(app.state::<RemoteDebuggingPort>().0) {
        builder = builder.additional_browser_args(&args);
    }
    let picker = builder.build().map_err(|error| error.to_string())?;
    window_attach::hide_taskbar(&picker,&app.state::<diagnostics::Logger>());
    if let (Ok(Some(monitor)), Ok(origin), Ok(main_size)) =
        (main.current_monitor(), main.outer_position(), main.outer_size())
    {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        let width = (420.0 * scale).round() as i32;
        let height = (500.0 * scale).round() as i32;
        let gap = (8.0 * scale).round() as i32;
        let right = origin.x + main_size.width as i32 + gap;
        let left = origin.x - width - gap;
        let max_x = area.position.x + (area.size.width as i32 - width).max(0);
        let max_y = area.position.y + (area.size.height as i32 - height).max(0);
        let x = if right <= max_x { right } else { left };
        let position = tauri::PhysicalPosition::new(
            x.clamp(area.position.x, max_x),
            origin.y.clamp(area.position.y, max_y),
        );
        let _ = picker.set_position(position);
    }
    picker.show().map_err(|error| error.to_string())?;
    picker.set_focus().map_err(|error| error.to_string())
}

#[tauri::command]
async fn get_chat_activity(
    app: tauri::AppHandle,
    thread_ids: Vec<String>,
    history_ids: Option<Vec<String>>,
    history_changed: Option<bool>,
    startup_since: Option<i64>,
    batch_id: Option<u64>,
) -> Result<source::ActivityUpdate, String> {
    let history_ids = history_ids.unwrap_or_default();
    if thread_ids
        .iter()
        .chain(&history_ids)
        .any(|id| !is_thread_id(id))
    {
        return Err("Chat ID 格式无效".into());
    }
    let logger = app.state::<diagnostics::Logger>().inner().clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SnapshotState>();
        for _ in 0..2 {
            let (mut snapshot, version) = {
                let guard = state.0.lock().map_err(|e| e.to_string())?;
                (
                    guard.clone().ok_or("快照尚未加载")?,
                    state.1.load(Ordering::SeqCst),
                )
            };
            if snapshot.source_identity.as_ref() != Some(&source::snapshot_identity()?) {
                return Err("日志来源已切换，请重新读取目录".into());
            }
            let home = source::codex_home()?;
            let update = if let Some(since) = startup_since.filter(|_| history_changed == Some(true) && !snapshot.history_loaded) {
                source::read_startup_recent(&mut snapshot, &home, since)
            } else { source::refresh_activities(
                &mut snapshot,
                &thread_ids,
                &history_ids,
                history_changed.unwrap_or(false),
            ) };
            let logger = app.state::<diagnostics::Logger>();
            source::report_desktop_log_coverage(&logger);
            let update = match update {
                Ok(update) => update,
                Err(error) => {
                    if source::snapshot_identity().ok().as_ref() == snapshot.source_identity.as_ref() {
                        if let Ok(guard) = state.0.lock() {
                            if state.1.load(Ordering::SeqCst) == version {
                                if let Ok(mut journal) = state.2.lock() {
                                    journal.record(&logger, guard.as_ref(), &mut snapshot, source::backend_trace::Apply::ReadFailed, batch_id);
                                }
                            }
                        }
                    }
                    return Err(error);
                }
            };
            let same_source =
                snapshot.source_identity.as_ref() == Some(&source::snapshot_identity()?);
            let mut guard = state.0.lock().map_err(|e| e.to_string())?;
            if state.1.load(Ordering::SeqCst) != version || !same_source {
                continue;
            }
            if let Ok(mut journal) = state.2.lock() {
                journal.record(&logger, guard.as_ref(), &mut snapshot, source::backend_trace::Apply::Activity(&update.chats), batch_id);
            }
            source::refresh_trace::Reads::record(&logger, &mut snapshot, batch_id);
            let dates:Vec<_>=update.chats.iter().filter(|chat|guard.as_ref().and_then(|s|s.chats.iter().find(|old|old.id==chat.id)).is_none_or(|old|old.last_activity_at!=chat.last_activity_at)).map(|chat|(chat.id.clone(),chat.last_activity_at)).collect();
            if (history_changed == Some(true) || snapshot.checkpoint_repair_pending) && !update.startup_more {
                let saved = source::save_startup_checkpoint(&snapshot,&home);
                if saved.as_ref().is_ok_and(|saved| *saved) { snapshot.checkpoint_repair_pending = false; }
                source::refresh_trace::checkpoint_saved(&logger, batch_id, saved);
            }
            if logger.enabled(diagnostics::Level::Debug) && (history_changed == Some(true) || !history_ids.is_empty()) {
                logger.debug(format!("source_refresh batch={batch_id:?} step=activity_read result=ready requested={} returned={} startup_more={}", thread_ids.len(), update.chats.len(), update.startup_more));
            }
            *guard = Some(snapshot);
            state.1.fetch_add(1, Ordering::SeqCst);
            drop(guard);
            if !dates.is_empty(){let _=tauri::Emitter::emit(&app,"chat-activity-dates",&dates);}
            return Ok(update);
        }
        Err("读取期间快照已更新，请重试".into())
    })
    .await
    .unwrap_or_else(|error| Err(error.to_string()));
    let why = result.as_ref().err().map(|error| match error.as_str() {
        "快照尚未加载" => "snapshot_missing",
        "读取期间快照已更新，请重试" => "snapshot_conflict",
        "日志来源已切换，请重新读取目录" => "source_changed",
        _ => "read_failed",
    });
    if let Some(attempts) = logger.issue("source_activity_read", why) {
        if let Some(why) = why {
            logger.warn(format!("source_refresh batch={batch_id:?} step=activity_read result={why} fallback=kept previous_attempts={attempts}"));
        } else {
            logger.info(format!("source_refresh batch={batch_id:?} step=activity_read result=recovered failed_attempts={attempts}"));
        }
    }
    result
}

#[tauri::command]
async fn get_chat_service_tiers(app: tauri::AppHandle, thread_ids: Vec<String>, expected_turns: Option<std::collections::HashMap<String, Option<String>>>, include_turn_details: Option<bool>, include_tier: Option<bool>) -> Result<Vec<source::ChatTurnConfigReply>, String> {
    if thread_ids.iter().any(|id| !is_thread_id(id)) {
        return Err("Chat ID 格式无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let identity = source::snapshot_identity()?;
        let ids: std::collections::HashSet<_> = thread_ids.iter().collect();
        let chats = {
            let state = app.state::<SnapshotState>();
            let guard = state.0.lock().map_err(|error| error.to_string())?;
            let snapshot = guard.as_ref().filter(|snapshot| snapshot.source_identity.as_ref() == Some(&identity)).ok_or("快照尚未加载或日志来源已切换")?;
            snapshot.chats.iter().filter(|chat| ids.contains(&chat.id) && expected_turns.as_ref()
                .and_then(|turns| turns.get(&chat.id)).is_none_or(|turn| turn == &chat.turn_id)).map(|chat|chat.as_ref().clone()).collect::<Vec<_>>()
        };
        let tiers = source::read_chat_turn_tiers(&source::codex_home()?, &chats, include_turn_details.unwrap_or(false), include_tier.unwrap_or(true));
        if identity != source::snapshot_identity()? {
            return Err("日志来源已切换，请重新读取目录".into());
        }
        Ok(tiers)
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn get_live_rate_limits(
    app: tauri::AppHandle,
    snapshot: tauri::State<'_, SnapshotState>,
    logger: tauri::State<'_, diagnostics::Logger>,
) -> Result<source::RateLimits, String> {
    let thread_id = snapshot
        .0
        .try_lock()
        .ok()
        .and_then(|snapshot| snapshot.as_ref()?.chats.first().map(|chat| chat.id.clone()));
    let quota_logger = logger.inner().clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let limits = source::read_live_rate_limits(thread_id.as_deref())?;
        let home = source::codex_home()?;
        let previous = usage::context::identity(&home).ok();
        usage::context::confirm(&home, limits.account_id.as_deref())?;
        if let Some(account) = limits.account_id.as_deref() {
            if let Err(error) = usage::ledger::start_notice_tracking(&home, account) {
                quota_logger.warn(format!("quota notice tracking failed error={error}"));
            }
        }
        if let Err(error) = usage::ledger::record(&home, &limits) {
            quota_logger.warn(format!("quota history write failed error={error}"));
        }
        let (reset_home, reset_limits, reset_app, reset_logger) = (
            home.clone(),
            limits.clone(),
            app.clone(),
            quota_logger.clone(),
        );
        tauri::async_runtime::spawn_blocking(move || {
            match usage::ledger::refresh_reset_cards(&reset_home, &reset_limits) {
                Ok(true) => {
                    let _ = reset_app.emit("quota-history-changed", ());
                }
                Err(error) => {
                    reset_logger.warn(format!("reset card history read failed error={error}"))
                }
                _ => {}
            }
        });
        if usage::context::identity(&home).ok() != previous {
            let _ = app.emit("usage-context-changed", ());
        }
        Ok(limits)
    })
    .await
    .map_err(|error| error.to_string())
    .and_then(|result| result);
    if let Err(error) = &result {
        logger.warn(format!("rate limits query failed error={error}"));
    }
    result
}

#[tauri::command]
fn open_chat(
    thread_id: String,
    window: tauri::Window,
    state: tauri::State<'_, window_attach::State>,
    logger: tauri::State<'_, diagnostics::Logger>,
) -> Result<(), String> {
    logger.info(format!("open_chat requested threadId={thread_id}"));
    if !is_thread_id(&thread_id) {
        logger.warn("open_chat rejected invalid thread ID");
        return Err("Chat ID 格式无效".to_string());
    }
    window_attach::prepare_open(&window, &state, &logger)?;
    let result = open_uri(&format!("codex://threads/{thread_id}"));
    match &result {
        Ok(()) => logger.debug("open_chat deep link dispatched"),
        Err(error) => logger.error(format!("open_chat deep link failed error={error}")),
    }
    result
}

#[tauri::command]
async fn run_codex_action(
    thread_id: String,
    action: String,
    title: Option<String>,
    enabled: Option<bool>,
    project_id: Option<String>,
    settle_delay_ms: Option<u64>,
) -> Result<(), String> {
    if !is_thread_id(&thread_id) {
        return Err("Chat ID 格式无效".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        codex_app_mcp::run_action(
            &thread_id,
            &action,
            title.as_deref(),
            enabled,
            project_id.as_deref(),
            settle_delay_ms.unwrap_or(1_000),
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn mark_codex_threads_read(mut targets: Vec<source::UnreadVersion>) -> Result<Vec<(String, String)>, String> {
    if targets.is_empty() || targets.iter().any(|target| !is_thread_id(&target.thread_id)) {
        return Err("Chat ID 格式无效".into());
    }
    let mut seen = std::collections::HashSet::new();
    targets.retain(|target| seen.insert(target.thread_id.clone()));
    tauri::async_runtime::spawn_blocking(move || codex_app_mcp::mark_threads_read(targets))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
fn new_chat(project_id: Option<String>, project_path: Option<String>) -> Result<(), String> {
    if project_id.as_deref().is_some_and(|id| !is_thread_id(id)) {
        return Err("Project ID 格式无效".into());
    }
    if project_path
        .as_deref()
        .is_some_and(|path| path.is_empty() || path.chars().any(char::is_control))
    {
        return Err("Project path 无效".into());
    }
    open_uri(&new_chat_uri(
        project_id.as_deref(),
        project_path.as_deref(),
    )?)
}

#[tauri::command]
async fn open_conversation_preview_window(
    app: tauri::AppHandle,
    thread_id: String,
) -> Result<(), String> {
    if !is_thread_id(&thread_id) {
        return Err("Chat ID 格式无效".into());
    }
    if let Some(window) = app.get_webview_window("conversation-preview") {
        window.show().map_err(|error| error.to_string())?;
        window.set_focus().map_err(|error| error.to_string())?;
        app.emit_to(
            "conversation-preview",
            "conversation-preview-open",
            thread_id,
        )
        .map_err(|error| error.to_string())?;
        return Ok(());
    }
    let url = WebviewUrl::App(
        format!("index.html?preview={}", encode_query_component(&thread_id)).into(),
    );
    let mut builder = WebviewWindowBuilder::new(&app, "conversation-preview", url)
        .title("CodexChatPane")
        .inner_size(680.0, 720.0)
        .min_inner_size(320.0, 220.0)
        .resizable(true)
        .decorations(false)
        .skip_taskbar(true)
        .drag_and_drop(false)
        .center()
        .visible(false)
        .focused(true)
        .data_directory(app.state::<WebviewDataDir>().0.clone());
    if let Some(args) = debug_browser_args(app.state::<RemoteDebuggingPort>().0) {
        builder = builder.additional_browser_args(&args);
    }
    let window=builder.build().map_err(|error| error.to_string())?;
    window_attach::hide_taskbar(&window,&app.state::<diagnostics::Logger>());
    window.show().map_err(|error|error.to_string())?;
    Ok(())
}

#[tauri::command]
async fn open_chat_metrics_window(app: tauri::AppHandle, thread_id: String) -> Result<(), String> {
    if !is_thread_id(&thread_id) {
        return Err("Chat ID 格式无效".into());
    }
    if let Some(window) = app.get_webview_window("chat-metrics") {
        window.show().map_err(|error| error.to_string())?;
        window.unminimize().map_err(|error| error.to_string())?;
        window.set_focus().map_err(|error| error.to_string())?;
        app.emit_to("chat-metrics", "chat-metrics-open", thread_id)
            .map_err(|error| error.to_string())?;
        return Ok(());
    }
    let url = WebviewUrl::App(
        format!("index.html?metrics={}", encode_query_component(&thread_id)).into(),
    );
    let mut builder = WebviewWindowBuilder::new(&app, "chat-metrics", url)
        .title("CodexChatPane · 对话详情")
        .inner_size(1080.0, 800.0)
        .min_inner_size(640.0, 400.0)
        .resizable(true)
        .decorations(false)
        .skip_taskbar(true)
        .drag_and_drop(false)
        .center()
        .visible(false)
        .focused(true)
        .data_directory(app.state::<WebviewDataDir>().0.clone());
    if let Some(args) = debug_browser_args(app.state::<RemoteDebuggingPort>().0) {
        builder = builder.additional_browser_args(&args);
    }
    let window=builder.build().map_err(|error| error.to_string())?;
    window_attach::hide_taskbar(&window,&app.state::<diagnostics::Logger>());
    window.show().map_err(|error|error.to_string())?;
    Ok(())
}

#[tauri::command]
async fn open_usage_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("usage-history") {
        window.show().map_err(|e| e.to_string())?;
        window.unminimize().map_err(|e| e.to_string())?;
        return window.set_focus().map_err(|e| e.to_string());
    }
    let mut builder = WebviewWindowBuilder::new(
        &app,
        "usage-history",
        WebviewUrl::App("index.html?usage=1".into()),
    )
    .title("CodexChatPane · 额度与消耗")
    .inner_size(1160.0, 820.0)
    .min_inner_size(720.0, 440.0)
    .resizable(true)
    .decorations(false)
    .skip_taskbar(true)
    .drag_and_drop(false)
    .center()
    .visible(false)
    .focused(true)
    .data_directory(app.state::<WebviewDataDir>().0.clone());
    if let Some(args) = debug_browser_args(app.state::<RemoteDebuggingPort>().0) {
        builder = builder.additional_browser_args(&args);
    }
    let window=builder.build().map_err(|e| e.to_string())?;
    window_attach::hide_taskbar(&window,&app.state::<diagnostics::Logger>());
    window.show().map_err(|e|e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn get_quota_history(
    import_logs: Option<bool>,
    before: Option<i64>,
    live_only: Option<bool>,
) -> Result<usage::ledger::History, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let home = source::codex_home()?;
        let identity = usage::context::identity(&home).ok();
        if import_logs.unwrap_or(false) {
            usage::ledger::import(&home, before)?;
        }
        let history = if live_only.unwrap_or(false) {
            usage::ledger::history_live(&home)?
        } else {
            usage::ledger::history(&home)?
        };
        if identity != usage::context::identity(&home).ok() {
            return Err("账号或日志来源已切换，请重新读取".into());
        }
        Ok(history)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn dismiss_quota_notice(event_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        usage::ledger::acknowledge(&source::codex_home()?, &event_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_quota_notices(catch_up: Option<bool>) -> Result<usage::ledger::Notices, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let home=source::codex_home()?;
        if catch_up.unwrap_or(false) { usage::ledger::catch_up_notices(&home)?; }
        usage::ledger::notices(&home)
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn mark_quota_notices_seen(account: String, event_ids: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || usage::ledger::mark_notices_seen(&source::codex_home()?, &account, &event_ids))
        .await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn get_usage_consumption(
    app: tauri::AppHandle,
    query: usage::costs::Query,
    refresh: Option<bool>,
    manual: Option<bool>,
) -> Result<usage::costs::Report, String> {
    query.validate()?;
    let snapshot = app
        .state::<SnapshotState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    tauri::async_runtime::spawn_blocking(move || {
        let home = source::codex_home()?;
        let identity = usage::context::identity(&home)?;
        if refresh.unwrap_or(false) {
            if manual.unwrap_or(false) {usage::jobs::retry(&format!("cycle|{identity}|{}",serde_json::to_string(&(query.from,query.to,&query.ranges)).map_err(|e|e.to_string())?));}
            return usage::jobs::run(format!("cycle|{identity}|{}",serde_json::to_string(&(query.from,query.to,&query.ranges)).map_err(|e|e.to_string())?),180,||{
            usage::costs::index(&home, snapshot.as_ref(), &query, |done, total| {
                let _ = app.emit_to(
                    "usage-history",
                    "usage-index-progress",
                    serde_json::json!({"done":done,"total":total}),
                );
            })?;
            let report=usage::costs::report(&home,query)?;
            if usage::context::identity(&home)?!=identity{return Err("账号或日志来源已切换，请重新读取".into());}
            Ok(report)
            });
        } else {
            usage::costs::sync_catalog(&home, snapshot.as_ref())?;
        }
        let report = usage::costs::report(&home, query)?;
        if usage::context::identity(&home)? != identity {
            return Err("账号或日志来源已切换，请重新读取".into());
        }
        Ok(report)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_reset_cards()->Result<serde_json::Value,String>{
    tauri::async_runtime::spawn_blocking(||{
        let home=source::codex_home()?;
        let account=usage::context::account(&home)?;
        let identity=usage::context::identity(&home)?;
        let db=storage::db::open(&home)?;
        let mut stmt=db.prepare("SELECT card_id,status,granted_at,expires_at FROM quota_cards WHERE account=?1 ORDER BY granted_at DESC,card_id").map_err(|e|e.to_string())?;
        let cards=stmt.query_map([&account],|r|Ok(serde_json::json!({"id":r.get::<_,String>(0)?,"status":r.get::<_,String>(1)?,"grantedAt":r.get::<_,Option<i64>>(2)?,"expiresAt":r.get::<_,Option<i64>>(3)?}))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
        if usage::context::identity(&home)?!=identity{return Err("账号或日志来源已切换，请重新读取".into());}
        Ok(serde_json::json!({"account":account,"cards":cards}))
    }).await.map_err(|e|e.to_string())?
}

#[tauri::command]
async fn update_current_usage(
    app: tauri::AppHandle,
    thread_ids: Option<Vec<String>>,
) -> Result<(), String> {
    if thread_ids
        .as_ref()
        .is_some_and(|ids| ids.iter().any(|id| !is_thread_id(id)))
    {
        return Err("Chat ID 格式无效".into());
    }
    let snapshot = app
        .state::<SnapshotState>()
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    tauri::async_runtime::spawn_blocking(move || {
        let home = source::codex_home()?;
        let identity = usage::context::identity(&home)?;
        let history = usage::ledger::history(&home)?;
        let from = history
            .cycles
            .iter()
            .filter(|c| c.minutes == 10080 && c.ended_at.is_none())
            .map(|c| c.started_at.unwrap_or(c.observed_start))
            .min()
            .ok_or("尚无当前额度周期")?;
        usage::costs::index(
            &home,
            snapshot.as_ref(),
            &usage::costs::Query {
                from: Some(from),
                thread_ids,
                ..Default::default()
            },
            |_, _| {},
        )?;
        if usage::context::identity(&home)? != identity {
            return Err("账号或日志来源已切换，忽略旧任务".into());
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_chat_preview(
    thread_id: String,
    revision: Option<u64>,
) -> Result<preview::transcript::Update, String> {
    if !is_thread_id(&thread_id) {
        return Err("Chat ID 格式无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || preview::transcript::read(&thread_id, revision))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn preview_attachment(
    thread_id: String,
    offset: u64,
    index: usize,
    open: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        preview::transcript::attachment(&thread_id, offset, index, open)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_chat_metrics(
    app: tauri::AppHandle,
    thread_id: String,
    turn_id: Option<String>,
    latest_only: Option<bool>,
    summary_only: Option<bool>,
    turn_offset: Option<usize>,
    detail_revision: Option<String>,
) -> Result<metrics::ChatMetrics, String> {
    if !is_thread_id(&thread_id) || turn_id.as_deref().is_some_and(|id| !is_thread_id(id)) {
        return Err("Chat ID 格式无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut data=(|| {
        let home = source::codex_home()?;
        if summary_only.unwrap_or(false) {
            return usage::jobs::run(format!("detail|{}|{thread_id}",usage::live_memory::context(&home)?),60,||metrics::details::read_summary(&home, &thread_id));
        }
        if !latest_only.unwrap_or(false) {
            return usage::jobs::run(format!("detail|{}|{thread_id}",usage::live_memory::context(&home)?),60,||metrics::details::read(
                &home,
                &thread_id,
                turn_offset.unwrap_or(0),
                detail_revision.as_deref(),
            ));
        }
        let identity = usage::context::identity(&home).ok();
        let mut data = metrics::read_latest(&home, &thread_id, turn_id.as_deref())?;
        if data.usage_batches.is_empty() {
            data.usage_batches = data
                .turns
                .iter()
                .map(|t| (t.model.clone(), t.service_tier.clone(), t.requests.clone()))
                .collect();
        }
        // Statistics remain available when quota identity or its optional disk cache is unavailable.
        if identity.is_some() && identity == usage::context::identity(&home).ok() {
            let _ = usage::costs::reuse_current(&home, &data,identity.as_deref().unwrap());
        }
        metrics::details::strip(&mut data);
        Ok(data)
        })()?;
        data.last_activity_at=app.state::<SnapshotState>().0.lock().map_err(|e|e.to_string())?.as_ref().and_then(|s|s.chats.iter().find(|c|c.id==thread_id)).map(|c|c.last_activity_at).filter(|at|*at>0);
        Ok(data)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn get_chat_title_totals(thread_id: String, force:Option<bool>) -> Result<usage::costs::ChatTitleTotals, String> {
    if !is_thread_id(&thread_id) { return Err("Chat ID 格式无效".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let identity = source::snapshot_identity()?;
        let home = source::codex_home()?;
        let account = usage::context::identity(&home).ok();
        if force.unwrap_or(false) {let _=storage::results::invalidate_chat(&home,&thread_id);}
        let totals = usage::costs::chat_title_totals(&home, &thread_id)?;
        if identity != source::snapshot_identity()? || account != usage::context::identity(&home).ok() {
            return Err("账号或日志来源已切换，请重新读取".into());
        }
        Ok(totals)
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
fn warm_chat_title_totals(app:tauri::AppHandle,batch:u32,requests:Vec<(String,String,bool)>)->Result<(),String>{
    if requests.len()>2048||requests.iter().any(|(id,key,_)|!is_thread_id(id)||key.len()>4096){return Err("统计任务无效".into());}
    let home=source::codex_home()?;
    let context=usage::live_memory::context(&home)?;
    std::thread::Builder::new().name("pane-usage-batch".into()).spawn(move||{
        let queue=std::sync::Mutex::new(std::collections::VecDeque::from(requests));
        std::thread::scope(|scope|{
            for _ in 0..usage::live_memory::MAX_CONCURRENT_CHAT_PARSES {
                scope.spawn(||loop{
                    let Some((id,key,force))=queue.lock().ok().and_then(|mut q|q.pop_front()) else{break;};
                    let result=usage::jobs::run(format!("chat|{context}|{id}"),60,||{
                        if usage::live_memory::context(&home)?!=context{return Err("统计上下文已变化".to_string());}
                        if force {let _=storage::results::invalidate_chat(&home,&id);}
                        let data=usage::costs::chat_title_totals(&home,&id)?;
                        metrics::details::read(&home,&id,0,None)?;
                        if usage::live_memory::context(&home)?!=context{return Err("统计上下文已变化".to_string());}
                        Ok(data)
                    });
                    let (data,error)=match result{Ok(data)=>(Some(data),None),Err(error)=>(None,Some(error))};
                    let _=app.emit("chat-title-totals-ready",serde_json::json!({"batch":batch,"id":id,"key":key,"data":data,"error":error}));
                });
            }
        });
        let _=app.emit("chat-title-totals-finished",batch);
    }).map(|_|()).map_err(|e|e.to_string())
}

#[tauri::command]
fn log_preview_event(logger: tauri::State<'_, diagnostics::Logger>, message: String, scope: Option<String>) {
    let message = message.replace('\r', " ").replace('\n', " ");
    let scope = match scope.as_deref() {
        Some("refresh") => "source_refresh",
        Some("tiers") => "source_tiers",
        _ => "[DEBUG-preview]",
    };
    logger.debug(format!("{scope} frontend {message}"));
}

#[tauri::command]
fn open_project_directory(project_path: String) -> Result<(), String> {
    let path = std::path::Path::new(&project_path)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !path.is_dir() {
        return Err("Project path 不是目录".into());
    }
    Command::new("explorer.exe")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_always_on_top(window: tauri::Window, enabled: bool) -> Result<(), String> {
    window
        .set_always_on_top(enabled)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn set_window_mode(
    window: tauri::Window,
    state: tauri::State<'_, window_attach::State>,
    tray_state: tauri::State<'_, window_attach::TrayState>,
    logger: tauri::State<'_, diagnostics::Logger>,
    mode: String,
) -> Result<(), String> {
    let value = match mode.as_str() {
        "normal" => 0,
        "codex" => 1,
        "global" => 2,
        _ => return Err("窗口模式无效".into()),
    };
    logger.info(format!("window mode requested mode={mode}"));
    let result = window_attach::set_mode(&window, &state, tray_state.inner(), &logger, value);
    if let Err(error) = &result {
        logger.error(format!("window mode failed mode={mode} error={error}"));
    }
    result
}

#[tauri::command]
async fn run_project_pin(project_id: String, enabled: bool) -> Result<(), String> {
    if !is_thread_id(&project_id) {
        return Err("Project ID 格式无效".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        codex_app_mcp::run_project_pin(&project_id, enabled, 1_000)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn is_thread_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

fn encode_query_component(value: &str) -> String {
    let mut encoded = String::new();
    for &byte in value.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char);
            }
            _ => encoded.push_str(&format!("%{byte:02X}")),
        }
    }
    encoded
}

fn new_chat_uri(project_id: Option<&str>, project_path: Option<&str>) -> Result<String, String> {
    if project_id.is_none() {
        return Ok("codex://threads/new".to_string());
    }
    Ok(project_path
        .filter(|path| !path.is_empty() && std::path::Path::new(path).is_dir())
        .map(|path| format!("codex://threads/new?path={}", encode_query_component(path)))
        .unwrap_or_else(|| "codex://threads/new".to_string()))
}

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        // Follow mode hides the HWND directly, so Tauri may still think it is visible.
        if matches!(window.is_visible(), Ok(false)) {
            let _ = window.hide();
        }
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn restore_main(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<window_attach::TrayState>() {
        state.clear_user_closed();
        state.clear_auto_closed();
    }
    show_main(app);
}

fn focus_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
    }
}

fn handle_close_request(window: &tauri::Window) -> &'static str {
    let logger = window
        .try_state::<diagnostics::Logger>()
        .map(|state| state.inner().clone());
    if let Some(state) = window.app_handle().try_state::<window_attach::TrayState>() {
        state.mark_user_closed();
    }
    logger
        .as_ref()
        .map(|logger| logger.info("close request action=hide reason=user-closed"));
    if let Err(error) = window.hide() {
        logger
            .as_ref()
            .map(|logger| logger.error(format!("close request hide failed error={error}")));
    }
    "hidden"
}

#[tauri::command]
fn minimize_to_tray(window: tauri::Window) -> Result<(), String> {
    if let Some(state) = window.app_handle().try_state::<window_attach::TrayState>() {
        state.mark_user_closed();
    }
    window.hide().map_err(|error| error.to_string())
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "打开", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let icon = app
        .default_window_icon()
        .cloned()
        .or_else(|| tauri::image::Image::from_bytes(include_bytes!("../icons/icon.ico")).ok())
        .expect("tray icon");
    TrayIconBuilder::new()
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("CodexChatPane")
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => restore_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } = event
            {
                restore_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

#[tauri::command]
fn request_close(window: tauri::Window) -> Result<&'static str, String> {
    Ok(handle_close_request(&window))
}

#[tauri::command]
fn get_folder_layout(app: tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
    let _=app;
    storage::prefs::read_layout(&storage::db::open(&source::codex_home()?)?)
}

#[tauri::command]
fn get_ui_preferences()->Result<serde_json::Map<String,serde_json::Value>,String>{storage::prefs::get(&source::codex_home()?)}
#[tauri::command]
fn patch_ui_preferences(patch:serde_json::Map<String,serde_json::Value>)->Result<(),String>{storage::prefs::patch(&source::codex_home()?,&patch)}
#[tauri::command]
fn update_chat_pref(chat_id:String,patch:serde_json::Map<String,serde_json::Value>)->Result<(),String>{storage::prefs::patch_chat(&source::codex_home()?,&chat_id,&patch)}

#[tauri::command]
fn export_data_file()->Result<Option<String>,String>{
    let Some(path)=rfd::FileDialog::new().set_title("导出数据").set_file_name("CodexChatPane.pane-data.json").add_filter("JSON",&["json"]).save_file() else{return Ok(None);};
    storage::transfer::export(&source::codex_home()?,&path)?;Ok(Some(path.to_string_lossy().into()))
}
#[tauri::command]
fn select_data_import()->Option<String>{rfd::FileDialog::new().set_title("导入数据").add_filter("JSON",&["json"]).pick_file().map(|p|p.to_string_lossy().into())}
#[tauri::command]
fn inspect_data_import(path:String)->Result<storage::transfer::Preview,String>{storage::transfer::inspect(&source::codex_home()?,std::path::Path::new(&path))}
#[tauri::command]
fn apply_data_import(app:tauri::AppHandle,path:String,expected_hash:String)->Result<storage::transfer::Summary,String>{
    let home=source::codex_home()?;
    let result=usage::context::replace_data(&home,||storage::transfer::apply(&home,std::path::Path::new(&path),&expected_hash))?;
    usage::pricing::invalidate(&source::codex_home()?);
    for event in ["pane-chat-tree-changed","pane-data-imported","quota-history-changed","usage-context-changed","pane-prices-changed"]{let _=app.emit(event,());}Ok(result)
}

fn json_to_toml(value: &serde_json::Value) -> Result<toml::Value, String> {
    Ok(match value {
        serde_json::Value::Null => return Err("TOML 不支持空值".into()),
        serde_json::Value::Bool(flag) => toml::Value::Boolean(*flag),
        serde_json::Value::Number(number) => {
            if let Some(integer) = number.as_i64() {
                toml::Value::Integer(integer)
            } else if let Some(unsigned) = number.as_u64() {
                toml::Value::Integer(i64::try_from(unsigned).map_err(|_| "数字无效".to_string())?)
            } else if let Some(float) = number.as_f64() {
                toml::Value::Float(float)
            } else {
                return Err("数字无效".into());
            }
        }
        serde_json::Value::String(text) => toml::Value::String(text.clone()),
        serde_json::Value::Array(items) => toml::Value::Array(
            items
                .iter()
                .map(json_to_toml)
                .collect::<Result<Vec<_>, _>>()?,
        ),
        serde_json::Value::Object(map) => {
            let mut table = toml::Table::new();
            for (key, child) in map {
                if child.is_null() {
                    continue;
                }
                table.insert(key.clone(), json_to_toml(child)?);
            }
            toml::Value::Table(table)
        }
    })
}

fn toml_to_json(value: &toml::Value) -> serde_json::Value {
    match value {
        toml::Value::String(text) => serde_json::Value::String(text.clone()),
        toml::Value::Integer(integer) => serde_json::json!(*integer),
        toml::Value::Float(float) => serde_json::json!(*float),
        toml::Value::Boolean(flag) => serde_json::Value::Bool(*flag),
        toml::Value::Datetime(datetime) => serde_json::Value::String(datetime.to_string()),
        toml::Value::Array(items) => {
            serde_json::Value::Array(items.iter().map(toml_to_json).collect())
        }
        toml::Value::Table(table) => {
            let mut map = serde_json::Map::new();
            for (key, child) in table {
                map.insert(key.clone(), toml_to_json(child));
            }
            serde_json::Value::Object(map)
        }
    }
}

fn unwrap_storage_field(
    data: &serde_json::Map<String, serde_json::Value>,
    key: &str,
) -> Result<Option<serde_json::Value>, String> {
    match data.get(key) {
        None | Some(serde_json::Value::Null) => Ok(None),
        Some(serde_json::Value::String(raw)) if key == "CodexChatPane.language" => {
            Ok(Some(serde_json::Value::String(raw.clone())))
        }
        Some(serde_json::Value::String(raw)) => serde_json::from_str(raw)
            .map(Some)
            .map_err(|error| error.to_string()),
        Some(value) => Ok(Some(value.clone())),
    }
}

fn normalize_export_json(value: serde_json::Value) -> Result<serde_json::Value, String> {
    let Some(root) = value.as_object() else {
        return Err("工具配置格式无效".into());
    };
    let Some(data) = root.get("data").and_then(|item| item.as_object()) else {
        return Ok(value);
    };
    let mut document = serde_json::Map::new();
    document.insert(
        "version".into(),
        serde_json::json!(root
            .get("version")
            .and_then(|item| item.as_u64())
            .unwrap_or(1)),
    );
    if let Some(language) = unwrap_storage_field(data, "CodexChatPane.language")? {
        document.insert("language".into(), language);
    }
    if let Some(preferences) = unwrap_storage_field(data, "CodexChatPane.preferences-v1")? {
        document.insert("preferences".into(), preferences);
    }
    if let Some(folders) = unwrap_storage_field(data, "CodexChatPane.folders-v1")? {
        document.insert("folders".into(), folders);
    }
    if let Some(dynamic) = unwrap_storage_field(data, "CodexChatPane.dynamic-v1")? {
        document.insert("dynamic".into(), dynamic);
    }
    Ok(serde_json::Value::Object(document))
}

fn exported_toml(payload: &serde_json::Value) -> Result<String, String> {
    if payload.get("version").and_then(|value| value.as_u64()) != Some(1) {
        return Err("工具配置格式无效".into());
    }
    let value = json_to_toml(payload)?;
    let table = value
        .as_table()
        .cloned()
        .ok_or_else(|| "工具配置格式无效".to_string())?;
    toml::to_string_pretty(&table).map_err(|error| error.to_string())
}

fn parse_exported_contents(contents: &str) -> Result<serde_json::Value, String> {
    if contents.len() > 5 * 1024 * 1024 {
        return Err("配置文件超过 5 MiB".into());
    }
    if contents.trim_start().starts_with('{') {
        let value: serde_json::Value =
            serde_json::from_str(contents).map_err(|error| error.to_string())?;
        normalize_export_json(value)
    } else {
        let table: toml::Table =
            toml::from_str(contents).map_err(|error: toml::de::Error| error.to_string())?;
        Ok(toml_to_json(&toml::Value::Table(table)))
    }
}

#[tauri::command]
fn export_config_file(payload: serde_json::Value) -> Result<Option<String>, String> {
    let toml = exported_toml(&storage::transfer::config_only(payload))?;
    if toml.len() > 5 * 1024 * 1024 {
        return Err("配置文件超过 5 MiB".into());
    }
    let Some(path) = rfd::FileDialog::new()
        .set_title("导出工具配置")
        .set_file_name("CodexChatPane-config.toml")
        .add_filter("TOML", &["toml"])
        .save_file()
    else {
        return Ok(None);
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    fs::write(&path, toml).map_err(|error| error.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn parse_exported_config(contents: String) -> Result<serde_json::Value, String> {
    parse_exported_contents(&contents).map(storage::transfer::config_only)
}

#[tauri::command]
fn save_folder_layout(app: tauri::AppHandle, layout: serde_json::Value) -> Result<(), String> {
    if !layout.is_object() {
        return Err("文件夹布局无效".into());
    }
    let _=app;
    storage::prefs::save_layout(&source::codex_home()?,&layout)
}

#[cfg(test)]
fn write_folder_layout(path: &std::path::Path, layout: &serde_json::Value) -> Result<(), String> {
    if fs::read(path)
        .ok()
        .and_then(|contents| serde_json::from_slice(&contents).ok())
        .as_ref()
        == Some(layout)
    {
        return Ok(());
    }
    fs::create_dir_all(path.parent().ok_or("配置目录无效")?).map_err(|error| error.to_string())?;
    fs::write(
        path,
        serde_json::to_string_pretty(layout).map_err(|error| error.to_string())?,
    )
    .map_err(|error| error.to_string())
}

pub(crate) fn open_uri(uri: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        win_shell::open(uri)
    }
    #[cfg(not(windows))]
    {
        let _ = uri;
        Err("Deep Link 仅支持 Windows".into())
    }
}

#[cfg(windows)]
mod win_shell {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[repr(C)]
    struct OpenAsInfo {
        file: *const u16,
        class: *const u16,
        flags: u32,
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHOpenWithDialog(owner: *mut core::ffi::c_void, info: *const OpenAsInfo) -> i32;
        fn ShellExecuteW(
            hwnd: *mut core::ffi::c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    pub(super) fn choose_viewer(path: &std::path::Path) -> Result<(), String> {
        let file: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
        let info = OpenAsInfo {
            file: file.as_ptr(),
            class: std::ptr::null(),
            flags: 4,
        };
        let result = unsafe { SHOpenWithDialog(std::ptr::null_mut(), &info) };
        if result >= 0 || result as u32 == 0x800704C7 {
            Ok(())
        } else {
            Err(format!("无法选择打开方式：{result:#x}"))
        }
    }

    pub fn open(uri: &str) -> Result<(), String> {
        const SW_SHOWNORMAL: i32 = 1;
        let operation: Vec<u16> = OsStr::new("open").encode_wide().chain([0u16]).collect();
        let file: Vec<u16> = OsStr::new(uri).encode_wide().chain([0u16]).collect();
        let code = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                operation.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if code > 32 {
            Ok(())
        } else {
            Err(format!("无法请求 Windows 打开 Deep Link：{code}"))
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(
            |app, args, _| match read_internal_test_event(&args) {
                Ok(Some(event)) => {
                    restore_main(app);
                    if let Err(error) = app.emit_to("main", "internal-test-event", event) {
                        app.state::<diagnostics::Logger>()
                            .warn(format!("test event delivery failed error={error}"));
                    }
                }
                Ok(None) => focus_main(app),
                Err(error) => {
                    app.state::<diagnostics::Logger>().warn(error);
                    focus_main(app);
                }
            },
        ))
        .manage(SnapshotState::default())
        .manage(ChatTreePicker::default())
        .manage(radar::RadarState::default())
        .manage(window_attach::State::default())
        .manage(window_attach::TrayState::default())
        .setup(|app| {
            let data_dir = app_data_dir().map_err(std::io::Error::other)?;
            let isolated_test=app.config().identifier=="com.codexchatpane.isolated-test";
            storage::paths::set_isolated(isolated_test);
            let home=source::codex_home().map_err(std::io::Error::other)?;
            let webview_dir=storage::paths::webview_data_dir(&home).map_err(std::io::Error::other)?;
            app.manage(WebviewDataDir(webview_dir.clone()));
            let log_path = storage::paths::runtime_dir(&home).join("logs/window-attach.log");
            let logger = diagnostics::Logger::new(log_path.clone(), diagnostics::Level::default());
            let mut debug_port = 0;
            match read_tool_config(app.handle()) {
                Ok(Some(config)) => {
                    logger.set_level(config.log_level);
                    debug_port = config.remote_debugging_port;
                }
                Ok(None) => {}
                Err(error) => logger.warn(format!("tool config read failed error={error}")),
            }
            app.manage(RemoteDebuggingPort(debug_port));
            app.manage(logger.clone());
            usage::jobs::set_logger(logger.clone());
            let mut builder =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("CodexChatPane")
                    .inner_size(760.0, 900.0)
                    .min_inner_size(320.0, 240.0)
                    .resizable(true)
                    .decorations(false)
                    .shadow(false)
                    .skip_taskbar(true)
                    .drag_and_drop(false)
                    .disable_drag_drop_handler()
                    .visible(false)
                    .focused(!isolated_test)
                    .data_directory(webview_dir);
            if isolated_test {
                builder=builder.initialization_script(format!("window.__PANE_TEST_INSTANCE__={};",serde_json::json!({"identifier":app.config().identifier,"pid":std::process::id(),"dataDirectory":data_dir,"token":std::env::var("PANE_TEST_TOKEN").unwrap_or_default()})));
            }
            if let Some(args) = debug_browser_args(debug_port) {
                builder = builder.additional_browser_args(&args);
            }
            let main = builder.build()?;
            window_attach::hide_taskbar(&main,&logger);
            if !isolated_test {main.show()?;}
            if let Err(error) = source_watch::start_chat_tree(app.handle().clone(), &data_dir) {
                logger.warn(format!("chat tree watch failed error={error}"));
            }
            let api_port=if isolated_test {18992} else {18990};
            if let Err(error)=local_api::start(app.handle().clone(),api_port) {
                logger.warn(format!("local API unavailable address=127.0.0.1:{api_port} error={error}"));
            }
            if isolated_test {return Ok(());}
            let price_window_events = app.handle().clone();
            usage::pricing::start(move || { let _ = price_window_events.emit("pane-prices-changed", ()); });
            window_attach::configure_main_frame(&main, &logger);
            logger.info(format!(
                "app startup logLevel={} logPath={} remoteDebuggingPort={debug_port}",
                logger.level().as_str(),
                log_path.display()
            ));
            setup_tray(app)?;
            window_attach::start(
                app.handle().clone(),
                app.state::<window_attach::State>().inner().clone(),
                app.state::<window_attach::TrayState>().inner().clone(),
                logger,
            );
            if let Ok(home) = source::codex_home() {
                if let Err(error) = source_watch::start(app.handle().clone(), &home) {
                    app.state::<diagnostics::Logger>()
                        .warn(format!("source watcher unavailable error={error}"));
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "codex-radar" {
                    api.prevent_close();
                    radar::hide_window(window.app_handle());
                    return;
                }
                if matches!(
                    window.label(),
                    "conversation-preview" | "chat-metrics" | "usage-history" | CHAT_TREE_PICKER_LABEL
                ) {
                    return;
                }
                api.prevent_close();
                handle_close_request(window);
            }
        })
        .invoke_handler(tauri::generate_handler![
            chat_list_align::align_chat_list,
            radar::get_codex_radar_models,
            radar::read_codex_radar_source,
            radar::open_codex_radar,
            radar::show_codex_radar,
            radar::codex_radar_visible,
            radar::hide_codex_radar,
            get_snapshot,
            get_catalog_snapshot,
            get_codex_chat_selection,
            get_chat_tree,
            change_chat_tree,
            get_chat_tree_picker,
            open_chat_tree_picker,
            get_chat_activity,
            get_chat_service_tiers,
            get_live_rate_limits,
            open_usage_window,
            get_quota_history,
            get_quota_notices,
            mark_quota_notices_seen,
            dismiss_quota_notice,
            get_usage_consumption,
            update_current_usage,
            get_tool_config,
            save_tool_config,
            restart_app,
            open_chat,
            run_codex_action,
            mark_codex_threads_read,
            new_chat,
            open_conversation_preview_window,
            open_chat_metrics_window,
            get_chat_preview,
            preview_attachment,
            get_chat_metrics,
            get_chat_title_totals,
            get_reset_cards,
            warm_chat_title_totals,
            log_preview_event,
            report_internal_test_event,
            open_project_directory,
            set_always_on_top,
            set_window_mode,
            run_project_pin,
            request_close,
            minimize_to_tray,
            get_folder_layout,
            save_folder_layout,
            get_ui_preferences,
            patch_ui_preferences,
            update_chat_pref,
            export_data_file,
            select_data_import,
            inspect_data_import,
            apply_data_import,
            export_config_file,
            parse_exported_config
        ])
        .build(tauri::generate_context!())
        .expect("error while building CodexChatPane")
        .run(|app,event| {
            if matches!(event,tauri::RunEvent::Exit) {
                if let Ok(home)=source::codex_home() {
                    if let Err(error)=storage::db::checkpoint(&home) {app.state::<diagnostics::Logger>().warn(format!("storage checkpoint failed: {error}"));}
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::diagnostics;
    use super::{
        debug_browser_args, encode_query_component, exported_toml, is_thread_id, new_chat_uri,
        normalize_tool_config, parse_exported_contents, parse_internal_test_event,
        write_folder_layout, ToolConfig,
    };

    #[test]
    fn internal_test_event_is_data_only_and_bounded() {
        let event =
            parse_internal_test_event(br#"{"event":"quota.reset-notice","data":{"remaining":19}}"#)
                .unwrap();
        assert_eq!(event.event, "quota.reset-notice");
        assert_eq!(event.data["remaining"], 19);
        assert!(parse_internal_test_event(br#"{"event":"../bad event"}"#).is_err());
        assert!(parse_internal_test_event(&vec![b'x'; 64 * 1024 + 1]).is_err());
    }

    #[test]
    fn remote_debugging_is_opt_in_with_a_valid_port() {
        let legacy = toml::from_str::<ToolConfig>("").unwrap();
        assert_eq!(legacy.remote_debugging_port, 0);
        assert_eq!(debug_browser_args(0), None);
        for port in [1, 9222, 65535] {
            let config: ToolConfig =
                toml::from_str(&format!("remoteDebuggingPort = {port}")).unwrap();
            assert_eq!(config.remote_debugging_port, port);
            let args = debug_browser_args(port).unwrap();
            assert!(args.contains("--remote-debugging-address=127.0.0.1"));
            assert!(args.contains(&format!("--remote-debugging-port={port}")));
            assert!(args.contains("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection"));
        }
        for value in ["-1", "65536", "1.5", "\"9222\""] {
            assert!(
                toml::from_str::<ToolConfig>(&format!("remoteDebuggingPort = {value}")).is_err()
            );
        }
    }

    #[test]
    fn optional_feature_requires_explicit_true_and_stays_out_of_default_config() {
        for text in ["", "codexRadarEnabled = false"] {
            let config: ToolConfig = toml::from_str(text).unwrap();
            assert!(!config.codex_radar_enabled);
            assert!(!toml::to_string(&config).unwrap().contains("codexRadar"));
            assert!(serde_json::to_value(config)
                .unwrap()
                .get("codexRadarEnabled")
                .is_none());
        }
        let enabled: ToolConfig = toml::from_str("codexRadarEnabled = true").unwrap();
        assert!(enabled.codex_radar_enabled);
        assert!(toml::to_string(&enabled)
            .unwrap()
            .contains("codexRadarEnabled = true"));
        assert!(toml::from_str::<ToolConfig>("codexRadarEnabled = 'true'").is_err());
    }

    #[test]
    fn validates_deep_link_identifier() {
        assert!(is_thread_id("01a05584-bd46-7ef1-8afc-b1d5b00cc6e6"));
        assert!(!is_thread_id("../bad?path"));
        assert_eq!(
            new_chat_uri(None, Some(r"D:\stale-project")).unwrap(),
            "codex://threads/new"
        );
        assert_eq!(
            new_chat_uri(Some("project-id"), Some(r"D:\missing-project")).unwrap(),
            "codex://threads/new"
        );
        let existing_project = std::env::current_dir().unwrap();
        let existing_project_path = existing_project.to_str().unwrap();
        assert!(
            !new_chat_uri(Some("project-id"), Some(existing_project_path))
                .unwrap()
                .contains("projectId"),
            "new chat must not use the obsolete projectId deep link"
        );
        assert_eq!(
            new_chat_uri(Some("project-id"), Some(existing_project_path)).unwrap(),
            format!(
                "codex://threads/new?path={}",
                encode_query_component(existing_project_path)
            )
        );
        let config = ToolConfig {
            language: "zh".into(),
            theme: "dark".into(),
            theme_family: "tokyo".into(),
            window_pinned: true,
            window_mode: "codex".into(),
            font_tab: 15.0,
            font_pane: 13.0,
            font_row: 11.5,
            font_row_bold: false,
            window_width: Some(840.0),
            show_date_bars: true,
            preview_enabled: true,
            codex_mcp_enabled: Some(true),
            ..ToolConfig::default()
        };
        let parsed = toml::from_str::<ToolConfig>(&toml::to_string(&config).unwrap()).unwrap();
        assert_eq!(parsed.theme_family, "tokyo");
        assert_eq!(parsed.font_tab, 15.0);
        assert_eq!(parsed.font_pane, 13.0);
        assert_eq!(parsed.font_row, 11.5);
        assert!(!parsed.font_row_bold);
        assert_eq!(parsed.window_width, Some(840.0));
        assert_eq!(parsed.window_mode, "codex");
        assert!(parsed.show_date_bars);
        assert!(parsed.preview_enabled);
        assert_eq!(parsed.codex_mcp_enabled, Some(true));
        assert_eq!(parsed.log_level, diagnostics::Level::Info);
        assert_eq!(parsed.quota_refresh_minutes, 3);
        let serialized = toml::to_string(&parsed).unwrap();
        assert!(serialized.contains("codexMcpEnabled = true"));
        assert!(serialized.contains("previewEnabled = true"));
        assert!(!serialized.contains("closeToTray"));
        assert!(serialized.contains("logLevel = \"info\""));
        assert!(serialized.contains("quotaRefreshMinutes = 3"));
        let legacy = toml::from_str::<ToolConfig>(
            "language = \"zh\"\ntheme = \"dark\"\nthemeFamily = \"tokyo\"\nwindowPinned = true\n",
        )
        .unwrap();
        assert_eq!(legacy.font_tab, 15.0);
        assert_eq!(legacy.font_pane, 13.0);
        assert_eq!(legacy.font_row, 11.5);
        assert!(legacy.font_row_bold);
        assert_eq!(legacy.window_width, None);
        assert_eq!(legacy.window_mode, "");
        assert!(legacy.show_date_bars);
        assert!(!legacy.preview_enabled);
        assert_eq!(legacy.codex_mcp_enabled, None);
        assert_eq!(legacy.log_level, diagnostics::Level::Info);
        assert_eq!(legacy.quota_refresh_minutes, 3);
        assert!(!toml::to_string(&legacy)
            .unwrap()
            .contains("codexMcpEnabled"));
    }

    #[test]
    fn physical_window_position_replaces_legacy_coordinates() {
        let legacy = toml::from_str::<ToolConfig>("windowX = -1872.0\nwindowY = 93.0\n").unwrap();
        assert_eq!(legacy.window_physical_x, None);
        assert_eq!(legacy.window_physical_y, None);
        let serialized = toml::to_string(&legacy).unwrap();
        assert!(!serialized.contains("windowX"));
        assert!(!serialized.contains("windowY"));
        let config = normalize_tool_config(ToolConfig {
            window_physical_x: Some(-3743.6),
            window_physical_y: Some(186.2),
            ..ToolConfig::default()
        })
        .unwrap();
        let serialized = toml::to_string(&config).unwrap();
        assert!(serialized.contains("windowPhysicalX = -3744.0"));
        assert!(serialized.contains("windowPhysicalY = 186.0"));
        let parsed = toml::from_str::<ToolConfig>(&serialized).unwrap();
        assert_eq!(parsed.window_physical_x, Some(-3744.0));
        assert_eq!(parsed.window_physical_y, Some(186.0));
        assert!(normalize_tool_config(ToolConfig {
            window_physical_x: Some(f64::NAN),
            ..ToolConfig::default()
        })
        .is_err());
    }

    #[test]
    fn clamps_out_of_range_tool_config_numbers() {
        let config = normalize_tool_config(ToolConfig {
            language: "zh".into(),
            theme: "dark".into(),
            theme_family: "tokyo".into(),
            window_pinned: true,
            window_mode: "codex".into(),
            font_tab: 7.0,
            font_pane: 21.0,
            font_row: 11.25,
            window_width: Some(252.0),
            quota_refresh_minutes: 0,
            show_date_bars: true,
            codex_mcp_enabled: None,
            ..ToolConfig::default()
        })
        .unwrap();
        assert_eq!(config.font_tab, 8.0);
        assert_eq!(config.font_pane, 20.0);
        assert_eq!(config.font_row, 11.5);
        assert_eq!(config.window_width, Some(320.0));
        assert_eq!(config.quota_refresh_minutes, 1);
        let wide = normalize_tool_config(ToolConfig {
            language: "en".into(),
            theme: "light".into(),
            theme_family: "ayu".into(),
            window_pinned: false,
            window_mode: "normal".into(),
            font_tab: 15.0,
            font_pane: 13.0,
            font_row: 11.5,
            window_width: Some(5120.0),
            quota_refresh_minutes: 255,
            show_date_bars: true,
            codex_mcp_enabled: None,
            ..ToolConfig::default()
        })
        .unwrap();
        assert_eq!(wide.window_width, Some(4000.0));
        assert_eq!(wide.quota_refresh_minutes, 10);
        assert_eq!(wide.theme, "light");
        assert_eq!(wide.theme_family, "tokyo");
        assert_eq!(normalize_tool_config(ToolConfig {theme:"system".into(),..ToolConfig::default()}).unwrap().theme,"system");
        assert!(normalize_tool_config(ToolConfig {
            language: "".into(),
            theme: "dark".into(),
            theme_family: "tokyo".into(),
            ..ToolConfig::default()
        })
        .is_err());
    }

    #[test]
    fn unchanged_folder_layout_preserves_existing_file() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("folders.json");
        let compact = r#"{"openFolders":[]}"#;
        std::fs::write(&path, compact).unwrap();

        write_folder_layout(&path, &serde_json::json!({"openFolders": []})).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), compact);

        write_folder_layout(&path, &serde_json::json!({"openFolders": ["Work"]})).unwrap();
        assert!(std::fs::read_to_string(path).unwrap().contains("Work"));
    }

    #[test]
    fn exports_readable_toml_with_folders() {
        let payload = serde_json::json!({
            "version": 1,
            "language": "zh",
            "folders": {
                "projectFolders": ["Alpha"],
                "chatFolders": [{"project": "stock", "path": "Work"}],
                "projects": [{"id": "p1", "folder": "Alpha"}],
                "chats": [{"id": "c1", "folder": "Work"}]
            }
        });
        let toml = exported_toml(&payload).unwrap();
        assert!(toml.contains("language = \"zh\""));
        assert!(toml.contains("[folders]"));
        assert!(toml.contains("[[folders.projects]]") || toml.contains("Alpha"));
        assert!(!toml.contains("CodexChatPane.folders-v1"));
        assert!(!toml.contains("auto:"));
        let parsed = parse_exported_contents(&toml).unwrap();
        assert_eq!(parsed["language"], "zh");
        assert_eq!(parsed["folders"]["projectFolders"][0], "Alpha");
        assert_eq!(parsed["folders"]["projects"][0]["folder"], "Alpha");
        assert_eq!(parsed["folders"]["chats"][0]["folder"], "Work");
        assert_eq!(parsed["folders"]["chatFolders"][0]["path"], "Work");
    }

    #[test]
    fn parses_legacy_nested_json_export() {
        let legacy = serde_json::json!({
            "version": 1,
            "data": {
                "CodexChatPane.language": "en",
                "CodexChatPane.folders-v1": "{\"localProjectFolders\":[\"Beta\"]}"
            }
        });
        let parsed = parse_exported_contents(&legacy.to_string()).unwrap();
        assert_eq!(parsed["language"], "en");
        assert_eq!(parsed["folders"]["localProjectFolders"][0], "Beta");
    }
}
