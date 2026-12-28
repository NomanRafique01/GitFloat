use super::spawn_git_lossy;

pub type ErrorInfo = Option<String>;

async fn run_action(args: &[&str], repo: &str) -> ErrorInfo {
    spawn_git_lossy(args, Some(repo)).await.err()
}

pub async fn add_tag(
    repo: &str,
    tag_name: &str,
    commit_hash: &str,
    tag_type: i64,
    message: &str,
    force: bool,
) -> ErrorInfo {
    let mut args = vec!["tag"];
    if force {
        args.push("-f");
    }
    if tag_type == 0 {
        // Annotated tag
        args.push("-a");
        args.push(tag_name);
        args.push("-m");
        args.push(message);
    } else {
        // Lightweight tag
        args.push(tag_name);
    }
    args.push(commit_hash);
    run_action(&args, repo).await
}

pub async fn delete_tag(repo: &str, tag_name: &str, delete_on_remote: Option<&str>) -> ErrorInfo {
    if let Err(err) = spawn_git_lossy(&["tag", "-d", tag_name], Some(repo)).await {
        return Some(err);
    }
    if let Some(remote) = delete_on_remote {
        if !remote.is_empty() {
            let ref_arg = format!(":refs/tags/{tag_name}");
            return run_action(&["push", remote, &ref_arg], repo).await;
        }
    }
    None
}

pub async fn apply_stash(repo: &str, selector: &str, reinstate_index: bool) -> ErrorInfo {
    let mut args = vec!["stash", "apply"];
    if reinstate_index {
        args.push("--index");
    }
    args.push(selector);
    run_action(&args, repo).await
}

pub async fn pop_stash(repo: &str, selector: &str, reinstate_index: bool) -> ErrorInfo {
    let mut args = vec!["stash", "pop"];
    if reinstate_index {
        args.push("--index");
    }
    args.push(selector);
    run_action(&args, repo).await
}

pub async fn drop_stash(repo: &str, selector: &str) -> ErrorInfo {
    run_action(&["stash", "drop", selector], repo).await
}

pub async fn push_stash(repo: &str, message: &str, include_untracked: bool) -> ErrorInfo {
    let mut args = vec!["stash", "push"];
    if include_untracked {
        args.push("-u");
    }
    if !message.is_empty() {
        args.push("-m");
        args.push(message);
    }
    run_action(&args, repo).await
}

pub async fn branch_from_stash(repo: &str, selector: &str, branch_name: &str) -> ErrorInfo {
    run_action(&["stash", "branch", branch_name, selector], repo).await
}

pub async fn checkout_branch(
    repo: &str,
    branch_name: &str,
    remote_branch: Option<&str>,
) -> ErrorInfo {
    let mut args = vec!["checkout"];
    if let Some(remote) = remote_branch {
        args.push("-b");
        args.push(branch_name);
        args.push(remote);
    } else {
        args.push(branch_name);
    }
    run_action(&args, repo).await
}

pub async fn checkout_commit(repo: &str, commit_hash: &str) -> ErrorInfo {
    run_action(&["checkout", commit_hash], repo).await
}

pub async fn create_branch(
    repo: &str,
    branch_name: &str,
    commit_hash: &str,
    checkout: bool,
    force: bool,
) -> Vec<ErrorInfo> {
    let args = if checkout {
        vec!["checkout", if force { "-B" } else { "-b" }, branch_name, commit_hash]
    } else if force {
        vec!["branch", "-f", branch_name, commit_hash]
    } else {
        vec!["branch", branch_name, commit_hash]
    };
    if args.is_empty() {
        return vec![None];
    }
    vec![run_action(&args, repo).await]
}

pub async fn delete_branch(repo: &str, branch_name: &str, force_delete: bool) -> ErrorInfo {
    let flag = if force_delete { "-D" } else { "-d" };
    run_action(&["branch", flag, branch_name], repo).await
}

