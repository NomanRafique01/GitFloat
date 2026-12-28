use super::types::*;
use super::{
    normalize_path, spawn_git, spawn_git_allow_err, spawn_git_lossy, GIT_LOG_SEPARATOR, UNCOMMITTED,
};
use std::collections::{HashMap, HashSet};

fn split_lines(text: &str) -> Vec<&str> {
    let mut lines: Vec<&str> = text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
    if lines.last() == Some(&"") {
        lines.pop();
    }
    lines
}

fn remove_trailing_blank_lines(lines: Vec<&str>) -> Vec<&str> {
    let mut end = lines.len();
    while end > 0 && lines[end - 1].is_empty() {
        end -= 1;
    }
    lines[..end].to_vec()
}

fn is_invalid_branch(name: &str) -> bool {
    name.starts_with('(') && name.ends_with(')')
}

fn is_remote_head_branch(name: &str) -> bool {
    name.starts_with("remotes/") && name.ends_with("/HEAD")
}

pub async fn get_repo_info(
    repo: &str,
    show_remote_branches: bool,
    show_stashes: bool,
    hide_remotes: &[String],
) -> GitRepoInfo {
    let branches_fut = get_branches(repo, show_remote_branches, hide_remotes);
    let remotes_fut = get_remotes(repo);
    let stashes_fut = async {
        if show_stashes {
            get_stashes(repo).await
        } else {
            Vec::new()
        }
    };

    let (branches_res, remotes_res, stashes) = tokio::join!(branches_fut, remotes_fut, stashes_fut);
    match (branches_res, remotes_res) {
        (Ok((branches, head)), Ok(remotes)) => GitRepoInfo {
            branches,
            head,
            remotes,
            stashes,
            error: None,
        },
        (Err(e), _) | (_, Err(e)) => GitRepoInfo {
            branches: Vec::new(),
            head: None,
            remotes: Vec::new(),
            stashes: Vec::new(),
            error: Some(e),
        },
    }
}

async fn get_branches(
    repo: &str,
    show_remote_branches: bool,
    hide_remotes: &[String],
) -> Result<(Vec<String>, Option<String>), String> {
    let mut args = vec!["branch"];
    if show_remote_branches {
        args.push("-a");
    }
    args.push("--no-color");

    let stdout = spawn_git_lossy(&args, Some(repo)).await?;
    let hide_patterns: Vec<String> = hide_remotes.iter().map(|r| format!("remotes/{r}/")).collect();

    let mut branches = Vec::new();
    let mut head = None;

    for line in split_lines(&stdout) {
        if line.len() < 2 {
            continue;
        }
        let name = line[2..].split(" -> ").next().unwrap_or("");
        if is_invalid_branch(name)
            || hide_patterns.iter().any(|p| name.starts_with(p))
            || is_remote_head_branch(name)
        {
            continue;
        }
        if line.starts_with('*') {
            head = Some(name.to_string());
            branches.insert(0, name.to_string());
        } else {
            branches.push(name.to_string());
        }
    }

    Ok((branches, head))
}

async fn get_remotes(repo: &str) -> Result<Vec<String>, String> {
    let stdout = spawn_git_lossy(&["remote"], Some(repo)).await?;
    Ok(split_lines(&stdout).into_iter().map(String::from).collect())
}

async fn get_stashes(repo: &str) -> Vec<GitStash> {
    let fmt = [
        "%H", "%P", "%gD", "%aN", "%aE", "%ct", "%s",
    ]
    .join(GIT_LOG_SEPARATOR);
    let fmt_arg = format!("--format={fmt}");

    let Ok(stdout) = spawn_git_lossy(&["reflog", &fmt_arg, "refs/stash", "--"], Some(repo)).await else {
        return Vec::new();
    };

    let mut stashes = Vec::new();
    for line in split_lines(&stdout) {
        let parts: Vec<&str> = line.split(GIT_LOG_SEPARATOR).collect();
        if parts.len() != 7 || parts[1].is_empty() {
            continue;
        }
        let parent_hashes: Vec<&str> = parts[1].split(' ').collect();
        let untracked_files_hash = if parent_hashes.len() == 3 {
            Some(parent_hashes[2].to_string())
        } else {
            None
        };
        stashes.push(GitStash {
            hash: parts[0].to_string(),
            base_hash: parent_hashes[0].to_string(),
            untracked_files_hash,
            selector: parts[2].to_string(),
            author: parts[3].to_string(),
            email: parts[4].to_string(),
            date: parts[5].parse::<i64>().unwrap_or(0),
            message: parts[6].to_string(),
        });
    }
    stashes
}

