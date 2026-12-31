mod commands;
mod git;
mod setup;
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
async fn setup_check_git() -> setup::git_env::GitCheckResult {
    setup::git_env::check_git_environment().await
}

#[tauri::command]
async fn setup_install_git(app: tauri::AppHandle) -> Result<setup::git_env::GitCheckResult, String> {
    setup::git_env::install_git_environment(app).await
}

#[tauri::command]
async fn setup_add_git_to_path(
    executable_path: Option<String>,
) -> Result<setup::git_env::GitCheckResult, String> {
    setup::git_env::add_git_to_path(executable_path.as_deref()).await
}

#[tauri::command]
async fn setup_locate_git(app: tauri::AppHandle) -> Result<Option<setup::git_env::GitCheckResult>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let mut dialog = app.dialog().file().set_title("Locate Git executable");
    #[cfg(target_os = "windows")]
    {
        dialog = dialog.add_filter("Git executable", &["exe"]);
    }
    dialog.pick_file(move |file| {
        let _ = tx.send(file);
    });
    let Some(file_path) = rx.await.map_err(|e| format!("Dialog failed: {e}"))? else {
        return Ok(None);
    };
    let path_buf = file_path
        .into_path()
        .map_err(|e| format!("Invalid file path: {e}"))?;
    let on_path = path_buf
        .parent()
        .and_then(|dir| std::env::var("PATH").ok().map(|p| setup::git_env::path_contains_dir(&p, dir)))
        .unwrap_or(false);
    let res = setup::git_env::validate_git_executable(&path_buf, on_path).await?;
    Ok(Some(res))
}

#[tauri::command]
async fn setup_check_git_config() -> setup::git_config::GitConfigStatus {
    setup::git_config::check_git_config(None).await
}

#[tauri::command]
async fn setup_save_git_config(
    user_name: String,
    user_email: String,
    default_branch: Option<String>,
) -> Result<setup::git_config::GitConfigStatus, String> {
    setup::git_config::save_git_config(&user_name, &user_email, default_branch.as_deref(), None).await
}

#[tauri::command]
fn auth_get_status(state: tauri::State<AppRuntime>) -> setup::github_auth::AuthStatusResponse {
    setup::github_auth::build_auth_status(&state.state_dir)
}

#[tauri::command]
async fn auth_start_device_flow(
    client_id: Option<String>,
) -> Result<setup::github_auth::DeviceFlowStart, String> {
    setup::github_auth::start_device_flow(client_id.as_deref()).await
}

#[tauri::command]
async fn auth_poll_device_flow(
    state: tauri::State<'_, AppRuntime>,
    device_code: String,
    client_id: Option<String>,
) -> Result<setup::github_auth::DeviceFlowPollResponse, String> {
    Ok(setup::github_auth::poll_device_flow(
        &state.state_dir,
        &device_code,
        client_id.as_deref(),
    )
    .await)
}

#[tauri::command]
async fn auth_login_pat(
    state: tauri::State<'_, AppRuntime>,
    token: String,
) -> Result<setup::github_auth::GitHubProfile, String> {
    setup::github_auth::login_with_pat(&state.state_dir, &token).await
}

#[tauri::command]
async fn auth_auto_connect(
    state: tauri::State<'_, AppRuntime>,
) -> Result<Option<setup::github_auth::GitHubProfile>, String> {
    setup::github_auth::auto_connect_local(&state.state_dir).await
}

#[tauri::command]
fn auth_continue_offline(state: tauri::State<AppRuntime>) -> setup::github_auth::AuthStatusResponse {
    setup::github_auth::continue_offline(&state.state_dir)
}

#[tauri::command]
fn auth_logout(state: tauri::State<AppRuntime>) -> setup::github_auth::AuthStatusResponse {
    setup::github_auth::logout(&state.state_dir)
}

#[tauri::command]
fn setup_complete_onboarding(state: tauri::State<AppRuntime>) -> setup::github_auth::AuthStatusResponse {
    setup::github_auth::complete_onboarding(&state.state_dir)
}

#[tauri::command]
fn auth_ssh_status() -> Result<setup::ssh_auth::SshKeyStatus, String> {
    setup::ssh_auth::get_ssh_status()
}

#[tauri::command]
async fn auth_ssh_generate(
    comment: Option<String>,
    force_regenerate: Option<bool>,
) -> Result<setup::ssh_auth::SshKeyStatus, String> {
    setup::ssh_auth::generate_ssh_key(comment.as_deref(), force_regenerate.unwrap_or(false)).await
}

#[tauri::command]
async fn auth_ssh_verify(
    state: tauri::State<'_, AppRuntime>,
) -> Result<setup::github_auth::GitHubProfile, String> {
    setup::ssh_auth::verify_ssh_connection(&state.state_dir).await
}

#[tauri::command]
fn auth_ssh_cleanup(key_path: String) -> Result<(), String> {
    setup::ssh_auth::cleanup_ssh_key(&key_path)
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
            .title("Git Alpha")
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
fn window_toggle_maximize(window: tauri::Window) {
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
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
fn clipboard_read(app: tauri::AppHandle) -> Result<String, String> {
    if let Ok(text) = app.clipboard().read_text() {
        return Ok(text);
    }
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"]);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        if let Ok(out) = cmd.output() {
            if out.status.success() {
                return Ok(String::from_utf8_lossy(&out.stdout).to_string());
            }
        }
    }
    Err("Clipboard is empty".to_string())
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
        .join("Git Alpha");
    let panic_dir = state_dir.clone();
    std::panic::set_hook(Box::new(move |info| {
        let _ = std::fs::create_dir_all(&panic_dir);
        let _ = std::fs::write(panic_dir.join("panic.log"), format!("{info}\n"));
    }));
    let runtime = AppRuntime::load(state_dir);
    let initial_payload = runtime.build_gg_payload(true);
    let initial_root = runtime.project_root.lock().ok().and_then(|g| g.clone());
    let init_script = format!(
        "window.__GITALPHA_INITIAL_GG_STATE__ = {};",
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
            let mut main_win_builder =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("Git Alpha")
                    .inner_size(1200.0, 780.0)
                    .min_inner_size(640.0, 420.0)
                    .decorations(false)
                    .shadow(true)
                    .visible(false)
                    .initialization_script(&init_script);
            if let Some(icon) = app.default_window_icon() {
                main_win_builder = main_win_builder.icon(icon.clone())?;
            }
            let main_win = main_win_builder.build()?;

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
                    if let Ok(is_max) = win_clone.is_maximized() {
                        let runtime = win_clone.state::<AppRuntime>();
                        if let Ok(mut prev) = runtime.last_maximized.lock() {
                            if *prev != is_max {
                                *prev = is_max;
                                let _ = win_clone.emit("window:maximized-changed", is_max);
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
            setup_check_git,
            setup_install_git,
            setup_add_git_to_path,
            setup_locate_git,
            setup_check_git_config,
            setup_save_git_config,
            auth_get_status,
            auth_start_device_flow,
            auth_poll_device_flow,
            auth_login_pat,
            auth_auto_connect,
            auth_continue_offline,
            auth_logout,
            auth_ssh_status,
            auth_ssh_generate,
            auth_ssh_verify,
            auth_ssh_cleanup,
            setup_complete_onboarding,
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
            clipboard_read,
            shell_open_external,
            shell_open_path,
            shell_open_terminal,
            askpass_respond,
            gg_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running Git Alpha Tauri application");
}