pub async fn rename_branch(repo: &str, old_name: &str, new_name: &str) -> ErrorInfo {
    run_action(&["branch", "-m", old_name, new_name], repo).await
}

pub async fn cherrypick_commit(
    repo: &str,
    commit_hash: &str,
    parent_index: i64,
    record_origin: bool,
    no_commit: bool,
) -> ErrorInfo {
    let mut args = vec!["cherry-pick"];
    let parent_str;
    if parent_index > 0 {
        args.push("-m");
        parent_str = parent_index.to_string();
        args.push(&parent_str);
    }
    if no_commit {
        args.push("-n");
    } else if record_origin {
        args.push("-x");
    }
    args.push(commit_hash);
    run_action(&args, repo).await
}

pub async fn revert_commit(repo: &str, commit_hash: &str, parent_index: i64) -> ErrorInfo {
    let mut args = vec!["revert", "--no-edit"];
    let parent_str;
    if parent_index > 0 {
        args.push("-m");
        parent_str = parent_index.to_string();
        args.push(&parent_str);
    }
    args.push(commit_hash);
    run_action(&args, repo).await
}

pub async fn reset_to_commit(repo: &str, commit: &str, reset_mode: &str) -> ErrorInfo {
    let mode_flag = match reset_mode {
        "soft" => "--soft",
        "hard" => "--hard",
        _ => "--mixed",
    };
    run_action(&["reset", mode_flag, commit], repo).await
}

pub async fn drop_commit(repo: &str, commit_hash: &str) -> ErrorInfo {
    let onto = format!("{commit_hash}^");
    let mut args = vec!["rebase", "--onto", &onto, commit_hash];
    // Handle root commit gracefully if needed
    let res = run_action(&args, repo).await;
    if let Some(ref msg) = res {
        if msg.contains("unknown revision") || msg.contains("bad revision") {
            args = vec!["rebase", "--root", "--onto", commit_hash];
            return run_action(&args, repo).await;
        }
    }
    res
}

pub async fn merge(
    repo: &str,
    obj: &str,
    _action_on: i64,
    create_new_commit: bool,
    squash: bool,
    no_commit: bool,
) -> ErrorInfo {
    let mut args = vec!["merge"];
    if squash {
        args.push("--squash");
    } else if no_commit {
        args.push("--no-commit");
        args.push("--no-ff");
    } else if create_new_commit {
        args.push("--no-ff");
    }
    args.push(obj);
    run_action(&args, repo).await
}

pub async fn rebase(
    repo: &str,
    obj: &str,
    _action_on: i64,
    ignore_date: bool,
    _interactive: bool,
) -> ErrorInfo {
    let mut args = vec!["rebase"];
    if ignore_date {
        args.push("--committer-date-is-author-date");
    }
    args.push(obj);
    run_action(&args, repo).await
}

pub async fn clean_untracked_files(repo: &str, directories: bool) -> ErrorInfo {
    let mut args = vec!["clean", "-f"];
    if directories {
        args.push("-d");
    }
    run_action(&args, repo).await
}

pub async fn create_archive(repo: &str, git_ref: &str, output_path: &str) -> ErrorInfo {
    let out_arg = format!("--output={output_path}");
    run_action(&["archive", &out_arg, git_ref], repo).await
}

pub async fn reset_file_to_revision(repo: &str, commit_hash: &str, file_path: &str) -> ErrorInfo {
    run_action(&["checkout", commit_hash, "--", file_path], repo).await
}

pub async fn set_config_value(
    repo: &str,
    key: &str,
    value: &str,
    location: &str,
) -> ErrorInfo {
    let loc_flag = if location == "global" { "--global" } else { "--local" };
    run_action(&["config", loc_flag, key, value], repo).await
}

pub async fn unset_config_value(repo: &str, key: &str, location: &str) -> ErrorInfo {
    let loc_flag = if location == "global" { "--global" } else { "--local" };
    run_action(&["config", loc_flag, "--unset-all", key], repo).await
}