fn build_log_scope_args(
    branches: Option<&[String]>,
    include_tags: bool,
    include_remotes: bool,
    include_reflogs: bool,
    only_first_parent: bool,
    remotes: &[String],
    hide_remotes: &[String],
    stashes: &[GitStash],
) -> Vec<String> {
    let mut args = Vec::new();
    if only_first_parent {
        args.push("--first-parent".to_string());
    }
    if let Some(branch_list) = branches {
        for b in branch_list {
            args.push(b.clone());
        }
    } else {
        args.push("--branches".to_string());
        if include_tags {
            args.push("--tags".to_string());
        }
        if include_remotes {
            if hide_remotes.is_empty() {
                args.push("--remotes".to_string());
            } else {
                for r in remotes {
                    if !hide_remotes.iter().any(|h| h == r) {
                        args.push(format!("--remotes={r}"));
                    }
                }
            }
        }
        if include_reflogs {
            args.push("--reflog".to_string());
        }
        args.push("HEAD".to_string());
        for s in stashes {
            args.push(s.hash.clone());
        }
    }
    args
}

struct RawCommit {
    hash: String,
    parents: Vec<String>,
    author: String,
    email: String,
    date: i64,
    message: String,
}

async fn get_log(
    repo: &str,
    branches: Option<&[String]>,
    num: usize,
    include_tags: bool,
    include_remotes: bool,
    include_reflogs: bool,
    only_first_parent: bool,
    order: &str,
    remotes: &[String],
    hide_remotes: &[String],
    stashes: &[GitStash],
) -> Result<Vec<RawCommit>, String> {
    let fmt = ["%H", "%P", "%aN", "%aE", "%ct", "%s"].join(GIT_LOG_SEPARATOR);
    let max_count = format!("--max-count={num}");
    let format_arg = format!("--format={fmt}");
    let order_arg = format!("--{order}-order");

    let mut args: Vec<String> = vec![
        "-c".to_string(),
        "log.showSignature=false".to_string(),
        "log".to_string(),
        max_count,
        format_arg,
        order_arg,
    ];
    args.extend(build_log_scope_args(
        branches,
        include_tags,
        include_remotes,
        include_reflogs,
        only_first_parent,
        remotes,
        hide_remotes,
        stashes,
    ));

    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let stdout = match spawn_git_lossy(&arg_refs, Some(repo)).await {
        Ok(out) => out,
        Err(err) => {
            if err.contains("does not have any commits yet") || err.contains("bad default revision 'HEAD'") {
                return Ok(Vec::new());
            }
            return Err(err);
        }
    };

    let mut commits = Vec::new();
    for line in split_lines(&stdout) {
        let parts: Vec<&str> = line.split(GIT_LOG_SEPARATOR).collect();
        if parts.len() != 6 {
            break;
        }
        let parents = if parts[1].is_empty() {
            Vec::new()
        } else {
            parts[1].split(' ').map(String::from).collect()
        };
        commits.push(RawCommit {
            hash: parts[0].to_string(),
            parents,
            author: parts[2].to_string(),
            email: parts[3].to_string(),
            date: parts[4].parse::<i64>().unwrap_or(0),
            message: parts[5].to_string(),
        });
    }
    Ok(commits)
}

async fn get_commit_count(
    repo: &str,
    branches: Option<&[String]>,
    include_tags: bool,
    include_remotes: bool,
    include_reflogs: bool,
    only_first_parent: bool,
    remotes: &[String],
    hide_remotes: &[String],
    stashes: &[GitStash],
) -> usize {
    let mut args = vec!["rev-list".to_string(), "--count".to_string()];
    args.extend(build_log_scope_args(
        branches,
        include_tags,
        include_remotes,
        include_reflogs,
        only_first_parent,
        remotes,
        hide_remotes,
        stashes,
    ));
    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    spawn_git_lossy(&arg_refs, Some(repo))
        .await
        .ok()
        .and_then(|s| s.trim().parse::<usize>().ok())
        .unwrap_or(0)
}

struct RefHead {
    hash: String,
    name: String,
}
struct RefTag {
    hash: String,
    name: String,
    annotated: bool,
}
struct RefRemote {
    hash: String,
    name: String,
}
struct RefData {
    head: Option<String>,
    heads: Vec<RefHead>,
    tags: Vec<RefTag>,
    remotes: Vec<RefRemote>,
}

