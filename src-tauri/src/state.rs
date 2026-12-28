use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PersistedAppState {
    pub last_project_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedGGState {
    pub global_state: Value,
    pub workspace_state: Value,
    pub repo_states: HashMap<String, Value>,
    pub webview_state: Value,
    pub last_active_repo: Option<String>,
    pub git_executable_path: Option<String>,
}

impl Default for PersistedGGState {
    fn default() -> Self {
        Self {
            global_state: json!({
                "alwaysAcceptCheckoutCommit": false,
                "issueLinkingConfig": null,
                "pushTagSkipRemoteCheck": false
            }),
            workspace_state: json!({
                "findIsCaseSensitive": false,
                "findIsRegex": false,
                "findOpenCommitDetailsView": false
            }),
            repo_states: HashMap::new(),
            webview_state: Value::Null,
            last_active_repo: None,
            git_executable_path: None,
        }
    }
}

pub fn default_repo_state() -> Value {
    json!({
        "cdvDivider": 0.5,
        "cdvHeight": 250,
        "columnWidths": null,
        "commitOrdering": 0,
        "fileViewType": 0,
        "hideRemotes": [],
        "includeCommitsMentionedByReflogs": 0,
        "issueLinkingConfig": null,
        "lastImportAt": 0,
        "name": null,
        "onlyFollowFirstParent": 0,
        "onRepoLoadShowCheckedOutBranch": 0,
        "onRepoLoadShowSpecificBranches": null,
        "pullRequestConfig": null,
        "showRemoteBranches": true,
        "showRemoteBranchesV2": 0,
        "showStashes": 0,
        "showTags": 0,
        "workspaceFolderIndex": null
    })
}

pub fn build_view_config() -> Value {
    json!({
        "commitDetailsView": {
            "autoCenter": true,
            "fileTreeCompactFolders": true,
            "fileViewType": 0,
            "location": 0
        },
        "commitOrdering": "date",
        "contextMenuActionsVisibility": {
            "branch": { "checkout": true, "rename": true, "delete": true, "merge": true, "rebase": true, "push": true, "viewIssue": true, "createPullRequest": true, "createArchive": true, "selectInBranchesDropdown": true, "unselectInBranchesDropdown": true, "copyName": true },
            "commit": { "addTag": true, "createBranch": true, "checkout": true, "cherrypick": true, "revert": true, "drop": true, "merge": true, "rebase": true, "reset": true, "copyHash": true, "copySubject": true },
            "commitDetailsViewFile": { "viewDiff": true, "viewFileAtThisRevision": true, "viewDiffWithWorkingFile": true, "openFile": true, "markAsReviewed": true, "markAsNotReviewed": true, "resetFileToThisRevision": true, "copyAbsoluteFilePath": true, "copyRelativeFilePath": true },
            "remoteBranch": { "checkout": true, "delete": true, "fetch": true, "merge": true, "pull": true, "viewIssue": true, "createPullRequest": true, "createArchive": true, "selectInBranchesDropdown": true, "unselectInBranchesDropdown": true, "copyName": true },
            "stash": { "apply": true, "createBranch": true, "pop": true, "drop": true, "copyName": true, "copyHash": true },
            "tag": { "viewDetails": true, "delete": true, "push": true, "createArchive": true, "copyName": true },
            "uncommittedChanges": { "stash": true, "reset": true, "clean": true, "openSourceControlView": true }
        },
        "customBranchGlobPatterns": [],
        "customEmojiShortcodeMappings": [],
        "customPullRequestProviders": [],
        "dateFormat": { "type": 0, "iso": false },
        "defaultColumnVisibility": { "author": true, "commit": true, "date": true },
        "dialogDefaults": {
            "addTag": { "pushToRemote": false, "type": 0 },
            "applyStash": { "reinstateIndex": false },
            "cherryPick": { "noCommit": false, "recordOrigin": false },
            "createBranch": { "checkout": false },
            "deleteBranch": { "forceDelete": false },
            "fetchIntoLocalBranch": { "forceFetch": false },
            "fetchRemote": { "prune": false, "pruneTags": false },
            "general": { "referenceInputSpaceSubstitution": null },
            "merge": { "noCommit": false, "noFastForward": true, "squash": false },
            "popStash": { "reinstateIndex": false },
            "pullBranch": { "noFastForward": false, "squash": false },
            "rebase": { "ignoreDate": true, "interactive": false },
            "resetCommit": { "mode": "mixed" },
            "resetUncommitted": { "mode": "mixed" },
            "stashUncommittedChanges": { "includeUntracked": true }
        },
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
    })
}

pub struct AppRuntime {
    pub project_root: Mutex<Option<String>>,
    pub app_state: Mutex<PersistedAppState>,
    pub gg_state: Mutex<PersistedGGState>,
    pub state_dir: PathBuf,
    pub last_maximized: Mutex<bool>,
    pub restore_bounds: Mutex<Option<(tauri::PhysicalPosition<i32>, tauri::PhysicalSize<u32>)>>,
    pub repo_lock: tokio::sync::Mutex<()>,
}

impl AppRuntime {
    pub fn load(state_dir: PathBuf) -> Self {
        let app_state = read_json_or_default::<PersistedAppState>(&state_dir.join("app-state.json"));
        let gg_state = read_json_or_default::<PersistedGGState>(&state_dir.join("gg-state.json"));
        let project_root = app_state.last_project_path.clone();

        Self {
            project_root: Mutex::new(project_root),
            app_state: Mutex::new(app_state),
            gg_state: Mutex::new(gg_state),
            state_dir,
            last_maximized: Mutex::new(false),
            restore_bounds: Mutex::new(None),
            repo_lock: tokio::sync::Mutex::new(()),
        }
    }

    pub fn save_app_state(&self) {
        if let Ok(guard) = self.app_state.lock() {
            atomic_write_json(&self.state_dir, "app-state.json", &*guard);
        }
    }

    pub fn save_gg_state(&self) {
        if let Ok(guard) = self.gg_state.lock() {
            atomic_write_json(&self.state_dir, "gg-state.json", &*guard);
        }
    }

    pub fn set_project_root(&self, root: Option<String>) {
        if let Ok(mut guard) = self.project_root.lock() {
            *guard = root.clone();
        }
        if let Some(ref r) = root {
            if let Ok(mut guard) = self.app_state.lock() {
                guard.last_project_path = Some(r.clone());
            }
            self.save_app_state();
            if let Ok(mut gg) = self.gg_state.lock() {
                gg.last_active_repo = Some(r.clone());
            }
            self.save_gg_state();
        }
    }

    pub fn build_gg_payload(&self, git_available: bool) -> Value {
        let project_root = self.project_root.lock().ok().and_then(|g| g.clone());
        let last_project_path = self.app_state.lock().ok().and_then(|g| g.last_project_path.clone());
        let gg = self.gg_state.lock().map(|g| g.clone()).unwrap_or_default();

        let mut repos = serde_json::Map::new();
        if let Some(ref root) = project_root {
            if !root.is_empty() && Path::new(root).exists() {
                let mut repo_state = default_repo_state();
                if let Some(saved) = gg.repo_states.get(root) {
                    if let (Some(base_obj), Some(saved_obj)) = (repo_state.as_object_mut(), saved.as_object()) {
                        for (k, v) in saved_obj {
                            base_obj.insert(k.clone(), v.clone());
                        }
                    }
                }
                repos.insert(root.clone(), repo_state);
            }
        }

        let initial_state = json!({
            "config": build_view_config(),
            "isHeadless": false,
            "lastActiveRepo": project_root,
            "loadViewTo": Value::Null,
            "loadCommitsRefreshId": 0,
            "loadRepoInfoRefreshId": 0,
            "repos": repos
        });

        json!({
            "initialState": initial_state,
            "globalState": gg.global_state,
            "workspaceState": gg.workspace_state,
            "webviewState": gg.webview_state,
            "lastProjectPath": last_project_path,
            "gitAvailable": git_available
        })
    }
}

fn read_json_or_default<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> T {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<T>(&s).ok())
        .unwrap_or_default()
}

fn atomic_write_json<T: Serialize>(dir: &Path, filename: &str, value: &T) {
    if let Ok(json_str) = serde_json::to_string_pretty(value) {
        let _ = std::fs::create_dir_all(dir);
        let tmp = dir.join(format!("{filename}.tmp"));
        if std::fs::write(&tmp, json_str).is_ok() {
            let _ = std::fs::rename(&tmp, dir.join(filename));
        }
    }
}
