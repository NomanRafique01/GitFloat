use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Emitter, Manager, Theme, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct AppStateData {
    last_project_path: Option<String>,
}

struct AppRuntime {
    project_root: Mutex<Option<String>>,
    app_state: Mutex<AppStateData>,
    state_dir: PathBuf,
    last_maximized: Mutex<bool>,
}

impl AppRuntime {
    fn state_file(&self) -> PathBuf {
        self.state_dir.join("app-state.json")
    }

    fn save_app_state(&self) {
        if let Ok(guard) = self.app_state.lock() {
            if let Ok(json_str) = serde_json::to_string_pretty(&*guard) {
                let _ = std::fs::create_dir_all(&self.state_dir);
                let tmp = self.state_dir.join("app-state.json.tmp");
                if std::fs::write(&tmp, json_str).is_ok() {
                    let _ = std::fs::rename(&tmp, self.state_file());
                }
            }
        }
    }
}

fn load_app_state(state_dir: &PathBuf) -> AppStateData {
    let path = state_dir.join("app-state.json");
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<AppStateData>(&s).ok())
        .unwrap_or_default()
}

fn build_initial_gg_payload(project_root: Option<&str>, git_available: bool) -> Value {
    let repos = match project_root {
        Some(root) if !root.is_empty() => json!({}),
        _ => json!({}),
    };

    json!({
        "initialState": {
            "config": {
                "commitDetailsView": {
                    "autoCenter": true,
                    "fileTreeCompactFolders": true,
                    "fileViewType": 0,
                    "location": 0
                },
                "commitOrdering": "date",
                "customBranchGlobPatterns": [],
                "customEmojiShortcodeMappings": [],
                "customPullRequestProviders": [],
                "dateFormat": { "type": 0, "iso": false },
                "defaultColumnVisibility": { "author": true, "commit": true, "date": true },
                "enhancedAccessibility": false,
                "fetchAndPrune": false,
                "fetchAndPruneTags": false,
                "fetchAvatars": false,
                "graph": {
                    "colours": [
                        "#E51D36", "#D04479", "#159B68", "#D58A27",
                        "#9454D0", "#397FD0", "#C4513E", "#83A936",
                        "#BA438E", "#159C9C", "#C4A02B", "#697EDB"
                    ],
                    "style": 0,
                    "grid": { "x": 16, "y": 24, "offsetX": 16, "offsetY": 12, "expandY": 250 },
                    "uncommittedChanges": 0
                },
                "includeCommitsMentionedByReflogs": false,
                "initialLoadCommits": 300,
                "keybindings": { "find": "f", "refresh": "r", "scrollToHead": "h", "scrollToStash": "s" },
                "loadMoreCommits": 100,
                "loadMoreCommitsAutomatically": true,
                "markdown": true,
                "mute": { "commitsNotAncestorsOfHead": false, "mergeCommits": true },
                "onlyFollowFirstParent": false,
                "onRepoLoad": { "scrollToHead": false, "showCheckedOutBranch": false, "showSpecificBranches": [] },
                "referenceLabels": { "branchLabelsAlignedToGraph": false, "combineLocalAndRemoteBranchLabels": true, "tagLabelsOnRight": false },
                "repoDropdownOrder": 0,
                "showRemoteBranches": true,
                "showStashes": true,
                "showTags": true
            },
            "isHeadless": false,
            "lastActiveRepo": project_root,
            "loadCommitsRefreshId": 0,
            "loadRepoInfoRefreshId": 0,
            "repos": repos
        },
        "globalState": {
            "alwaysAcceptCheckoutCommit": false,
            "issueLinkingConfig": null,
            "pushTagSkipRemoteCheck": false
        },
        "workspaceState": {
            "findIsCaseSensitive": false,
            "findIsRegex": false,
            "findOpenCommitDetailsView": false
        },
        "webviewState": null,
        "lastProjectPath": project_root,
        "gitAvailable": git_available
    })
}

async fn detect_git() -> Value {
    let mut cmd = tokio::process::Command::new("git");
    cmd.arg("--version");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    match cmd.output().await {
        Ok(out) if out.status.success() => {
            let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let version = raw.strip_prefix("git version ").unwrap_or(&raw).to_string();
            json!({ "available": true, "version": version, "error": null })
        }
        _ => json!({
            "available": false,
            "version": null,
            "error": "Git is not installed or not available on PATH."
        }),
    }
}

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
    detect_git().await
}