async fn get_refs(
    repo: &str,
    show_remote_branches: bool,
    hide_remotes: &[String],
) -> Result<RefData, String> {
    let mut args = vec!["show-ref"];
    if !show_remote_branches {
        args.push("--heads");
        args.push("--tags");
    }
    args.push("-d");
    args.push("--head");

    let stdout = spawn_git_lossy(&args, Some(repo)).await?;
    let hide_patterns: Vec<String> = hide_remotes.iter().map(|r| format!("refs/remotes/{r}/")).collect();

    let mut data = RefData {
        head: None,
        heads: Vec::new(),
        tags: Vec::new(),
        remotes: Vec::new(),
    };

    for line in split_lines(&stdout) {
        let mut iter = line.splitn(2, ' ');
        let Some(hash) = iter.next() else { continue };
        let Some(r) = iter.next() else { continue };

        if let Some(name) = r.strip_prefix("refs/heads/") {
            data.heads.push(RefHead {
                hash: hash.to_string(),
                name: name.to_string(),
            });
        } else if let Some(rest) = r.strip_prefix("refs/tags/") {
            let annotated = rest.ends_with("^{}");
            let name = rest.strip_suffix("^{}").unwrap_or(rest).to_string();
            data.tags.push(RefTag {
                hash: hash.to_string(),
                name,
                annotated,
            });
        } else if let Some(name) = r.strip_prefix("refs/remotes/") {
            if !hide_patterns.iter().any(|p| r.starts_with(p)) && !r.ends_with("/HEAD") {
                data.remotes.push(RefRemote {
                    hash: hash.to_string(),
                    name: name.to_string(),
                });
            }
        } else if r == "HEAD" {
            data.head = Some(hash.to_string());
        }
    }

    Ok(data)
}

async fn get_uncommitted_changes_count(repo: &str) -> usize {
    let Ok(stdout) = spawn_git_lossy(&["status", "-s", "--untracked-files=all", "--porcelain", "-z"], Some(repo)).await else {
        return 0;
    };
    let parts: Vec<&str> = stdout.split('\0').collect();
    let mut i = 0;
    let mut count = 0;
    while i < parts.len() && !parts[i].is_empty() {
        let entry = parts[i];
        if entry.len() < 4 {
            break;
        }
        count += 1;
        let c1 = &entry[0..1];
        let c2 = &entry[1..2];
        if c1 == "R" || c2 == "R" || c1 == "C" || c2 == "C" {
            i += 2;
        } else {
            i += 1;
        }
    }
    count
}

