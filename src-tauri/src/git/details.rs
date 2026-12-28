use super::loader::{remove_trailing_blank_lines, split_lines};
use super::types::*;
use super::{normalize_path, spawn_git, spawn_git_allow_err, spawn_git_lossy, GIT_LOG_SEPARATOR, UNCOMMITTED};
use std::collections::HashMap;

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
