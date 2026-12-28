mod commands;
mod git;
mod state;
mod watcher;

use commands::gg::{handle_gg_request, open_external_url_impl, open_terminal_impl};
use git::askpass::AskpassState;
use git::{detect_git, repo_root};
use serde_json::{json, Value};
use state::AppRuntime;
use std::path::PathBuf;
use tauri::{
    Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, Theme, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;
use watcher::RepoWatcher;

#[tauri::command]
fn app_get_state(state: tauri::State<AppRuntime>) -> Value {
    let project_root = state.project_root.lock().ok().and_then(|g| g.clone());
    let last_project = state
        .app_state
        .lock()
        .ok()
        .and_then(|g| g.last_project_path.clone());
    json!({
        "projectRoot": project_root,
        "lastProjectPath": last_project
    })
}

#[tauri::command]
async fn app_get_git_status() -> Value {
    let (available, version, error) = detect_git().await;
    json!({
        "available": available,
        "version": version,
        "error": error
    })
}

#[tauri::command]
async fn gg_initial_state(state: tauri::State<'_, AppRuntime>) -> Result<Value, String> {
    let (available, _, _) = detect_git().await;
    Ok(state.build_gg_payload(available))
}

#[tauri::command]
async fn project_choose(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppRuntime>,
    watcher: tauri::State<'_, RepoWatcher>,
) -> Result<Value, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Choose a Git project")
        .pick_folder(move |folder| {
            let _ = tx.send(folder);
        });

    let picked = rx.await.ok().flatten();

    let Some(folder) = picked else {
        return Ok(json!({}));
    };
    let folder_path = folder.to_string();

    let Some(root) = repo_root(&folder_path).await else {
        app.dialog()
            .message("The selected folder is not a Git repository.")
            .kind(MessageDialogKind::Error)
            .title("GitFloat")
            .blocking_show();
        return Ok(json!({}));
    };

    state.set_project_root(Some(root.clone()));
    watcher.start(app, &root);
    Ok(json!({ "root": root }))
}

#[tauri::command]
async fn project_open_last(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppRuntime>,
    watcher: tauri::State<'_, RepoWatcher>,
) -> Result<Value, String> {
    let last = state
        .app_state
        .lock()
        .ok()
        .and_then(|g| g.last_project_path.clone());
    let Some(candidate) = last else {
        return Ok(json!({}));
    };
    let Some(root) = repo_root(&candidate).await else {
        return Ok(json!({}));
    };
    state.set_project_root(Some(root.clone()));
    watcher.start(app, &root);
    Ok(json!({ "root": root }))
}

#[tauri::command]
fn project_refresh(app: tauri::AppHandle) {
    let _ = app.emit("gg:response", json!({ "command": "refresh" }));
}

#[tauri::command]
fn window_minimize(window: tauri::Window) {
    let _ = window.minimize();
}

fn taskbar_safe_work_area(monitor: &Monitor) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    let work = monitor.work_area();
    let mon_pos = monitor.position();
    let mon_size = monitor.size();

    let mut height = work.size.height;
    // Leave a 2px strip at the bottom when work_area spans the full monitor height
    // (e.g. Windows auto-hide taskbar) so Windows does not treat the borderless
    // window as fullscreen and suppress the taskbar on hover.
    if work.position.y == mon_pos.y && work.size.height >= mon_size.height {
        height = mon_size.height.saturating_sub(2);
    }

    (work.position, PhysicalSize::new(work.size.width, height))
}

fn clamp_initial_bounds(monitor: &Monitor) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    let (work_pos, work_size) = taskbar_safe_work_area(monitor);
    let scale = monitor.scale_factor();
    let target_w = (1200.0 * scale).round() as u32;
    let target_h = (780.0 * scale).round() as u32;
    let margin = (32.0 * scale).round() as u32;

    let max_w = work_size.width.saturating_sub(margin).max(1);
    let max_h = work_size.height.saturating_sub(margin).max(1);
    let w = target_w.min(max_w);
    let h = target_h.min(max_h);

    let x = work_pos.x + ((work_size.width.saturating_sub(w)) / 2) as i32;
    let y = work_pos.y + ((work_size.height.saturating_sub(h)) / 2) as i32;
    (PhysicalPosition::new(x, y), PhysicalSize::new(w, h))
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::Window, state: tauri::State<AppRuntime>) {
    let is_max = state.last_maximized.lock().map(|g| *g).unwrap_or(false);
    if is_max {
        let _ = window.unmaximize();
        let restored = state.restore_bounds.lock().ok().and_then(|mut g| g.take());
        if let Some((pos, size)) = restored {
            let _ = window.set_size(size);
            let _ = window.set_position(pos);
        } else if let Ok(Some(mon)) = window.current_monitor().or_else(|_| window.primary_monitor()) {
            let (pos, size) = clamp_initial_bounds(&mon);
            let _ = window.set_size(size);
            let _ = window.set_position(pos);
        }
        if let Ok(mut prev) = state.last_maximized.lock() {
            *prev = false;
        }
        let _ = window.emit("window:maximized-changed", false);
        return;
    }

    if let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size()) {
        if let Ok(mut guard) = state.restore_bounds.lock() {
            *guard = Some((pos, size));
        }
    }

    if let Ok(Some(mon)) = window.current_monitor().or_else(|_| window.primary_monitor()) {
        let (pos, size) = taskbar_safe_work_area(&mon);
        let _ = window.set_position(pos);
        let _ = window.set_size(size);
        if let Ok(mut prev) = state.last_maximized.lock() {
            *prev = true;
        }
        let _ = window.emit("window:maximized-changed", true);
    } else {
        let _ = window.maximize();
    }
}