#[allow(clippy::too_many_arguments)]
pub async fn get_commits(
    repo: &str,
    branches: Option<&[String]>,
    max_commits: usize,
    show_tags: bool,
    show_remote_branches: bool,
    include_reflogs: bool,
    only_first_parent: bool,
    commit_ordering: &str,
    remotes: &[String],
    hide_remotes: &[String],
    stashes: &[GitStash],
) -> GitCommitData {
    let log_fut = get_log(
        repo,
        branches,
        max_commits + 1,
        false,
        show_remote_branches,
        include_reflogs,
        only_first_parent,
        commit_ordering,
        remotes,
        hide_remotes,
        stashes,
    );
    let refs_fut = get_refs(repo, show_remote_branches, hide_remotes);
    let count_fut = get_commit_count(
        repo,
        branches,
        false,
        show_remote_branches,
        include_reflogs,
        only_first_parent,
        remotes,
        hide_remotes,
        stashes,
    );

    let (log_res, refs_res, total_commits) = tokio::join!(log_fut, refs_fut, count_fut);

    let mut raw_commits = match log_res {
        Ok(c) => c,
        Err(e) => {
            return GitCommitData {
                commits: Vec::new(),
                head: None,
                tags: Vec::new(),
                more_commits_available: false,
                total_commits: 0,
                error: Some(e),
            };
        }
    };

    let more_commits_available = raw_commits.len() == max_commits + 1;
    if more_commits_available {
        raw_commits.pop();
    }

    let ref_data = match refs_res {
        Ok(r) => r,
        Err(e) => {
            if !raw_commits.is_empty() {
                return GitCommitData {
                    commits: Vec::new(),
                    head: None,
                    tags: Vec::new(),
                    more_commits_available: false,
                    total_commits: 0,
                    error: Some(e),
                };
            }
            RefData {
                head: None,
                heads: Vec::new(),
                tags: Vec::new(),
                remotes: Vec::new(),
            }
        }
    };

    if let Some(ref head_hash) = ref_data.head {
        if raw_commits.iter().any(|c| &c.hash == head_hash) {
            let num_uncommitted = get_uncommitted_changes_count(repo).await;
            if num_uncommitted > 0 {
                let now_secs = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(0);
                raw_commits.insert(
                    0,
                    RawCommit {
                        hash: UNCOMMITTED.to_string(),
                        parents: vec![head_hash.clone()],
                        author: "*".to_string(),
                        email: String::new(),
                        date: now_secs,
                        message: format!("Uncommitted Changes ({num_uncommitted})"),
                    },
                );
            }
        }
    }

    let mut commit_nodes: Vec<GitCommit> = Vec::with_capacity(raw_commits.len() + stashes.len());
    let mut commit_lookup: HashMap<String, usize> = HashMap::with_capacity(raw_commits.len());

    for (idx, c) in raw_commits.into_iter().enumerate() {
        commit_lookup.insert(c.hash.clone(), idx);
        commit_nodes.push(GitCommit {
            hash: c.hash,
            parents: c.parents,
            author: c.author,
            email: c.email,
            date: c.date,
            message: c.message,
            heads: Vec::new(),
            tags: Vec::new(),
            remotes: Vec::new(),
            stash: None,
        });
    }

    let mut to_add: Vec<(usize, &GitStash)> = Vec::new();
    for s in stashes {
        if let Some(&idx) = commit_lookup.get(&s.hash) {
            commit_nodes[idx].stash = Some(GitCommitStash {
                selector: s.selector.clone(),
                base_hash: s.base_hash.clone(),
                untracked_files_hash: s.untracked_files_hash.clone(),
            });
        } else if let Some(&base_idx) = commit_lookup.get(&s.base_hash) {
            to_add.push((base_idx, s));
        }
    }
    to_add.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| b.1.date.cmp(&a.1.date)));
    for (idx, s) in to_add.into_iter().rev() {
        commit_nodes.insert(
            idx,
            GitCommit {
                hash: s.hash.clone(),
                parents: vec![s.base_hash.clone()],
                author: s.author.clone(),
                email: s.email.clone(),
                date: s.date,
                message: s.message.clone(),
                heads: Vec::new(),
                tags: Vec::new(),
                remotes: Vec::new(),
                stash: Some(GitCommitStash {
                    selector: s.selector.clone(),
                    base_hash: s.base_hash.clone(),
                    untracked_files_hash: s.untracked_files_hash.clone(),
                }),
            },
        );
    }

    commit_lookup.clear();
    for (idx, c) in commit_nodes.iter().enumerate() {
        commit_lookup.insert(c.hash.clone(), idx);
    }

    for h in ref_data.heads {
        if let Some(&idx) = commit_lookup.get(&h.hash) {
            commit_nodes[idx].heads.push(h.name);
        }
    }

    let mut unique_tags = Vec::new();
    let mut seen_tags = HashSet::new();
    for t in ref_data.tags {
        if seen_tags.insert(t.name.clone()) {
            unique_tags.push(t.name.clone());
        }
        if show_tags {
            if let Some(&idx) = commit_lookup.get(&t.hash) {
                commit_nodes[idx].tags.push(GitRefTag {
                    name: t.name,
                    annotated: t.annotated,
                });
            }
        }
    }

    for r in ref_data.remotes {
        if let Some(&idx) = commit_lookup.get(&r.hash) {
            let remote = remotes
                .iter()
                .find(|rem| r.name.starts_with(&format!("{rem}/")))
                .cloned();
            commit_nodes[idx].remotes.push(GitRefRemote {
                name: r.name,
                remote,
            });
        }
    }

    let len_commits = commit_nodes.len();
    GitCommitData {
        commits: commit_nodes,
        head: ref_data.head,
        tags: unique_tags,
        more_commits_available,
        total_commits: total_commits.max(len_commits),
        error: None,
    }
}

async fn get_config_list(repo: &str, location: Option<&str>) -> HashMap<String, String> {
    let mut args = vec!["--no-pager", "config", "--list", "-z", "--includes"];
    let loc_flag;
    if let Some(loc) = location {
        loc_flag = format!("--{loc}");
        args.push(&loc_flag);
    }

    let Ok(bytes) = spawn_git(&args, Some(repo)).await else {
        return HashMap::new();
    };
    let text = String::from_utf8_lossy(&bytes);
    let mut map = HashMap::new();
    for entry in text.split('\0') {
        if entry.is_empty() {
            continue;
        }
        if let Some((k, v)) = entry.split_once('\n') {
            map.insert(k.to_string(), v.to_string());
        }
    }
    map
}

