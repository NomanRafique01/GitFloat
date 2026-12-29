use super::types::*;
use super::{spawn_git, spawn_git_lossy, GIT_LOG_SEPARATOR, UNCOMMITTED};
use std::collections::{HashMap, HashSet};

pub(crate) fn split_lines(text: &str) -> Vec<&str> {
    let mut lines: Vec<&str> = text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
    if lines.last() == Some(&"") {
        lines.pop();
    }
    lines
}

pub(crate) fn remove_trailing_blank_lines(lines: Vec<&str>) -> Vec<&str> {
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
        let name = line[2..].split(" -> ").next().unwrap_or("").trim();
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
                        args.push(format!("--glob=refs/remotes/{r}/*"));
                    }
                }
            }
        }
        if include_reflogs {
            args.push("--reflog".to_string());
        }
        let mut seen_base_hashes = HashSet::new();
        for s in stashes {
            if seen_base_hashes.insert(s.base_hash.as_str()) {
                args.push(s.base_hash.clone());
            }
        }
        args.push("HEAD".to_string());
    }
    args.push("--".to_string());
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
            if err.contains("does not have any commits yet")
                || err.contains("bad default revision 'HEAD'")
                || err.contains("bad revision 'HEAD'")
                || err.contains("ambiguous argument 'HEAD'")
            {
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

    let stdout = match spawn_git_lossy(&args, Some(repo)).await {
        Ok(out) => out,
        Err(_) => {
            return Ok(RefData {
                head: None,
                heads: Vec::new(),
                tags: Vec::new(),
                remotes: Vec::new(),
            });
        }
    };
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
            if !r.ends_with("/HEAD") && !hide_patterns.iter().any(|p| r.starts_with(p)) {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn verify_graph_loader_on_gitalpha_repo() {
        let repo = std::env::current_dir()
            .unwrap()
            .parent()
            .unwrap()
            .to_string_lossy()
            .replace('\\', "/");
        let info = get_repo_info(&repo, true, true, &[]).await;
        assert!(info.error.is_none(), "repo info error: {:?}", info.error);
        let data = get_commits(
            &repo,
            None,
            300,
            true,
            true,
            false,
            false,
            "date",
            &info.remotes,
            &[],
            &info.stashes,
        )
        .await;
        assert!(data.error.is_none(), "commits error: {:?}", data.error);
        assert!(!data.commits.is_empty(), "commits should not be empty");
        println!(
            "RUST_CHECK head={:?} branches={} commits={} total={} first_hash={} first_parents={:?}",
            info.head,
            info.branches.len(),
            data.commits.len(),
            data.total_commits,
            data.commits[0].hash,
            data.commits[0].parents
        );
        for c in data.commits.iter().take(6) {
            println!(
                "  {} parents={:?} heads={:?} remotes={:?} msg={}",
                &c.hash[..c.hash.len().min(7)],
                c.parents.iter().map(|p| &p[..p.len().min(7)]).collect::<Vec<_>>(),
                c.heads,
                c.remotes.iter().map(|r| &r.name).collect::<Vec<_>>(),
                &c.message[..c.message.len().min(40)]
            );
        }

        let toolceo = "C:/Users/pc/Desktop/My Projects/ToolCEO";
        if std::path::Path::new(toolceo).exists() {
            let t_info = get_repo_info(toolceo, true, true, &[]).await;
            assert!(t_info.error.is_none());
            let t_data = get_commits(
                toolceo,
                None,
                300,
                true,
                true,
                false,
                false,
                "date",
                &t_info.remotes,
                &[],
                &t_info.stashes,
            )
            .await;
            assert!(t_data.error.is_none());
            println!(
                "RUST_TOOLCEO commits={} head={:?} stashes={} tags={}",
                t_data.commits.len(),
                t_data.head,
                t_info.stashes.len(),
                t_data.tags.len()
            );
            for (i, c) in t_data.commits.iter().take(5).enumerate() {
                println!(
                    "  {} {} p={:?} h={:?} r={:?}",
                    i,
                    &c.hash[..c.hash.len().min(7)],
                    c.parents.iter().map(|p| &p[..p.len().min(7)]).collect::<Vec<_>>(),
                    c.heads,
                    c.remotes.iter().map(|r| &r.name).collect::<Vec<_>>()
                );
            }
        }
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

#[cfg(test)]
mod remote_tests {
    use super::*;
    use std::process::Command;

    fn run_git(cwd: &std::path::Path, args: &[&str]) -> String {
        let out = Command::new("git")
            .args(args)
            .current_dir(cwd)
            .output()
            .expect("git command failed");
        assert!(
            out.status.success(),
            "git {:?} failed: {}",
            args,
            String::from_utf8_lossy(&out.stderr)
        );
        String::from_utf8_lossy(&out.stdout).to_string()
    }

    #[tokio::test]
    async fn show_remote_branches_works_across_remotes_and_empty_repo() {
        let base = std::env::temp_dir().join(format!(
            "gitalpha_remote_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let empty_repo = base.join("empty");
        let remote_origin = base.join("origin.git");
        let remote_upstream = base.join("upstream.git");
        let work_repo = base.join("work");
        std::fs::create_dir_all(&empty_repo).unwrap();
        std::fs::create_dir_all(&remote_origin).unwrap();
        std::fs::create_dir_all(&remote_upstream).unwrap();
        std::fs::create_dir_all(&work_repo).unwrap();

        // 1. Empty repository should not error with show_remote_branches toggled
        run_git(&empty_repo, &["init"]);
        let empty_path = empty_repo.to_string_lossy().to_string();
        let empty_info = get_repo_info(&empty_path, true, false, &[]).await;
        assert!(empty_info.error.is_none());
        let empty_commits = get_commits(
            &empty_path,
            None,
            50,
            true,
            true,
            false,
            false,
            "date",
            &[],
            &[],
            &[],
        )
        .await;
        assert!(empty_commits.error.is_none(), "empty_commits error: {:?}", empty_commits.error);

        // 2. Repository with origin + upstream remote-only branch
        run_git(&remote_origin, &["init", "--bare"]);
        run_git(&remote_upstream, &["init", "--bare"]);
        run_git(&work_repo, &["init", "-b", "main"]);
        run_git(&work_repo, &["config", "user.name", "Test"]);
        run_git(&work_repo, &["config", "user.email", "test@example.com"]);
        std::fs::write(work_repo.join("a.txt"), "one\n").unwrap();
        run_git(&work_repo, &["add", "."]);
        run_git(&work_repo, &["commit", "-m", "init"]);

        run_git(
            &work_repo,
            &["remote", "add", "origin", remote_origin.to_str().unwrap()],
        );
        run_git(
            &work_repo,
            &[
                "remote",
                "add",
                "upstream",
                remote_upstream.to_str().unwrap(),
            ],
        );
        run_git(&work_repo, &["push", "origin", "main"]);

        // Create a commit only on upstream/feature-up
        run_git(&work_repo, &["checkout", "-b", "feature-up"]);
        std::fs::write(work_repo.join("b.txt"), "two\n").unwrap();
        run_git(&work_repo, &["add", "."]);
        run_git(&work_repo, &["commit", "-m", "upstream only"]);
        run_git(&work_repo, &["push", "upstream", "feature-up"]);
        run_git(&work_repo, &["checkout", "main"]);
        run_git(&work_repo, &["branch", "-D", "feature-up"]);
        run_git(&work_repo, &["fetch", "--all"]);

        let work_path = work_repo.to_string_lossy().to_string();

        // show_remote_branches = true -> includes remotes/origin/main & remotes/upstream/feature-up
        let info_on = get_repo_info(&work_path, true, false, &[]).await;
        assert!(info_on.branches.iter().any(|b| b == "remotes/origin/main"));
        assert!(info_on
            .branches
            .iter()
            .any(|b| b == "remotes/upstream/feature-up"));

        // show_remote_branches = false -> excludes remote branches
        let info_off = get_repo_info(&work_path, false, false, &[]).await;
        assert!(!info_off.branches.iter().any(|b| b.starts_with("remotes/")));

        // get_commits with show_remote_branches = true & hide_remotes = ["origin"]
        // must still show upstream/feature-up commit via --glob=refs/remotes/upstream/*
        let commits_filtered = get_commits(
            &work_path,
            None,
            50,
            true,
            true,
            false,
            false,
            "date",
            &info_on.remotes,
            &["origin".to_string()],
            &[],
        )
        .await;
        assert!(commits_filtered
            .commits
            .iter()
            .any(|c| c.message == "upstream only"));

        // get_commits with show_remote_branches = false -> excludes remote-only commit
        let commits_off = get_commits(
            &work_path,
            None,
            50,
            true,
            false,
            false,
            false,
            "date",
            &info_on.remotes,
            &[],
            &[],
        )
        .await;
        assert!(!commits_off
            .commits
            .iter()
            .any(|c| c.message == "upstream only"));

        // 3. Local-only repository (no remotes) with show_remote_branches = true/false
        let local_only_repo = base.join("local_only");
        std::fs::create_dir_all(&local_only_repo).unwrap();
        run_git(&local_only_repo, &["init", "-b", "main"]);
        run_git(&local_only_repo, &["config", "user.name", "Test"]);
        run_git(&local_only_repo, &["config", "user.email", "test@example.com"]);
        std::fs::write(local_only_repo.join("l.txt"), "local\n").unwrap();
        run_git(&local_only_repo, &["add", "."]);
        run_git(&local_only_repo, &["commit", "-m", "local init"]);
        let local_path = local_only_repo.to_string_lossy().to_string();
        let local_info = get_repo_info(&local_path, true, false, &[]).await;
        assert!(local_info.error.is_none());
        assert!(local_info.remotes.is_empty());
        assert_eq!(local_info.branches, vec!["main".to_string()]);
        let local_commits = get_commits(
            &local_path,
            None,
            50,
            true,
            true,
            false,
            false,
            "date",
            &local_info.remotes,
            &[],
            &[],
        )
        .await;
        assert!(local_commits.error.is_none());
        assert_eq!(local_commits.commits.len(), 1);

        // 4. Symbolic remote HEAD (origin/HEAD) must be filtered out of branches & commit.remotes
        run_git(&work_repo, &["remote", "set-head", "origin", "main"]);
        let info_with_sym = get_repo_info(&work_path, true, false, &[]).await;
        assert!(!info_with_sym.branches.iter().any(|b| b.ends_with("/HEAD")));

        // 5. Selecting a specific remote branch loads its commits and remote ref badges
        let selected_remote = vec!["remotes/upstream/feature-up".to_string()];
        let commits_specific = get_commits(
            &work_path,
            Some(&selected_remote),
            50,
            true,
            true,
            false,
            false,
            "date",
            &info_on.remotes,
            &[],
            &[],
        )
        .await;
        assert!(commits_specific.error.is_none());
        let up_commit = commits_specific
            .commits
            .iter()
            .find(|c| c.message == "upstream only")
            .expect("upstream only commit missing");
        assert!(up_commit
            .remotes
            .iter()
            .any(|r| r.name == "upstream/feature-up"));
        assert!(!up_commit.remotes.iter().any(|r| r.name.ends_with("/HEAD")));

        // 6. When show_remote_branches = false, no remote ref badges appear on commits
        assert!(commits_off
            .commits
            .iter()
            .all(|c| c.remotes.is_empty()));

        let _ = std::fs::remove_dir_all(&base);
    }
}