#[tauri::command]
fn window_close(window: tauri::Window) {
    let _ = window.close();
}

#[tauri::command]
fn window_set_theme(window: tauri::Window, theme: String) {
    let next = if theme == "light" {
        Theme::Light
    } else {
        Theme::Dark
    };
    let _ = window.set_theme(Some(next));
}

#[tauri::command]
fn window_toggle_overlay(window: tauri::Window, enabled: bool) -> bool {
    let _ = window.set_always_on_top(enabled);
    if !enabled {
        let _ = window.set_ignore_cursor_events(false);
    }
    enabled
}

#[tauri::command]
fn overlay_set_ignore_mouse(window: tauri::Window, ignore: bool) {
    let _ = window.set_ignore_cursor_events(ignore);
}

#[tauri::command]
fn overlay_set_wheel_capture(_enabled: bool) {}

#[tauri::command]
fn clipboard_write(app: tauri::AppHandle, text: String) -> bool {
    app.clipboard().write_text(text).is_ok()
}

#[tauri::command]
fn shell_open_external(app: tauri::AppHandle, url: String) -> bool {
    open_external_url_impl(&app, &url).is_ok()
}

#[tauri::command]
fn shell_open_path(
    app: tauri::AppHandle,
    state: tauri::State<AppRuntime>,
    project_path: String,
) -> bool {
    let matches_root = state
        .project_root
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .map(|root| root == project_path)
        .unwrap_or(false);
    if !matches_root {
        return false;
    }
    app.opener().open_path(project_path, None::<&str>).is_ok()
}

#[tauri::command]
fn shell_open_terminal(state: tauri::State<AppRuntime>) -> bool {
    let root = state.project_root.lock().ok().and_then(|g| g.clone());
    let Some(cwd) = root else {
        return false;
    };
    open_terminal_impl(&cwd).is_ok()
}

#[tauri::command]
fn askpass_respond(state: tauri::State<AskpassState>, id: u64, value: String) {
    state.respond(id, value);
}

#[tauri::command]
async fn gg_request(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppRuntime>,
    watcher: tauri::State<'_, RepoWatcher>,
    msg: Value,
) -> Result<(), String> {
    handle_gg_request(app, state, watcher, msg).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state_dir = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("GitFloat");
    let panic_dir = state_dir.clone();
    std::panic::set_hook(Box::new(move |info| {
        let _ = std::fs::create_dir_all(&panic_dir);
        let _ = std::fs::write(panic_dir.join("panic.log"), format!("{info}\n"));
    }));
    let runtime = AppRuntime::load(state_dir);
    let initial_payload = runtime.build_gg_payload(true);
    let initial_root = runtime.project_root.lock().ok().and_then(|g| g.clone());
    let init_script = format!(
        "window.__GITFLOAT_INITIAL_GG_STATE__ = {};",
        serde_json::to_string(&initial_payload).unwrap_or_else(|_| "{}".to_string())
    );

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .manage(runtime)
        .manage(RepoWatcher::new())
        .manage(AskpassState::new())
        .setup(move |app| {
            let main_win =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("GitFloat")
                    .inner_size(1200.0, 780.0)
                    .min_inner_size(640.0, 420.0)
                    .decorations(false)
                    .shadow(true)
                    .visible(false)
                    .initialization_script(&init_script)
                    .build()?;

            if let Ok(Some(mon)) = main_win.current_monitor().or_else(|_| main_win.primary_monitor()) {
                let (pos, size) = clamp_initial_bounds(&mon);
                let _ = main_win.set_size(size);
                let _ = main_win.set_position(pos);
            } else {
                let _ = main_win.center();
            }

            if let Some(ref root) = initial_root {
                app.state::<RepoWatcher>().start(app.handle().clone(), root);
            }

            let win_clone = main_win.clone();
            main_win.on_window_event(move |event| {
                if let WindowEvent::Resized(_) = event {
                    if win_clone.is_maximized().unwrap_or(false) {
                        let _ = win_clone.unmaximize();
                        if let Ok(Some(mon)) = win_clone.current_monitor().or_else(|_| win_clone.primary_monitor()) {
                            let (pos, size) = taskbar_safe_work_area(&mon);
                            let _ = win_clone.set_position(pos);
                            let _ = win_clone.set_size(size);
                        }
                        let runtime = win_clone.state::<AppRuntime>();
                        if let Ok(mut prev) = runtime.last_maximized.lock() {
                            if !*prev {
                                *prev = true;
                                let _ = win_clone.emit("window:maximized-changed", true);
                            }
                        };
                    }
                }
            });

            let _ = main_win.show();
            let _ = main_win.set_focus();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_get_state,
            app_get_git_status,
            gg_initial_state,
            project_choose,
            project_open_last,
            project_refresh,
            window_minimize,
            window_toggle_maximize,
            window_close,
            window_set_theme,
            window_toggle_overlay,
            overlay_set_ignore_mouse,
            overlay_set_wheel_capture,
            clipboard_write,
            shell_open_external,
            shell_open_path,
            shell_open_terminal,
            askpass_respond,
            gg_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running GitFloat Tauri application");
}