pub async fn get_config(repo: &str, remotes: &[String]) -> GitRepoConfigData {
    let (consolidated, local, global) = tokio::join!(
        get_config_list(repo, None),
        get_config_list(repo, Some("local")),
        get_config_list(repo, Some("global"))
    );

    let mut branches: HashMap<String, GitRepoConfigBranch> = HashMap::new();
    for (k, v) in &local {
        if let Some(rest) = k.strip_prefix("branch.") {
            if let Some(branch_name) = rest.strip_suffix(".remote") {
                let entry = branches.entry(branch_name.to_string()).or_insert(GitRepoConfigBranch {
                    push_remote: None,
                    remote: None,
                });
                entry.remote = Some(v.clone());
            } else if let Some(branch_name) = rest.strip_suffix(".pushremote") {
                let entry = branches.entry(branch_name.to_string()).or_insert(GitRepoConfigBranch {
                    push_remote: None,
                    remote: None,
                });
                entry.push_remote = Some(v.clone());
            }
        }
    }

    let remote_configs = remotes
        .iter()
        .map(|r| GitRepoConfigRemote {
            name: r.clone(),
            url: local.get(&format!("remote.{r}.url")).cloned(),
            push_url: local.get(&format!("remote.{r}.pushurl")).cloned(),
        })
        .collect();

    GitRepoConfigData {
        config: Some(GitRepoConfig {
            branches,
            diff_tool: consolidated.get("diff.tool").cloned(),
            gui_diff_tool: consolidated.get("diff.guitool").cloned(),
            push_default: consolidated.get("remote.pushdefault").cloned(),
            remotes: remote_configs,
            user: GitRepoConfigUser {
                name: GitRepoConfigUserScope {
                    local: local.get("user.name").cloned(),
                    global: global.get("user.name").cloned(),
                },
                email: GitRepoConfigUserScope {
                    local: local.get("user.email").cloned(),
                    global: global.get("user.email").cloned(),
                },
            },
        }),
        error: None,
    }
}

struct NameStatusRecord {
    change_type: String,
    old_file_path: String,
    new_file_path: String,
}

struct NumStatRecord {
    file_path: String,
    additions: Option<i64>,
    deletions: Option<i64>,
}

async fn exec_diff(
    repo: &str,
    from_hash: &str,
    to_hash: &str,
    diff_arg: &str,
    filter: &str,
) -> Result<Vec<String>, String> {
    let diff_filter = format!("--diff-filter={filter}");
    let mut args = vec!["diff", diff_arg, "-z", "--find-renames", &diff_filter];
    let has_parent_suffix = from_hash.ends_with('^');

    if from_hash == to_hash || (to_hash.is_empty() && !from_hash.is_empty() && !has_parent_suffix && from_hash != "HEAD") {
        // Root commit or single commit without parent
        let mut show_args = vec!["show", "--quiet", diff_arg, "-z", "--find-renames", &diff_filter, from_hash, "--"];
        if from_hash != to_hash {
            show_args = vec!["diff", diff_arg, "-z", "--find-renames", &diff_filter, from_hash, "--"];
        }
        let bytes = spawn_git(&show_args, Some(repo)).await?;
        return Ok(String::from_utf8_lossy(&bytes).split('\0').map(String::from).collect());
    }

    if from_hash == "HEAD" && to_hash.is_empty() {
        args.push("HEAD");
        args.push("--");
    } else if to_hash.is_empty() {
        args.push(from_hash);
        args.push("--");
    } else {
        args.push(from_hash);
        args.push(to_hash);
        args.push("--");
    }

    let bytes = spawn_git(&args, Some(repo)).await?;
    Ok(String::from_utf8_lossy(&bytes).split('\0').map(String::from).collect())
}

async fn get_diff_name_status(repo: &str, from_hash: &str, to_hash: &str) -> Result<Vec<NameStatusRecord>, String> {
    let output = exec_diff(repo, from_hash, to_hash, "--name-status", "AMDR").await?;
    let mut records = Vec::new();
    let mut i = 0;
    while i < output.len() && !output[i].is_empty() {
        let ch = output[i].chars().next().unwrap_or(' ');
        if ch == 'A' || ch == 'D' || ch == 'M' {
            if i + 1 >= output.len() {
                break;
            }
            let p = normalize_path(&output[i + 1]);
            records.push(NameStatusRecord {
                change_type: ch.to_string(),
                old_file_path: p.clone(),
                new_file_path: p,
            });
            i += 2;
        } else if ch == 'R' {
            if i + 2 >= output.len() {
                break;
            }
            records.push(NameStatusRecord {
                change_type: "R".to_string(),
                old_file_path: normalize_path(&output[i + 1]),
                new_file_path: normalize_path(&output[i + 2]),
            });
            i += 3;
        } else {
            break;
        }
    }
    Ok(records)
}

