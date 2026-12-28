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

const DEFAULT_MAX_DIFF_BYTES: usize = 512 * 1024;
const DEFAULT_MAX_DIFF_LINES: usize = 5_000;
const FORCE_MAX_DIFF_BYTES: usize = 4 * 1024 * 1024;
const FORCE_MAX_DIFF_LINES: usize = 30_000;
const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW_FLAG: u32 = 0x0800_0000;

fn image_mime_for_path(file_path: &str) -> Option<&'static str> {
    let ext = file_path.rsplit('.').next()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "ico" => Some("image/x-icon"),
        "bmp" => Some("image/bmp"),
        _ => None,
    }
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((triple >> 6) & 0x3F) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(triple & 0x3F) as usize] as char } else { '=' });
    }
    out
}

async fn read_blob_capped(
    repo: &str,
    git_ref: Option<&str>,
    file_path: &str,
    max_bytes: usize,
) -> Result<(Vec<u8>, bool), String> {
    if let Some(rev) = git_ref {
        let spec = format!("{rev}:{file_path}");
        let mut cmd = tokio::process::Command::new("git");
        cmd.args(["show", &spec])
            .current_dir(repo)
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW_FLAG);

        let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn git: {e}"))?;
        let stdout = child.stdout.take().ok_or_else(|| "Missing git stdout".to_string())?;
        use tokio::io::AsyncReadExt;
        let mut reader = tokio::io::BufReader::new(stdout);
        let mut buf = Vec::new();
        let mut chunk = [0u8; 16384];
        let mut truncated = false;
        loop {
            let n = reader.read(&mut chunk).await.map_err(|e| format!("Read error: {e}"))?;
            if n == 0 {
                break;
            }
            if buf.len() + n > max_bytes {
                truncated = true;
                let _ = child.kill().await;
                break;
            }
            buf.extend_from_slice(&chunk[..n]);
        }
        let status = child.wait().await.map_err(|e| format!("Git wait error: {e}"))?;
        if !truncated && !status.success() {
            return Err("Failed to read blob from git".to_string());
        }
        Ok((buf, truncated))
    } else {
        let full_path = std::path::Path::new(repo).join(file_path);
        let meta = tokio::fs::metadata(&full_path)
            .await
            .map_err(|e| format!("Failed to stat file: {e}"))?;
        if meta.len() as usize > max_bytes {
            return Ok((Vec::new(), true));
        }
        let bytes = tokio::fs::read(&full_path)
            .await
            .map_err(|e| format!("Failed to read file: {e}"))?;
        Ok((bytes, false))
    }
}

fn parse_hunk_header(line: &str) -> Option<(u32, u32, u32, u32)> {
    // Format: @@ -old_start[,old_lines] +new_start[,new_lines] @@ ...
    let rest = line.strip_prefix("@@ -")?;
    let end_idx = rest.find(" @@")?;
    let range_part = &rest[..end_idx];
    let mut parts = range_part.split(" +");
    let old_part = parts.next()?;
    let new_part = parts.next()?;

    let parse_range = |s: &str| -> Option<(u32, u32)> {
        if let Some((start_s, count_s)) = s.split_once(',') {
            Some((start_s.parse().ok()?, count_s.parse().ok()?))
        } else {
            Some((s.parse().ok()?, 1))
        }
    };

    let (old_start, old_lines) = parse_range(old_part)?;
    let (new_start, new_lines) = parse_range(new_part)?;
    Some((old_start, old_lines, new_start, new_lines))
}

