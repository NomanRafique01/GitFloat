use super::actions::ErrorInfo;
use super::spawn_git_with_askpass;
use tauri::AppHandle;

async fn run_remote(app: &AppHandle, args: &[&str], repo: &str) -> ErrorInfo {
    spawn_git_with_askpass(app, args, repo).await.err()
}

pub async fn fetch(
    app: &AppHandle,
    repo: &str,
    name: Option<&str>,
    prune: bool,
    prune_tags: bool,
) -> ErrorInfo {
    let mut args = vec!["fetch"];
    match name {
        Some(remote) if !remote.is_empty() => args.push(remote),
        _ => args.push("--all"),
    }
    if prune {
        args.push("--prune");
    }
    if prune_tags {
        args.push("--prune-tags");
    }
    run_remote(app, &args, repo).await
}

pub async fn pull_branch(
    app: &AppHandle,
    repo: &str,
    branch_name: &str,
    remote: &str,
    create_new_commit: bool,
    squash: bool,
) -> ErrorInfo {
    let mut args = vec!["pull", remote, branch_name];
    if squash {
        args.push("--squash");
    } else if create_new_commit {
        args.push("--no-ff");
    }
    run_remote(app, &args, repo).await
}

pub async fn push_branch_to_multiple_remotes(
    app: &AppHandle,
    repo: &str,
    branch_name: &str,
    remotes: &[String],
    set_upstream: bool,
    mode: &str,
) -> Vec<ErrorInfo> {
    let mut errors = Vec::with_capacity(remotes.len());
    for remote in remotes {
        let mut args = vec!["push"];
        if set_upstream {
            args.push("-u");
        }
        match mode {
            "force" => args.push("--force"),
            "force-with-lease" => args.push("--force-with-lease"),
            _ => {}
        }
        args.push(remote);
        args.push(branch_name);
        errors.push(run_remote(app, &args, repo).await);
    }
    errors
}

pub async fn push_tag(
    app: &AppHandle,
    repo: &str,
    tag_name: &str,
    remotes: &[String],
    _commit_hash: &str,
    _skip_remote_check: bool,
) -> Vec<ErrorInfo> {
    let ref_arg = format!("refs/tags/{tag_name}");
    let mut errors = Vec::with_capacity(remotes.len());
    for remote in remotes {
        errors.push(run_remote(app, &["push", remote, &ref_arg], repo).await);
    }
    errors
}

pub async fn fetch_into_local_branch(
    app: &AppHandle,
    repo: &str,
    remote: &str,
    remote_branch: &str,
    local_branch: &str,
    force: bool,
) -> ErrorInfo {
    let refspec = format!("{remote_branch}:{local_branch}");
    let mut args = vec!["fetch", remote, &refspec];
    if force {
        args.push("-f");
    }
    run_remote(app, &args, repo).await
}

pub async fn delete_remote_branch(
    app: &AppHandle,
    repo: &str,
    branch_name: &str,
    remote: &str,
) -> ErrorInfo {
    let refspec = format!(":{branch_name}");
    run_remote(app, &["push", remote, &refspec], repo).await
}

pub async fn add_remote(
    app: &AppHandle,
    repo: &str,
    name: &str,
    url: &str,
    push_url: Option<&str>,
    fetch_after: bool,
) -> ErrorInfo {
    if let Some(err) = run_remote(app, &["remote", "add", name, url], repo).await {
        return Some(err);
    }
    if let Some(pu) = push_url {
        if !pu.is_empty() {
            if let Some(err) = run_remote(app, &["remote", "set-url", "--push", name, pu], repo).await {
                return Some(err);
            }
        }
    }
    if fetch_after {
        return fetch(app, repo, Some(name), false, false).await;
    }
    None
}

#[allow(clippy::too_many_arguments)]
pub async fn edit_remote(
    app: &AppHandle,
    repo: &str,
    name_old: &str,
    name_new: &str,
    url_old: Option<&str>,
    url_new: Option<&str>,
    push_url_old: Option<&str>,
    push_url_new: Option<&str>,
) -> ErrorInfo {
    if name_old != name_new {
        if let Some(err) = run_remote(app, &["remote", "rename", name_old, name_new], repo).await {
            return Some(err);
        }
    }
    if url_old != url_new {
        if let Some(next_url) = url_new {
            if let Some(err) = run_remote(app, &["remote", "set-url", name_new, next_url], repo).await {
                return Some(err);
            }
        }
    }
    if push_url_old != push_url_new {
        if let Some(next_push) = push_url_new {
            if next_push.is_empty() {
                let _ = run_remote(app, &["remote", "set-url", "--delete", "--push", name_new, ".*"], repo).await;
            } else if let Some(err) = run_remote(app, &["remote", "set-url", "--push", name_new, next_push], repo).await {
                return Some(err);
            }
        }
    }
    None
}

pub async fn delete_remote(app: &AppHandle, repo: &str, name: &str) -> ErrorInfo {
    run_remote(app, &["remote", "remove", name], repo).await
}

pub async fn prune_remote(app: &AppHandle, repo: &str, name: &str) -> ErrorInfo {
    run_remote(app, &["remote", "prune", name], repo).await
}