async fn get_diff_numstat(repo: &str, from_hash: &str, to_hash: &str) -> Result<Vec<NumStatRecord>, String> {
    let output = exec_diff(repo, from_hash, to_hash, "--numstat", "AMDR").await?;
    let mut records = Vec::new();
    let mut i = 0;
    while i < output.len() && !output[i].is_empty() {
        let fields: Vec<&str> = output[i].split('\t').collect();
        if fields.len() != 3 {
            break;
        }
        let additions = fields[0].parse::<i64>().ok();
        let deletions = fields[1].parse::<i64>().ok();
        if !fields[2].is_empty() {
            records.push(NumStatRecord {
                file_path: normalize_path(fields[2]),
                additions,
                deletions,
            });
            i += 1;
        } else if i + 2 < output.len() {
            records.push(NumStatRecord {
                file_path: normalize_path(&output[i + 2]),
                additions,
                deletions,
            });
            i += 3;
        } else {
            break;
        }
    }
    Ok(records)
}

struct StatusFiles {
    deleted: Vec<String>,
    untracked: Vec<String>,
}

async fn get_status(repo: &str) -> Result<StatusFiles, String> {
    let bytes = spawn_git(&["status", "-s", "--untracked-files=all", "--porcelain", "-z"], Some(repo)).await?;
    let text = String::from_utf8_lossy(&bytes);
    let output: Vec<&str> = text.split('\0').collect();
    let mut status = StatusFiles {
        deleted: Vec::new(),
        untracked: Vec::new(),
    };
    let mut i = 0;
    while i < output.len() && !output[i].is_empty() {
        let entry = output[i];
        if entry.len() < 4 {
            break;
        }
        let path = entry[3..].to_string();
        let c1 = &entry[0..1];
        let c2 = &entry[1..2];
        if c1 == "D" || c2 == "D" {
            status.deleted.push(path);
        } else if c1 == "?" || c2 == "?" {
            status.untracked.push(path);
        }
        if c1 == "R" || c2 == "R" || c1 == "C" || c2 == "C" {
            i += 2;
        } else {
            i += 1;
        }
    }
    Ok(status)
}

fn generate_file_changes(
    name_status: Vec<NameStatusRecord>,
    numstat: Vec<NumStatRecord>,
    status: Option<StatusFiles>,
) -> Vec<GitFileChange> {
    let mut file_changes = Vec::with_capacity(name_status.len());
    let mut lookup: HashMap<String, usize> = HashMap::with_capacity(name_status.len());

    for r in name_status {
        lookup.insert(r.new_file_path.clone(), file_changes.len());
        file_changes.push(GitFileChange {
            old_file_path: r.old_file_path,
            new_file_path: r.new_file_path,
            change_type: r.change_type,
            additions: None,
            deletions: None,
        });
    }

    if let Some(st) = status {
        for p_raw in st.deleted {
            let p = normalize_path(&p_raw);
            if let Some(&idx) = lookup.get(&p) {
                file_changes[idx].change_type = "D".to_string();
            } else {
                file_changes.push(GitFileChange {
                    old_file_path: p.clone(),
                    new_file_path: p,
                    change_type: "D".to_string(),
                    additions: None,
                    deletions: None,
                });
            }
        }
        for p_raw in st.untracked {
            let p = normalize_path(&p_raw);
            file_changes.push(GitFileChange {
                old_file_path: p.clone(),
                new_file_path: p,
                change_type: "U".to_string(),
                additions: None,
                deletions: None,
            });
        }
    }

    for n in numstat {
        if let Some(&idx) = lookup.get(&n.file_path) {
            file_changes[idx].additions = n.additions;
            file_changes[idx].deletions = n.deletions;
        }
    }

    file_changes
}