async fn run_streamed_git_diff(
    repo: &str,
    args: &[String],
    max_bytes: usize,
    max_lines: usize,
) -> Result<(Vec<String>, bool, bool), String> {
    let mut cmd = tokio::process::Command::new("git");
    cmd.args(args)
        .current_dir(repo)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW_FLAG);

    let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn git: {e}"))?;
    let stdout = child.stdout.take().ok_or_else(|| "Missing git stdout".to_string())?;
    use tokio::io::AsyncBufReadExt;
    let mut reader = tokio::io::BufReader::new(stdout);
    let mut lines = Vec::new();
    let mut total_bytes: usize = 0;
    let mut too_large = false;
    let mut is_binary = false;
    let mut buf = Vec::new();

    loop {
        buf.clear();
        let n = reader.read_until(b'\n', &mut buf).await.map_err(|e| format!("Read error: {e}"))?;
        if n == 0 {
            break;
        }
        total_bytes += n;
        if total_bytes > max_bytes || lines.len() >= max_lines {
            too_large = true;
            let _ = child.kill().await;
            break;
        }
        let line = String::from_utf8_lossy(&buf)
            .trim_end_matches(&['\r', '\n'][..])
            .to_string();
        if line.starts_with("Binary files ") || line == "GIT binary patch" {
            is_binary = true;
        }
        lines.push(line);
    }

    let status = child.wait().await.map_err(|e| format!("Git wait error: {e}"))?;
    if !too_large && !status.success() && lines.is_empty() {
        return Err("Git diff failed for this file".to_string());
    }
    Ok((lines, too_large, is_binary))
}

