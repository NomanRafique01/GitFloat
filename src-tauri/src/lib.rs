mod git;
mod state;

use git::types::GitStash;
use git::{detect_git, loader, repo_root, UNCOMMITTED};
use serde_json::{json, Value};
use state::{default_repo_state, AppRuntime};
use std::path::{Path, PathBuf};
use tauri::{Emitter, Manager, Theme, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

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
) -> Result<Value, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Choose a Git project")
        .blocking_pick_folder();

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
    Ok(json!({ "root": root }))
}

#[tauri::command]
async fn project_open_last(state: tauri::State<'_, AppRuntime>) -> Result<Value, String> {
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

fn open_external_url_impl(app: &tauri::AppHandle, raw_url: &str) -> Result<(), String> {
    let Ok(parsed) = url::Url::parse(raw_url.trim()) else {
        return Err("Refusing to open an unsafe URL.".to_string());
    };
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("Refusing to open an unsafe URL.".to_string());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| e.to_string())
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

fn open_terminal_impl(cwd: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("cmd.exe");
        cmd.args(["/c", "start", "cmd.exe", "/K", &format!("cd /d \"{cwd}\"")]);
        cmd.current_dir(cwd);
        cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cwd;
        Err("Not supported on this platform".to_string())
    }
}

#[tauri::command]
fn shell_open_terminal(state: tauri::State<AppRuntime>) -> bool {
    let root = state.project_root.lock().ok().and_then(|g| g.clone());
    let Some(cwd) = root else {
        return false;
    };
    open_terminal_impl(&cwd).is_ok()
}

fn string_array(val: Option<&Value>) -> Vec<String> {
    val.and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| item.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

fn commit_ordering_str(val: Option<&Value>) -> &'static str {
    match val {
        Some(Value::String(s)) => match s.as_str() {
            "author-date" => "author-date",
            "topo" => "topo",
            _ => "date",
        },
        Some(Value::Number(n)) => match n.as_i64() {
            Some(1) => "author-date",
            Some(2) => "topo",
            _ => "date",
        },
        _ => "date",
    }
}