async fn get_commit_details_base(repo: &str, commit_hash: &str) -> Result<GitCommitDetails, String> {
    let fmt = [
        "%H", "%P", "%aN", "%aE", "%at", "%cN", "%cE", "%ct", "%G?", "%GS", "%GK", "%B",
    ]
    .join(GIT_LOG_SEPARATOR);
    let fmt_arg = format!("--format={fmt}");

    let stdout = spawn_git_lossy(
        &["-c", "log.showSignature=false", "show", "--quiet", commit_hash, &fmt_arg],
        Some(repo),
    )
    .await?;

    let parts: Vec<&str> = stdout.split(GIT_LOG_SEPARATOR).collect();
    if parts.len() < 12 {
        return Err("Unexpected git show output".to_string());
    }

    let parents = if parts[1].is_empty() {
        Vec::new()
    } else {
        parts[1].split(' ').map(String::from).collect()
    };

    let sig_status = parts[8];
    let signature = if matches!(sig_status, "G" | "U" | "X" | "Y" | "R" | "E" | "B") {
        Some(GitSignature {
            key: parts[10].trim().to_string(),
            signer: parts[9].trim().to_string(),
            status: sig_status.to_string(),
        })
    } else {
        None
    };

    let body_joined = parts[11..].join(GIT_LOG_SEPARATOR);
    let body_lines = remove_trailing_blank_lines(
        body_joined
            .split('\n')
            .map(|l| l.strip_suffix('\r').unwrap_or(l))
            .collect(),
    );

    Ok(GitCommitDetails {
        hash: parts[0].to_string(),
        parents,
        author: parts[2].to_string(),
        author_email: parts[3].to_string(),
        author_date: parts[4].parse::<i64>().unwrap_or(0),
        committer: parts[5].to_string(),
        committer_email: parts[6].to_string(),
        committer_date: parts[7].parse::<i64>().unwrap_or(0),
        signature,
        body: body_lines.join("\n"),
        file_changes: Vec::new(),
    })
}

pub async fn get_commit_details(repo: &str, commit_hash: &str, has_parents: bool) -> GitCommitDetailsData {
    let from_commit = if has_parents {
        format!("{commit_hash}^")
    } else {
        commit_hash.to_string()
    };

    let (base_res, ns_res, num_res) = tokio::join!(
        get_commit_details_base(repo, commit_hash),
        get_diff_name_status(repo, &from_commit, commit_hash),
        get_diff_numstat(repo, &from_commit, commit_hash)
    );

    match (base_res, ns_res, num_res) {
        (Ok(mut base), Ok(ns), Ok(num)) => {
            base.file_changes = generate_file_changes(ns, num, None);
            GitCommitDetailsData {
                commit_details: Some(base),
                error: None,
            }
        }
        (Err(e), _, _) | (_, Err(e), _) | (_, _, Err(e)) => GitCommitDetailsData {
            commit_details: None,
            error: Some(e),
        },
    }
}

pub async fn get_stash_details(
    repo: &str,
    commit_hash: &str,
    base_hash: &str,
    untracked_files_hash: Option<&str>,
) -> GitCommitDetailsData {
    let base_fut = get_commit_details_base(repo, commit_hash);
    let ns_fut = get_diff_name_status(repo, base_hash, commit_hash);
    let num_fut = get_diff_numstat(repo, base_hash, commit_hash);

    let (base_res, ns_res, num_res) = tokio::join!(base_fut, ns_fut, num_fut);
    let (mut base, ns, num) = match (base_res, ns_res, num_res) {
        (Ok(b), Ok(n), Ok(m)) => (b, n, m),
        (Err(e), _, _) | (_, Err(e), _) | (_, _, Err(e)) => {
            return GitCommitDetailsData {
                commit_details: None,
                error: Some(e),
            };
        }
    };

    base.file_changes = generate_file_changes(ns, num, None);

    if let Some(u_hash) = untracked_files_hash {
        let (u_ns, u_num) = tokio::join!(
            get_diff_name_status(repo, u_hash, u_hash),
            get_diff_numstat(repo, u_hash, u_hash)
        );
        if let (Ok(u_ns), Ok(u_num)) = (u_ns, u_num) {
            for mut fc in generate_file_changes(u_ns, u_num, None) {
                if fc.change_type == "A" {
                    fc.change_type = "U".to_string();
                    base.file_changes.push(fc);
                }
            }
        }
    }

    GitCommitDetailsData {
        commit_details: Some(base),
        error: None,
    }
}