#[tauri::command]
async fn project_choose(app: tauri::AppHandle, state: tauri::State<'_, AppRuntime>) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Choose a Git project")
        .blocking_pick_folder();

    let Some(folder) = picked else {
        return Ok(json!({}));
    };
    let folder_path = folder.to_string();

    let mut cmd = tokio::process::Command::new("git");
    cmd.args(["-C", &folder_path, "rev-parse", "--show-toplevel"]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd.output().await.map_err(|e| e.to_string())?;
    if !out.status.success() {
        app.dialog()
            .message("The selected folder is not a Git repository.")
            .kind(MessageDialogKind::Error)
            .title("GitFloat")
            .blocking_show();
        return Ok(json!({}));
    }

    let root = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if let Ok(mut guard) = state.project_root.lock() {
        *guard = Some(root.clone());
    }
    if let Ok(mut guard) = state.app_state.lock() {
        guard.last_project_path = Some(root.clone());
    }
    state.save_app_state();

    Ok(json!({ "root": root }))
}

#[tauri::command]
async fn project_open_last(state: tauri::State<'_, AppRuntime>) -> Result<Value, String> {
    let last = state
        .app_state
        .lock()
        .ok()
        .and_then(|g| g.last_project_path.clone());
    let Some(path) = last else {
        return Ok(json!({}));
    };
    if let Ok(mut guard) = state.project_root.lock() {
        *guard = Some(path.clone());
    }
    Ok(json!({ "root": path }))
}

#[tauri::command]
fn project_refresh(app: tauri::AppHandle) {
    let _ = app.emit("gg:response", json!({ "command": "refresh" }));
}

#[tauri::command]
fn window_minimize(window: tauri::Window) {
    let _ = window.minimize();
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
fn overlay_set_wheel_capture(_enabled: bool) {
    // Phase 4: Windows global wheel hook for passthrough overlay scrolling
}

#[tauri::command]
fn clipboard_write(app: tauri::AppHandle, text: String) -> bool {
    app.clipboard().write_text(text).is_ok()
}

#[tauri::command]
fn shell_open_external(app: tauri::AppHandle, url: String) -> bool {
    let Ok(parsed) = url::Url::parse(url.trim()) else {
        return false;
    };
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return false;
    }
    app.opener().open_url(parsed.as_str(), None::<&str>).is_ok()
}

#[tauri::command]
fn shell_open_path(app: tauri::AppHandle, state: tauri::State<AppRuntime>, project_path: String) -> bool {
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
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("cmd.exe");
        cmd.args(["/c", "start", "cmd.exe", "/K", &format!("cd /d \"{}\"", cwd)]);
        cmd.current_dir(&cwd);
        return cmd.spawn().is_ok();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cwd;
        false
    }
}

#[tauri::command]
async fn gg_request(app: tauri::AppHandle, msg: Value) {
    let cmd_name = msg.get("command").and_then(|v| v.as_str()).unwrap_or("");
    if cmd_name == "__setState" {
        return;
    }
    // Phase 2/3 will dispatch full git engine commands here.
    let _ = app.emit(
        "gg:response",
        json!({
            "command": cmd_name,
            "error": null
        }),
    );
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state_dir = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("GitFloat");
    let loaded_app_state = load_app_state(&state_dir);
    let initial_payload = build_initial_gg_payload(loaded_app_state.last_project_path.as_deref(), true);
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
        .manage(AppRuntime {
            project_root: Mutex::new(loaded_app_state.last_project_path.clone()),
            app_state: Mutex::new(loaded_app_state),
            state_dir,
            last_maximized: Mutex::new(false),
        })
        .setup(move |app| {
            let main_win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("GitFloat")
                .inner_size(1200.0, 780.0)
                .min_inner_size(720.0, 480.0)
                .decorations(false)
                .shadow(true)
                .center()
                .visible(false)
                .initialization_script(&init_script)
                .build()?;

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

            // Show window after setup to avoid white-flash on startup
            let _ = main_win.show();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_get_state,
            app_get_git_status,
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
            gg_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running GitFloat Tauri application");
}