#[tauri::command]
async fn gg_request(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppRuntime>,
    msg: Value,
) -> Result<(), String> {
    let cmd_name = msg.get("command").and_then(|v| v.as_str()).unwrap_or("");

    match cmd_name {
        "__setState" => {
            if let Some(webview_state) = msg.get("state") {
                if let Ok(mut gg) = state.gg_state.lock() {
                    gg.webview_state = webview_state.clone();
                }
                state.save_gg_state();
            }
        }
        "setGlobalViewState" => {
            let mut err: Option<String> = None;
            if let Some(next_state) = msg.get("state") {
                match state.gg_state.lock() {
                    Ok(mut gg) => gg.global_state = next_state.clone(),
                    Err(e) => err = Some(e.to_string()),
                }
                if err.is_none() {
                    state.save_gg_state();
                }
            }
            let _ = app.emit(
                "gg:response",
                json!({ "command": "setGlobalViewState", "error": err }),
            );
        }
        "setWorkspaceViewState" => {
            let mut err: Option<String> = None;
            if let Some(next_state) = msg.get("state") {
                match state.gg_state.lock() {
                    Ok(mut gg) => gg.workspace_state = next_state.clone(),
                    Err(e) => err = Some(e.to_string()),
                }
                if err.is_none() {
                    state.save_gg_state();
                }
            }
            let _ = app.emit(
                "gg:response",
                json!({ "command": "setWorkspaceViewState", "error": err }),
            );
        }
        "setRepoState" => {
            if let (Some(repo), Some(next_state)) = (
                msg.get("repo").and_then(|v| v.as_str()),
                msg.get("state"),
            ) {
                if let Ok(mut gg) = state.gg_state.lock() {
                    gg.repo_states.insert(repo.to_string(), next_state.clone());
                }
                state.save_gg_state();
            }
        }
        "loadRepos" => {
            let root = state.project_root.lock().ok().and_then(|g| g.clone());
            let mut repos = serde_json::Map::new();
            let mut valid_root: Option<String> = None;
            if let Some(ref candidate) = root {
                if repo_root(candidate).await.is_some() {
                    let mut repo_state = default_repo_state();
                    if let Ok(gg) = state.gg_state.lock() {
                        if let Some(saved) = gg.repo_states.get(candidate) {
                            if let (Some(base), Some(saved_obj)) =
                                (repo_state.as_object_mut(), saved.as_object())
                            {
                                for (k, v) in saved_obj {
                                    base.insert(k.clone(), v.clone());
                                }
                            }
                        }
                    }
                    repos.insert(candidate.clone(), repo_state);
                    valid_root = Some(candidate.clone());
                } else {
                    state.set_project_root(None);
                }
            }
            let _ = app.emit(
                "gg:response",
                json!({
                    "command": "loadRepos",
                    "repos": repos,
                    "lastActiveRepo": valid_root,
                    "loadViewTo": Value::Null
                }),
            );
        }
        "loadRepoInfo" => {
            let refresh_id = msg.get("refreshId").cloned().unwrap_or(json!(0));
            let repo = msg.get("repo").and_then(|v| v.as_str()).unwrap_or("");
            let show_remote_branches = msg
                .get("showRemoteBranches")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let show_stashes = msg
                .get("showStashes")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let hide_remotes = string_array(msg.get("hideRemotes"));

            let mut info =
                loader::get_repo_info(repo, show_remote_branches, show_stashes, &hide_remotes)
                    .await;
            let mut is_repo = true;
            if info.error.is_some() {
                is_repo = repo_root(repo).await.is_some();
                if !is_repo {
                    info.error = None;
                }
            }
            if is_repo {
                state.set_project_root(Some(repo.to_string()));
            }
            let mut resp = serde_json::to_value(&info).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("loadRepoInfo"));
                obj.insert("refreshId".to_string(), refresh_id);
                obj.insert("isRepo".to_string(), json!(is_repo));
            }
            let _ = app.emit("gg:response", resp);
        }
        "loadCommits" => {
            let refresh_id = msg.get("refreshId").cloned().unwrap_or(json!(0));
            let repo = msg.get("repo").and_then(|v| v.as_str()).unwrap_or("");
            let branches_opt = msg.get("branches").and_then(|v| v.as_array()).map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(String::from))
                    .collect::<Vec<String>>()
            });
            let max_commits = msg
                .get("maxCommits")
                .and_then(|v| v.as_u64())
                .unwrap_or(300) as usize;
            let show_tags = msg.get("showTags").and_then(|v| v.as_bool()).unwrap_or(true);
            let show_remote_branches = msg
                .get("showRemoteBranches")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let include_reflogs = msg
                .get("includeCommitsMentionedByReflogs")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let only_first_parent = msg
                .get("onlyFollowFirstParent")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let ordering = commit_ordering_str(msg.get("commitOrdering"));
            let remotes = string_array(msg.get("remotes"));
            let hide_remotes = string_array(msg.get("hideRemotes"));
            let stashes: Vec<GitStash> = msg
                .get("stashes")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();

            let data = loader::get_commits(
                repo,
                branches_opt.as_deref(),
                max_commits,
                show_tags,
                show_remote_branches,
                include_reflogs,
                only_first_parent,
                ordering,
                &remotes,
                &hide_remotes,
                &stashes,
            )
            .await;

            let mut resp = serde_json::to_value(&data).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("loadCommits"));
                obj.insert("refreshId".to_string(), refresh_id);
                obj.insert("onlyFollowFirstParent".to_string(), json!(only_first_parent));
            }
            let _ = app.emit("gg:response", resp);
        }
        "loadConfig" => {
            let repo = msg.get("repo").and_then(|v| v.as_str()).unwrap_or("");
            let remotes = string_array(msg.get("remotes"));
            let data = loader::get_config(repo, &remotes).await;
            let mut resp = serde_json::to_value(&data).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("loadConfig"));
                obj.insert("repo".to_string(), json!(repo));
            }
            let _ = app.emit("gg:response", resp);
        }
        "commitDetails" => {
            let repo = msg.get("repo").and_then(|v| v.as_str()).unwrap_or("");
            let commit_hash = msg.get("commitHash").and_then(|v| v.as_str()).unwrap_or("");
            let has_parents = msg
                .get("hasParents")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let refresh = msg
                .get("refresh")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            let data = if commit_hash == UNCOMMITTED {
                loader::get_uncommitted_details(repo).await
            } else if let Some(stash_obj) = msg.get("stash").filter(|v| !v.is_null()) {
                let base_hash = stash_obj
                    .get("baseHash")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let untracked = stash_obj
                    .get("untrackedFilesHash")
                    .and_then(|v| v.as_str());
                loader::get_stash_details(repo, commit_hash, base_hash, untracked).await
            } else {
                loader::get_commit_details(repo, commit_hash, has_parents).await
            };

            let mut resp = serde_json::to_value(&data).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("commitDetails"));
                obj.insert("avatar".to_string(), Value::Null);
                obj.insert("codeReview".to_string(), Value::Null);
                obj.insert("refresh".to_string(), json!(refresh));
            }
            let _ = app.emit("gg:response", resp);
        }
        "compareCommits" => {
            let repo = msg.get("repo").and_then(|v| v.as_str()).unwrap_or("");
            let commit_hash = msg.get("commitHash").and_then(|v| v.as_str()).unwrap_or("");
            let compare_with = msg
                .get("compareWithHash")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let from_hash = msg.get("fromHash").and_then(|v| v.as_str()).unwrap_or("");
            let to_hash = msg.get("toHash").and_then(|v| v.as_str()).unwrap_or("");
            let refresh = msg
                .get("refresh")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            let data = loader::get_commit_comparison(repo, from_hash, to_hash).await;
            let mut resp = serde_json::to_value(&data).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("compareCommits"));
                obj.insert("commitHash".to_string(), json!(commit_hash));
                obj.insert("compareWithHash".to_string(), json!(compare_with));
                obj.insert("codeReview".to_string(), Value::Null);
                obj.insert("refresh".to_string(), json!(refresh));
            }
            let _ = app.emit("gg:response", resp);
        }
        "tagDetails" => {
            let repo = msg.get("repo").and_then(|v| v.as_str()).unwrap_or("");
            let tag_name = msg.get("tagName").and_then(|v| v.as_str()).unwrap_or("");
            let commit_hash = msg.get("commitHash").and_then(|v| v.as_str()).unwrap_or("");
            let data = loader::get_tag_details(repo, tag_name).await;
            let mut resp = serde_json::to_value(&data).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("tagDetails"));
                obj.insert("tagName".to_string(), json!(tag_name));
                obj.insert("commitHash".to_string(), json!(commit_hash));
            }
            let _ = app.emit("gg:response", resp);
        }
        "copyToClipboard" => {
            let data = msg.get("data").and_then(|v| v.as_str()).unwrap_or("");
            let kind = msg.get("type").cloned().unwrap_or(Value::Null);
            let err = app
                .clipboard()
                .write_text(data)
                .err()
                .map(|e| e.to_string());
            let _ = app.emit(
                "gg:response",
                json!({ "command": "copyToClipboard", "type": kind, "error": err }),
            );
        }
        "copyFilePath" => {
            let repo = msg.get("repo").and_then(|v| v.as_str()).unwrap_or("");
            let file_path = msg.get("filePath").and_then(|v| v.as_str()).unwrap_or("");
            let absolute = msg
                .get("absolute")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let target = if absolute {
                Path::new(repo).join(file_path).to_string_lossy().into_owned()
            } else {
                file_path.to_string()
            };
            let err = app
                .clipboard()
                .write_text(target)
                .err()
                .map(|e| e.to_string());
            let _ = app.emit(
                "gg:response",
                json!({ "command": "copyFilePath", "error": err }),
            );
        }
        "openExternalUrl" => {
            let url = msg.get("url").and_then(|v| v.as_str()).unwrap_or("");
            let err = open_external_url_impl(&app, url).err();
            let _ = app.emit(
                "gg:response",
                json!({ "command": "openExternalUrl", "error": err }),
            );
        }
        "openTerminal" => {
            let repo = msg.get("repo").and_then(|v| v.as_str()).unwrap_or("");
            let err = open_terminal_impl(repo).err();
            let _ = app.emit(
                "gg:response",
                json!({ "command": "openTerminal", "error": err }),
            );
        }
        "showErrorMessage" => {
            let message = msg
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("An error occurred.");
            app.dialog()
                .message(message)
                .kind(MessageDialogKind::Error)
                .title("GitFloat")
                .blocking_show();
        }
        other => {
            // Phase 3 will implement write mutations, remotes, and diff actions.
            let _ = app.emit(
                "gg:response",
                json!({
                    "command": other,
                    "error": format!("Command '{other}' is scheduled for Phase 3.")
                }),
            );
        }
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let state_dir = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("GitFloat");
    let runtime = AppRuntime::load(state_dir);
    let initial_payload = runtime.build_gg_payload(true);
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
        .setup(move |app| {
            let main_win =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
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

            let _ = main_win.show();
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
            gg_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running GitFloat Tauri application");
}