pub async fn get_uncommitted_details(repo: &str) -> GitCommitDetailsData {
    let (ns_res, num_res, st_res) = tokio::join!(
        get_diff_name_status(repo, "HEAD", ""),
        get_diff_numstat(repo, "HEAD", ""),
        get_status(repo)
    );

    match (ns_res, num_res, st_res) {
        (Ok(ns), Ok(num), Ok(st)) => GitCommitDetailsData {
            commit_details: Some(GitCommitDetails {
                hash: UNCOMMITTED.to_string(),
                parents: Vec::new(),
                author: String::new(),
                author_email: String::new(),
                author_date: 0,
                committer: String::new(),
                committer_email: String::new(),
                committer_date: 0,
                signature: None,
                body: String::new(),
                file_changes: generate_file_changes(ns, num, Some(st)),
            }),
            error: None,
        },
        (Err(e), _, _) | (_, Err(e), _) | (_, _, Err(e)) => GitCommitDetailsData {
            commit_details: None,
            error: Some(e),
        },
    }
}

pub async fn get_commit_comparison(repo: &str, from_hash: &str, to_hash: &str) -> GitCommitComparisonData {
    let target = if to_hash == UNCOMMITTED { "" } else { to_hash };
    let ns_fut = get_diff_name_status(repo, from_hash, target);
    let num_fut = get_diff_numstat(repo, from_hash, target);
    let st_fut = async {
        if to_hash == UNCOMMITTED {
            Some(get_status(repo).await)
        } else {
            None
        }
    };

    let (ns_res, num_res, st_opt) = tokio::join!(ns_fut, num_fut, st_fut);
    let status = match st_opt {
        Some(Ok(s)) => Some(s),
        Some(Err(e)) => {
            return GitCommitComparisonData {
                file_changes: Vec::new(),
                error: Some(e),
            };
        }
        None => None,
    };

    match (ns_res, num_res) {
        (Ok(ns), Ok(num)) => GitCommitComparisonData {
            file_changes: generate_file_changes(ns, num, status),
            error: None,
        },
        (Err(e), _) | (_, Err(e)) => GitCommitComparisonData {
            file_changes: Vec::new(),
            error: Some(e),
        },
    }
}

pub async fn get_tag_details(repo: &str, tag_name: &str) -> GitTagDetailsData {
    let ref_name = format!("refs/tags/{tag_name}");
    let fmt = [
        "%(objectname)",
        "%(taggername)",
        "%(taggeremail)",
        "%(taggerdate:unix)",
        "%(contents:signature)",
        "%(contents)",
    ]
    .join(GIT_LOG_SEPARATOR);
    let fmt_arg = format!("--format={fmt}");

    let stdout = match spawn_git_lossy(&["for-each-ref", &ref_name, &fmt_arg], Some(repo)).await {
        Ok(s) => s,
        Err(e) => {
            return GitTagDetailsData {
                details: None,
                error: Some(e),
            };
        }
    };

    let data: Vec<&str> = stdout.split(GIT_LOG_SEPARATOR).collect();
    if data.len() < 6 {
        return GitTagDetailsData {
            details: None,
            error: Some("Tag not found".to_string()),
        };
    }

    let email = data[2].trim_start_matches('<').trim_end_matches('>').to_string();
    let tagger_date = data[3].parse::<i64>().unwrap_or(0);
    let sig_raw = data[4];
    let body_raw = data[5..].join(GIT_LOG_SEPARATOR).replace(sig_raw, "");
    let body_lines = remove_trailing_blank_lines(
        body_raw
            .split('\n')
            .map(|l| l.strip_suffix('\r').unwrap_or(l))
            .collect(),
    );

    let signature = if !sig_raw.is_empty() {
        let (_out, err) = spawn_git_allow_err(&["verify-tag", "--raw", &ref_name], Some(repo))
            .await
            .unwrap_or_default();
        let mut signer = String::new();
        let mut key = String::new();
        let mut status = "U".to_string();
        for line in split_lines(&err) {
            if let Some(rest) = line.strip_prefix("[GNUPG:] ") {
                if let Some(s) = rest.strip_prefix("GOODSIG ") {
                    status = "G".to_string();
                    let parts: Vec<&str> = s.splitn(2, ' ').collect();
                    if parts.len() == 2 {
                        key = parts[0].to_string();
                        signer = parts[1].to_string();
                    }
                } else if rest.starts_with("BADSIG ") {
                    status = "B".to_string();
                } else if rest.starts_with("ERRSIG ") {
                    status = "E".to_string();
                }
            }
        }
        Some(GitSignature { key, signer, status })
    } else {
        None
    };

    GitTagDetailsData {
        details: Some(GitTagDetails {
            hash: data[0].to_string(),
            tagger_name: data[1].to_string(),
            tagger_email: email,
            tagger_date,
            message: body_lines.join("\n"),
            signature,
        }),
        error: None,
    }
}