pub async fn get_file_diff(
    repo: &str,
    from_hash: &str,
    to_hash: &str,
    old_file_path: &str,
    new_file_path: &str,
    status: &str,
    force: bool,
) -> Result<GitFileDiff, String> {
    let max_bytes = if force { FORCE_MAX_DIFF_BYTES } else { DEFAULT_MAX_DIFF_BYTES };
    let max_lines = if force { FORCE_MAX_DIFF_LINES } else { DEFAULT_MAX_DIFF_LINES };

    let is_single_commit = from_hash == to_hash && from_hash != UNCOMMITTED;
    let is_uncommitted = from_hash == UNCOMMITTED || to_hash == UNCOMMITTED;

    // Resolve old git ref (for image/binary size lookups)
    let resolved_old_ref: Option<String> = if status == "A" || status == "U" {
        None
    } else if is_uncommitted {
        Some("HEAD".to_string())
    } else if is_single_commit {
        let parent_ref = format!("{from_hash}^");
        if spawn_git(&["rev-parse", "--verify", "--quiet", &parent_ref], Some(repo)).await.is_ok() {
            Some(parent_ref)
        } else {
            None
        }
    } else {
        Some(from_hash.to_string())
    };

    // Handle image files directly (no text diff needed)
    let target_path = if new_file_path.is_empty() { old_file_path } else { new_file_path };
    if let Some(mime) = image_mime_for_path(target_path) {
        let mut old_url = None;
        let mut old_size = None;
        if let Some(ref old_ref) = resolved_old_ref {
            if let Ok((bytes, truncated)) = read_blob_capped(repo, Some(old_ref), old_file_path, MAX_IMAGE_BYTES).await {
                if !truncated {
                    old_size = Some(bytes.len() as u64);
                    old_url = Some(format!("data:{mime};base64,{}", base64_encode(&bytes)));
                }
            }
        }

        let mut new_url = None;
        let mut new_size = None;
        if status != "D" {
            let new_ref = if is_uncommitted { None } else { Some(to_hash) };
            if let Ok((bytes, truncated)) = read_blob_capped(repo, new_ref, new_file_path, MAX_IMAGE_BYTES).await {
                if !truncated {
                    new_size = Some(bytes.len() as u64);
                    new_url = Some(format!("data:{mime};base64,{}", base64_encode(&bytes)));
                }
            }
        }

        return Ok(GitFileDiff {
            kind: "image".to_string(),
            old_file_path: old_file_path.to_string(),
            new_file_path: new_file_path.to_string(),
            status: status.to_string(),
            additions: 0,
            deletions: 0,
            hunks: Vec::new(),
            old_image_data_url: old_url,
            new_image_data_url: new_url,
            old_size,
            new_size,
            reason: None,
        });
    }

    // Handle untracked working tree files directly from disk
    if status == "U" && is_uncommitted {
        let (bytes, truncated) = read_blob_capped(repo, None, new_file_path, max_bytes).await?;
        if truncated {
            return Ok(GitFileDiff {
                kind: "too_large".to_string(),
                old_file_path: old_file_path.to_string(),
                new_file_path: new_file_path.to_string(),
                status: status.to_string(),
                additions: 0,
                deletions: 0,
                hunks: Vec::new(),
                old_image_data_url: None,
                new_image_data_url: None,
                old_size: None,
                new_size: None,
                reason: Some("File exceeds size threshold for safe rendering.".to_string()),
            });
        }
        if bytes.iter().take(8192).any(|&b| b == 0) {
            return Ok(GitFileDiff {
                kind: "binary".to_string(),
                old_file_path: old_file_path.to_string(),
                new_file_path: new_file_path.to_string(),
                status: status.to_string(),
                additions: 0,
                deletions: 0,
                hunks: Vec::new(),
                old_image_data_url: None,
                new_image_data_url: None,
                old_size: None,
                new_size: Some(bytes.len() as u64),
                reason: Some("Binary untracked file".to_string()),
            });
        }
        let text = String::from_utf8_lossy(&bytes);
        let raw_lines: Vec<&str> = text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
        if raw_lines.len() > max_lines {
            return Ok(GitFileDiff {
                kind: "too_large".to_string(),
                old_file_path: old_file_path.to_string(),
                new_file_path: new_file_path.to_string(),
                status: status.to_string(),
                additions: raw_lines.len() as u32,
                deletions: 0,
                hunks: Vec::new(),
                old_image_data_url: None,
                new_image_data_url: None,
                old_size: None,
                new_size: Some(bytes.len() as u64),
                reason: Some(format!("File has {} lines (limit {}).", raw_lines.len(), max_lines)),
            });
        }
        let mut diff_lines = Vec::with_capacity(raw_lines.len());
        for (idx, line) in raw_lines.iter().enumerate() {
            diff_lines.push(GitDiffLine {
                kind: "add".to_string(),
                old_line: None,
                new_line: Some((idx + 1) as u32),
                content: (*line).to_string(),
            });
        }
        let count = diff_lines.len() as u32;
        return Ok(GitFileDiff {
            kind: if count == 0 { "empty".to_string() } else { "text".to_string() },
            old_file_path: old_file_path.to_string(),
            new_file_path: new_file_path.to_string(),
            status: status.to_string(),
            additions: count,
            deletions: 0,
            hunks: if count == 0 {
                Vec::new()
            } else {
                vec![GitDiffHunk {
                    header: format!("@@ -0,0 +1,{count} @@"),
                    old_start: 0,
                    old_lines: 0,
                    new_start: 1,
                    new_lines: count,
                    lines: diff_lines,
                }]
            },
            old_image_data_url: None,
            new_image_data_url: None,
            old_size: None,
            new_size: Some(bytes.len() as u64),
            reason: None,
        });
    }

    // Build git diff args
    let mut args: Vec<String> = Vec::new();
    if is_uncommitted {
        args.extend(["diff", "-U3", "--no-color", "--find-renames", "HEAD", "--"].iter().map(|s| s.to_string()));
    } else if is_single_commit {
        if let Some(ref parent_ref) = resolved_old_ref {
            args.extend(["diff", "-U3", "--no-color", "--find-renames"].iter().map(|s| s.to_string()));
            args.push(parent_ref.clone());
            args.push(to_hash.to_string());
            args.push("--".to_string());
        } else {
            args.extend(["show", "--format=", "-U3", "--no-color", "--find-renames", to_hash, "--"].iter().map(|s| s.to_string()));
        }
    } else {
        args.extend(["diff", "-U3", "--no-color", "--find-renames", from_hash, to_hash, "--"].iter().map(|s| s.to_string()));
    }

    if !old_file_path.is_empty() {
        args.push(old_file_path.to_string());
    }
    if !new_file_path.is_empty() && new_file_path != old_file_path {
        args.push(new_file_path.to_string());
    }

    let (raw_lines, too_large, is_binary) = run_streamed_git_diff(repo, &args, max_bytes, max_lines).await?;

    if too_large {
        return Ok(GitFileDiff {
            kind: "too_large".to_string(),
            old_file_path: old_file_path.to_string(),
            new_file_path: new_file_path.to_string(),
            status: status.to_string(),
            additions: 0,
            deletions: 0,
            hunks: Vec::new(),
            old_image_data_url: None,
            new_image_data_url: None,
            old_size: None,
            new_size: None,
            reason: Some(format!("Diff exceeded {} KB or {} lines.", max_bytes / 1024, max_lines)),
        });
    }

    if is_binary {
        return Ok(GitFileDiff {
            kind: "binary".to_string(),
            old_file_path: old_file_path.to_string(),
            new_file_path: new_file_path.to_string(),
            status: status.to_string(),
            additions: 0,
            deletions: 0,
            hunks: Vec::new(),
            old_image_data_url: None,
            new_image_data_url: None,
            old_size: None,
            new_size: None,
            reason: Some("Binary file changed".to_string()),
        });
    }

    let mut hunks: Vec<GitDiffHunk> = Vec::new();
    let mut current_hunk: Option<GitDiffHunk> = None;
    let mut old_ln: u32 = 0;
    let mut new_ln: u32 = 0;
    let mut additions: u32 = 0;
    let mut deletions: u32 = 0;
    let mut in_hunk = false;

    for line in raw_lines {
        if line.starts_with("@@ ") {
            if let Some(h) = current_hunk.take() {
                hunks.push(h);
            }
            if let Some((os, ol, ns, nl)) = parse_hunk_header(&line) {
                old_ln = os;
                new_ln = ns;
                in_hunk = true;
                current_hunk = Some(GitDiffHunk {
                    header: line,
                    old_start: os,
                    old_lines: ol,
                    new_start: ns,
                    new_lines: nl,
                    lines: Vec::new(),
                });
            }
            continue;
        }

        if !in_hunk {
            continue;
        }

        if line == "\\ No newline at end of file" {
            continue;
        }

        if let Some(ref mut hunk) = current_hunk {
            if let Some(rest) = line.strip_prefix('+') {
                additions += 1;
                hunk.lines.push(GitDiffLine {
                    kind: "add".to_string(),
                    old_line: None,
                    new_line: Some(new_ln),
                    content: rest.to_string(),
                });
                new_ln += 1;
            } else if let Some(rest) = line.strip_prefix('-') {
                deletions += 1;
                hunk.lines.push(GitDiffLine {
                    kind: "del".to_string(),
                    old_line: Some(old_ln),
                    new_line: None,
                    content: rest.to_string(),
                });
                old_ln += 1;
            } else {
                let content = line.strip_prefix(' ').unwrap_or(&line).to_string();
                hunk.lines.push(GitDiffLine {
                    kind: "ctx".to_string(),
                    old_line: Some(old_ln),
                    new_line: Some(new_ln),
                    content,
                });
                old_ln += 1;
                new_ln += 1;
            }
        }
    }

    if let Some(h) = current_hunk.take() {
        hunks.push(h);
    }

    let is_empty = hunks.is_empty();

    Ok(GitFileDiff {
        kind: if is_empty { "empty".to_string() } else { "text".to_string() },
        old_file_path: old_file_path.to_string(),
        new_file_path: new_file_path.to_string(),
        status: status.to_string(),
        additions,
        deletions,
        hunks,
        old_image_data_url: None,
        new_image_data_url: None,
        old_size: None,
        new_size: None,
        reason: if is_empty && status == "R" {
            Some("File renamed with no content changes".to_string())
        } else {
            None
        },
    })
}
