use crate::git::types::GitStash;
use crate::git::{actions, details, loader, remotes, repo_root, UNCOMMITTED};
use crate::state::{default_repo_state, AppRuntime};
use crate::watcher::RepoWatcher;
use serde_json::{json, Value};
use std::path::Path;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

const NOT_AVAILABLE: &str = "This action is not available in Git Alpha yet.";

pub fn open_external_url_impl(app: &AppHandle, raw_url: &str) -> Result<(), String> {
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

pub fn open_terminal_impl(cwd: &str) -> Result<(), String> {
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

fn str_field<'a>(msg: &'a Value, key: &str) -> &'a str {
    msg.get(key).and_then(|v| v.as_str()).unwrap_or("")
}

fn opt_str_field<'a>(msg: &'a Value, key: &str) -> Option<&'a str> {
    msg.get(key).and_then(|v| v.as_str())
}

fn bool_field(msg: &Value, key: &str, default: bool) -> bool {
    msg.get(key).and_then(|v| v.as_bool()).unwrap_or(default)
}

fn i64_field(msg: &Value, key: &str, default: i64) -> i64 {
    msg.get(key).and_then(|v| v.as_i64()).unwrap_or(default)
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

pub async fn handle_gg_request(
    app: AppHandle,
    state: State<'_, AppRuntime>,
    watcher: State<'_, RepoWatcher>,
    msg: Value,
) -> Result<(), String> {
    let cmd_name = str_field(&msg, "command");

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
            let _ = app.emit("gg:response", json!({ "command": "setGlobalViewState", "error": err }));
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
            let _ = app.emit("gg:response", json!({ "command": "setWorkspaceViewState", "error": err }));
        }
        "setRepoState" => {
            if let (Some(repo), Some(next_state)) = (opt_str_field(&msg, "repo"), msg.get("state")) {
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
                            if let (Some(base), Some(saved_obj)) = (repo_state.as_object_mut(), saved.as_object()) {
                                for (k, v) in saved_obj {
                                    base.insert(k.clone(), v.clone());
                                }
                            }
                        }
                    }
                    repos.insert(candidate.clone(), repo_state);
                    valid_root = Some(candidate.clone());
                    watcher.start(app.clone(), candidate);
                } else {
                    state.set_project_root(None);
                    watcher.stop();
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
            let repo = str_field(&msg, "repo");
            let show_remote_branches = bool_field(&msg, "showRemoteBranches", true);
            let show_stashes = bool_field(&msg, "showStashes", true);
            let hide_remotes = string_array(msg.get("hideRemotes"));

            let mut info = loader::get_repo_info(repo, show_remote_branches, show_stashes, &hide_remotes).await;
            let mut is_repo = true;
            if info.error.is_some() {
                is_repo = repo_root(repo).await.is_some();
                if !is_repo {
                    info.error = None;
                }
            }
            if is_repo {
                state.set_project_root(Some(repo.to_string()));
                watcher.start(app.clone(), repo);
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
            let repo = str_field(&msg, "repo");
            let branches_opt = msg.get("branches").and_then(|v| v.as_array()).map(|arr| {
                arr.iter().filter_map(|x| x.as_str().map(String::from)).collect::<Vec<String>>()
            });
            let max_commits = msg.get("maxCommits").and_then(|v| v.as_u64()).unwrap_or(300) as usize;
            let show_tags = bool_field(&msg, "showTags", true);
            let show_remote_branches = bool_field(&msg, "showRemoteBranches", true);
            let include_reflogs = bool_field(&msg, "includeCommitsMentionedByReflogs", false);
            let only_first_parent = bool_field(&msg, "onlyFollowFirstParent", false);
            let ordering = commit_ordering_str(msg.get("commitOrdering"));
            let remotes_list = string_array(msg.get("remotes"));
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
                &remotes_list,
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
            let repo = str_field(&msg, "repo");
            let remotes_list = string_array(msg.get("remotes"));
            let data = loader::get_config(repo, &remotes_list).await;
            let mut resp = serde_json::to_value(&data).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("loadConfig"));
                obj.insert("repo".to_string(), json!(repo));
            }
            let _ = app.emit("gg:response", resp);
        }
        "commitDetails" => {
            let repo = str_field(&msg, "repo");
            let commit_hash = str_field(&msg, "commitHash");
            let has_parents = bool_field(&msg, "hasParents", true);
            let refresh = bool_field(&msg, "refresh", false);

            let data = if commit_hash == UNCOMMITTED {
                details::get_uncommitted_details(repo).await
            } else if let Some(stash_obj) = msg.get("stash").filter(|v| !v.is_null()) {
                let base_hash = str_field(stash_obj, "baseHash");
                let untracked = opt_str_field(stash_obj, "untrackedFilesHash");
                details::get_stash_details(repo, commit_hash, base_hash, untracked).await
            } else {
                details::get_commit_details(repo, commit_hash, has_parents).await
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
            let repo = str_field(&msg, "repo");
            let data = details::get_commit_comparison(repo, str_field(&msg, "fromHash"), str_field(&msg, "toHash")).await;
            let mut resp = serde_json::to_value(&data).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("compareCommits"));
                obj.insert("commitHash".to_string(), json!(str_field(&msg, "commitHash")));
                obj.insert("compareWithHash".to_string(), json!(str_field(&msg, "compareWithHash")));
                obj.insert("codeReview".to_string(), Value::Null);
                obj.insert("refresh".to_string(), json!(bool_field(&msg, "refresh", false)));
            }
            let _ = app.emit("gg:response", resp);
        }
        "tagDetails" => {
            let repo = str_field(&msg, "repo");
            let tag_name = str_field(&msg, "tagName");
            let data = details::get_tag_details(repo, tag_name).await;
            let mut resp = serde_json::to_value(&data).unwrap_or_else(|_| json!({}));
            if let Some(obj) = resp.as_object_mut() {
                obj.insert("command".to_string(), json!("tagDetails"));
                obj.insert("tagName".to_string(), json!(tag_name));
                obj.insert("commitHash".to_string(), json!(str_field(&msg, "commitHash")));
            }
            let _ = app.emit("gg:response", resp);
        }
        "copyToClipboard" => {
            let err = app.clipboard().write_text(str_field(&msg, "data")).err().map(|e| e.to_string());
            let _ = app.emit("gg:response", json!({ "command": "copyToClipboard", "type": msg.get("type").cloned().unwrap_or(Value::Null), "error": err }));
        }
        "copyFilePath" => {
            let repo = str_field(&msg, "repo");
            let file_path = str_field(&msg, "filePath");
            let target = if bool_field(&msg, "absolute", false) {
                Path::new(repo).join(file_path).to_string_lossy().into_owned()
            } else {
                file_path.to_string()
            };
            let err = app.clipboard().write_text(target).err().map(|e| e.to_string());
            let _ = app.emit("gg:response", json!({ "command": "copyFilePath", "error": err }));
        }
        "openExternalUrl" => {
            let err = open_external_url_impl(&app, str_field(&msg, "url")).err();
            let _ = app.emit("gg:response", json!({ "command": "openExternalUrl", "error": err }));
        }
        "openTerminal" => {
            let err = open_terminal_impl(str_field(&msg, "repo")).err();
            let _ = app.emit("gg:response", json!({ "command": "openTerminal", "error": err }));
        }
        "showErrorMessage" => {
            app.dialog()
                .message(str_field(&msg, "message"))
                .kind(MessageDialogKind::Error)
                .title("Git Alpha")
                .blocking_show();
        }
        // ---- Phase 3: Local & Remote Git Mutations (serialized with repo_lock + muted watcher) ----
        "addTag" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let repo = str_field(&msg, "repo");
            let tag_name = str_field(&msg, "tagName");
            let commit_hash = str_field(&msg, "commitHash");
            let push_to_remote = opt_str_field(&msg, "pushToRemote");
            let mut errors = vec![actions::add_tag(
                repo,
                tag_name,
                commit_hash,
                i64_field(&msg, "type", 0),
                str_field(&msg, "message"),
                bool_field(&msg, "force", false),
            ).await];
            if errors[0].is_none() {
                if let Some(remote) = push_to_remote {
                    errors.extend(remotes::push_tag(&app, repo, tag_name, &[remote.to_string()], commit_hash, false).await);
                }
            }
            let _ = app.emit("gg:response", json!({
                "command": "addTag",
                "repo": repo,
                "tagName": tag_name,
                "pushToRemote": push_to_remote,
                "commitHash": commit_hash,
                "errors": errors
            }));
        }
        "deleteTag" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::delete_tag(str_field(&msg, "repo"), str_field(&msg, "tagName"), opt_str_field(&msg, "deleteOnRemote")).await;
            let _ = app.emit("gg:response", json!({ "command": "deleteTag", "error": err }));
        }
        "applyStash" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::apply_stash(str_field(&msg, "repo"), str_field(&msg, "selector"), bool_field(&msg, "reinstateIndex", false)).await;
            let _ = app.emit("gg:response", json!({ "command": "applyStash", "error": err }));
        }
        "popStash" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::pop_stash(str_field(&msg, "repo"), str_field(&msg, "selector"), bool_field(&msg, "reinstateIndex", false)).await;
            let _ = app.emit("gg:response", json!({ "command": "popStash", "error": err }));
        }
        "dropStash" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::drop_stash(str_field(&msg, "repo"), str_field(&msg, "selector")).await;
            let _ = app.emit("gg:response", json!({ "command": "dropStash", "error": err }));
        }
        "pushStash" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::push_stash(str_field(&msg, "repo"), str_field(&msg, "message"), bool_field(&msg, "includeUntracked", true)).await;
            let _ = app.emit("gg:response", json!({ "command": "pushStash", "error": err }));
        }
        "branchFromStash" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::branch_from_stash(str_field(&msg, "repo"), str_field(&msg, "selector"), str_field(&msg, "branchName")).await;
            let _ = app.emit("gg:response", json!({ "command": "branchFromStash", "error": err }));
        }
        "checkoutBranch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let repo = str_field(&msg, "repo");
            let mut errors = vec![actions::checkout_branch(repo, str_field(&msg, "branchName"), opt_str_field(&msg, "remoteBranch")).await];
            let pull_afterwards = msg.get("pullAfterwards").cloned().unwrap_or(Value::Null);
            if errors[0].is_none() && !pull_afterwards.is_null() {
                errors.push(remotes::pull_branch(
                    &app,
                    repo,
                    str_field(&pull_afterwards, "branchName"),
                    str_field(&pull_afterwards, "remote"),
                    bool_field(&pull_afterwards, "createNewCommit", false),
                    bool_field(&pull_afterwards, "squash", false),
                ).await);
            }
            let _ = app.emit("gg:response", json!({ "command": "checkoutBranch", "pullAfterwards": pull_afterwards, "errors": errors }));
        }
        "checkoutCommit" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::checkout_commit(str_field(&msg, "repo"), str_field(&msg, "commitHash")).await;
            let _ = app.emit("gg:response", json!({ "command": "checkoutCommit", "error": err }));
        }
        "createBranch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let errors = actions::create_branch(
                str_field(&msg, "repo"),
                str_field(&msg, "branchName"),
                str_field(&msg, "commitHash"),
                bool_field(&msg, "checkout", false),
                bool_field(&msg, "force", false),
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "createBranch", "errors": errors }));
        }
        "deleteBranch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let repo = str_field(&msg, "repo");
            let branch_name = str_field(&msg, "branchName");
            let delete_on_remotes = string_array(msg.get("deleteOnRemotes"));
            let mut errors = vec![actions::delete_branch(repo, branch_name, bool_field(&msg, "forceDelete", false)).await];
            if errors[0].is_none() {
                for remote in &delete_on_remotes {
                    errors.push(remotes::delete_remote_branch(&app, repo, branch_name, remote).await);
                }
            }
            let _ = app.emit("gg:response", json!({
                "command": "deleteBranch",
                "repo": repo,
                "branchName": branch_name,
                "deleteOnRemotes": delete_on_remotes,
                "errors": errors
            }));
        }
        "renameBranch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::rename_branch(str_field(&msg, "repo"), str_field(&msg, "oldName"), str_field(&msg, "newName")).await;
            let _ = app.emit("gg:response", json!({ "command": "renameBranch", "error": err }));
        }
        "cherrypickCommit" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::cherrypick_commit(
                str_field(&msg, "repo"),
                str_field(&msg, "commitHash"),
                i64_field(&msg, "parentIndex", 0),
                bool_field(&msg, "recordOrigin", false),
                bool_field(&msg, "noCommit", false),
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "cherrypickCommit", "errors": [err] }));
        }
        "revertCommit" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::revert_commit(str_field(&msg, "repo"), str_field(&msg, "commitHash"), i64_field(&msg, "parentIndex", 0)).await;
            let _ = app.emit("gg:response", json!({ "command": "revertCommit", "error": err }));
        }
        "resetToCommit" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::reset_to_commit(str_field(&msg, "repo"), str_field(&msg, "commit"), str_field(&msg, "resetMode")).await;
            let _ = app.emit("gg:response", json!({ "command": "resetToCommit", "error": err }));
        }
        "dropCommit" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::drop_commit(str_field(&msg, "repo"), str_field(&msg, "commitHash")).await;
            let _ = app.emit("gg:response", json!({ "command": "dropCommit", "error": err }));
        }
        "merge" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let action_on = i64_field(&msg, "actionOn", 0);
            let err = actions::merge(
                str_field(&msg, "repo"),
                str_field(&msg, "obj"),
                action_on,
                bool_field(&msg, "createNewCommit", true),
                bool_field(&msg, "squash", false),
                bool_field(&msg, "noCommit", false),
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "merge", "actionOn": action_on, "error": err }));
        }
        "rebase" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let action_on = i64_field(&msg, "actionOn", 0);
            let interactive = bool_field(&msg, "interactive", false);
            let err = actions::rebase(
                str_field(&msg, "repo"),
                str_field(&msg, "obj"),
                action_on,
                bool_field(&msg, "ignoreDate", true),
                interactive,
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "rebase", "actionOn": action_on, "interactive": interactive, "error": err }));
        }
        "cleanUntrackedFiles" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::clean_untracked_files(str_field(&msg, "repo"), bool_field(&msg, "directories", true)).await;
            let _ = app.emit("gg:response", json!({ "command": "cleanUntrackedFiles", "error": err }));
        }
        "createArchive" => {
            let repo = str_field(&msg, "repo");
            let git_ref = str_field(&msg, "ref");
            let (tx, rx) = tokio::sync::oneshot::channel();
            app.dialog()
                .file()
                .set_title("Create Archive")
                .add_filter("Archives", &["zip", "tar"])
                .save_file(move |file_path| {
                    let _ = tx.send(file_path);
                });
            let saved = rx.await.ok().flatten();
            let err = if let Some(path) = saved {
                actions::create_archive(repo, git_ref, &path.to_string()).await
            } else {
                None
            };
            let _ = app.emit("gg:response", json!({ "command": "createArchive", "error": err }));
        }
        "resetFileToRevision" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = actions::reset_file_to_revision(str_field(&msg, "repo"), str_field(&msg, "commitHash"), str_field(&msg, "filePath")).await;
            let _ = app.emit("gg:response", json!({ "command": "resetFileToRevision", "error": err }));
        }
        "editUserDetails" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let repo = str_field(&msg, "repo");
            let location = str_field(&msg, "location");
            let mut errors = vec![
                actions::set_config_value(repo, "user.name", str_field(&msg, "name"), location).await,
                actions::set_config_value(repo, "user.email", str_field(&msg, "email"), location).await,
            ];
            if errors[0].is_none() && errors[1].is_none() {
                if bool_field(&msg, "deleteLocalName", false) {
                    errors.push(actions::unset_config_value(repo, "user.name", location).await);
                }
                if bool_field(&msg, "deleteLocalEmail", false) {
                    errors.push(actions::unset_config_value(repo, "user.email", location).await);
                }
            }
            let _ = app.emit("gg:response", json!({ "command": "editUserDetails", "errors": errors }));
        }
        "deleteUserDetails" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let repo = str_field(&msg, "repo");
            let location = str_field(&msg, "location");
            let mut errors = Vec::new();
            if bool_field(&msg, "name", false) {
                errors.push(actions::unset_config_value(repo, "user.name", location).await);
            }
            if bool_field(&msg, "email", false) {
                errors.push(actions::unset_config_value(repo, "user.email", location).await);
            }
            let _ = app.emit("gg:response", json!({ "command": "deleteUserDetails", "errors": errors }));
        }
        "fetch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = remotes::fetch(
                &app,
                str_field(&msg, "repo"),
                opt_str_field(&msg, "name"),
                bool_field(&msg, "prune", false),
                bool_field(&msg, "pruneTags", false),
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "fetch", "error": err }));
        }
        "pullBranch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = remotes::pull_branch(
                &app,
                str_field(&msg, "repo"),
                str_field(&msg, "branchName"),
                str_field(&msg, "remote"),
                bool_field(&msg, "createNewCommit", false),
                bool_field(&msg, "squash", false),
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "pullBranch", "error": err }));
        }
        "pushBranch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let remotes_list = string_array(msg.get("remotes"));
            let errors = remotes::push_branch_to_multiple_remotes(
                &app,
                str_field(&msg, "repo"),
                str_field(&msg, "branchName"),
                &remotes_list,
                bool_field(&msg, "setUpstream", false),
                str_field(&msg, "mode"),
            ).await;
            let _ = app.emit("gg:response", json!({
                "command": "pushBranch",
                "willUpdateBranchConfig": bool_field(&msg, "willUpdateBranchConfig", false),
                "errors": errors
            }));
        }
        "pushTag" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let repo = str_field(&msg, "repo");
            let tag_name = str_field(&msg, "tagName");
            let remotes_list = string_array(msg.get("remotes"));
            let commit_hash = str_field(&msg, "commitHash");
            let errors = remotes::push_tag(&app, repo, tag_name, &remotes_list, commit_hash, false).await;
            let _ = app.emit("gg:response", json!({
                "command": "pushTag",
                "repo": repo,
                "tagName": tag_name,
                "remotes": remotes_list,
                "commitHash": commit_hash,
                "errors": errors
            }));
        }
        "fetchIntoLocalBranch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = remotes::fetch_into_local_branch(
                &app,
                str_field(&msg, "repo"),
                str_field(&msg, "remote"),
                str_field(&msg, "remoteBranch"),
                str_field(&msg, "localBranch"),
                bool_field(&msg, "force", false),
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "fetchIntoLocalBranch", "error": err }));
        }
        "deleteRemoteBranch" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = remotes::delete_remote_branch(&app, str_field(&msg, "repo"), str_field(&msg, "branchName"), str_field(&msg, "remote")).await;
            let _ = app.emit("gg:response", json!({ "command": "deleteRemoteBranch", "error": err }));
        }
        "addRemote" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = remotes::add_remote(
                &app,
                str_field(&msg, "repo"),
                str_field(&msg, "name"),
                str_field(&msg, "url"),
                opt_str_field(&msg, "pushUrl"),
                bool_field(&msg, "fetch", false),
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "addRemote", "error": err }));
        }
        "editRemote" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = remotes::edit_remote(
                &app,
                str_field(&msg, "repo"),
                str_field(&msg, "nameOld"),
                str_field(&msg, "nameNew"),
                opt_str_field(&msg, "urlOld"),
                opt_str_field(&msg, "urlNew"),
                opt_str_field(&msg, "pushUrlOld"),
                opt_str_field(&msg, "pushUrlNew"),
            ).await;
            let _ = app.emit("gg:response", json!({ "command": "editRemote", "error": err }));
        }
        "deleteRemote" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = remotes::delete_remote(&app, str_field(&msg, "repo"), str_field(&msg, "name")).await;
            let _ = app.emit("gg:response", json!({ "command": "deleteRemote", "error": err }));
        }
        "pruneRemote" => {
            let _guard = state.repo_lock.lock().await;
            watcher.mute_for(1500);
            let err = remotes::prune_remote(&app, str_field(&msg, "repo"), str_field(&msg, "name")).await;
            let _ = app.emit("gg:response", json!({ "command": "pruneRemote", "error": err }));
        }
        "viewDiff" => {
            let repo = str_field(&msg, "repo");
            let from_hash = str_field(&msg, "fromHash");
            let to_hash = str_field(&msg, "toHash");
            let old_file_path = str_field(&msg, "oldFilePath");
            let new_file_path = str_field(&msg, "newFilePath");
            let file_type = str_field(&msg, "type");
            let force = bool_field(&msg, "force", false);
            match details::get_file_diff(
                &repo,
                &from_hash,
                &to_hash,
                &old_file_path,
                &new_file_path,
                &file_type,
                force,
            )
            .await
            {
                Ok(diff) => {
                    let _ = app.emit("gg:response", json!({ "command": "viewDiff", "diff": diff, "error": null }));
                }
                Err(err) => {
                    let _ = app.emit("gg:response", json!({ "command": "viewDiff", "diff": null, "error": err }));
                }
            }
        }
        "openFile" | "viewScm" | "openExtensionSettings" | "viewDiffWithWorkingFile"
        | "viewFileAtRevision" | "openExternalDirDiff" | "exportRepoConfig" | "createPullRequest"
        | "viewIssue" | "startCodeReview" | "updateCodeReview" => {
            let _ = app.emit("gg:response", json!({ "command": cmd_name, "error": NOT_AVAILABLE }));
        }
        "endCodeReview" | "fetchAvatar" | "rescanForRepos" => {}
        _ => {}
    }

    Ok(())
}
