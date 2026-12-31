use super::github_auth::{load_onboarding_state, save_onboarding_state, GitHubProfile};
use super::run_headless_command;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static KEY_SEQ: AtomicU64 = AtomicU64::new(0);
const GIT_ALPHA_CONFIG_MARKER: &str = "# Added by Git Alpha";
const GITHUB_KNOWN_HOST_ED25519: &str = "github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl";

pub fn ensure_github_known_host(ssh_dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(ssh_dir).map_err(|e| format!("Failed to create .ssh directory: {e}"))?;
    let known_hosts_path = ssh_dir.join("known_hosts");
    let existing = std::fs::read_to_string(&known_hosts_path).unwrap_or_default();
    if existing.lines().any(|l| {
        let t = l.trim();
        !t.starts_with('#') && t.contains("AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl")
    }) {
        return Ok(());
    }
    let next = if existing.is_empty() || existing.ends_with('\n') {
        format!("{existing}{GITHUB_KNOWN_HOST_ED25519}\n")
    } else {
        format!("{existing}\n{GITHUB_KNOWN_HOST_ED25519}\n")
    };
    std::fs::write(&known_hosts_path, next).map_err(|e| format!("Failed to update known_hosts: {e}"))?;
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshKeyStatus {
    pub exists: bool,
    pub key_path: String,
    pub public_key: String,
}

fn resolve_ssh_dir() -> Result<PathBuf, String> {
    dirs::home_dir()
        .map(|h| h.join(".ssh"))
        .ok_or_else(|| "Unable to determine user home directory for .ssh.".to_string())
}

fn resolve_ssh_keygen_bin() -> String {
    #[cfg(target_os = "windows")]
    {
        let candidates = [
            r"C:\Windows\System32\OpenSSH\ssh-keygen.exe",
            r"C:\Program Files\Git\usr\bin\ssh-keygen.exe",
            r"C:\Program Files (x86)\Git\usr\bin\ssh-keygen.exe",
        ];
        for c in candidates {
            if Path::new(c).is_file() {
                return c.to_string();
            }
        }
    }
    "ssh-keygen".to_string()
}

fn resolve_ssh_bin() -> String {
    #[cfg(target_os = "windows")]
    {
        let candidates = [
            r"C:\Windows\System32\OpenSSH\ssh.exe",
            r"C:\Program Files\Git\usr\bin\ssh.exe",
            r"C:\Program Files (x86)\Git\usr\bin\ssh.exe",
        ];
        for c in candidates {
            if Path::new(c).is_file() {
                return c.to_string();
            }
        }
    }
    "ssh".to_string()
}

/// Generate a unique dedicated Git Alpha key path so existing keys are never overwritten or collided with.
pub fn next_unique_ssh_key_path(ssh_dir: &Path) -> PathBuf {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    loop {
        let seq = KEY_SEQ.fetch_add(1, Ordering::Relaxed);
        let candidate = ssh_dir.join(format!("id_ed25519_gitalpha_{millis}_{seq}"));
        let pub_candidate = PathBuf::from(format!("{}.pub", candidate.display()));
        if !candidate.exists() && !pub_candidate.exists() {
            return candidate;
        }
    }
}

fn read_configured_gitalpha_key(ssh_dir: &Path) -> Option<PathBuf> {
    let config = std::fs::read_to_string(ssh_dir.join("config")).ok()?;
    let mut in_block = false;
    for line in config.lines() {
        let trimmed = line.trim();
        if trimmed == GIT_ALPHA_CONFIG_MARKER {
            in_block = true;
            continue;
        }
        if !in_block {
            continue;
        }
        if trimmed.is_empty() || (trimmed.starts_with("Host ") && trimmed != "Host github.com") {
            break;
        }
        if let Some(rest) = trimmed.strip_prefix("IdentityFile ") {
            let unquoted = rest.trim().trim_matches('"');
            if !unquoted.is_empty() {
                return Some(PathBuf::from(unquoted));
            }
        }
    }
    None
}

/// Resolve the active Git Alpha SSH key path, preferring the one configured in `~/.ssh/config`.
pub fn select_ssh_key_path(ssh_dir: &Path) -> PathBuf {
    if let Some(configured) = read_configured_gitalpha_key(ssh_dir) {
        let pub_path = PathBuf::from(format!("{}.pub", configured.display()));
        if configured.is_file() && pub_path.is_file() {
            return configured;
        }
    }

    if let Ok(entries) = std::fs::read_dir(ssh_dir) {
        let mut candidates: Vec<PathBuf> = entries
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.is_file()
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with("id_ed25519_gitalpha") && !n.ends_with(".pub"))
                        .unwrap_or(false)
            })
            .filter(|p| PathBuf::from(format!("{}.pub", p.display())).is_file())
            .collect();
        candidates.sort();
        if let Some(latest) = candidates.pop() {
            return latest;
        }
    }

    ssh_dir.join("id_ed25519_gitalpha")
}

fn read_ssh_status_for(key_path: &Path) -> SshKeyStatus {
    let pub_path = PathBuf::from(format!("{}.pub", key_path.display()));
    let public_key = std::fs::read_to_string(&pub_path)
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    SshKeyStatus {
        exists: key_path.is_file() && !public_key.is_empty(),
        key_path: key_path.to_string_lossy().to_string(),
        public_key,
    }
}

pub fn read_ssh_status_in(ssh_dir: &Path) -> SshKeyStatus {
    let key_path = select_ssh_key_path(ssh_dir);
    read_ssh_status_for(&key_path)
}

fn build_github_ssh_block(key_str: &str) -> String {
    format!(
        "{GIT_ALPHA_CONFIG_MARKER}\nHost github.com\n  HostName github.com\n  User git\n  IdentityFile \"{key_str}\"\n  IdentitiesOnly yes\n"
    )
}

fn replace_gitalpha_block(existing: &str, new_block: &str) -> Option<String> {
    let lines: Vec<&str> = existing.lines().collect();
    let start = lines.iter().position(|l| l.trim() == GIT_ALPHA_CONFIG_MARKER)?;
    let mut end = start + 1;
    while end < lines.len() {
        let line = lines[end];
        let trimmed = line.trim();
        if trimmed.is_empty() {
            end += 1;
            break;
        }
        if trimmed.starts_with('#') || (trimmed.starts_with("Host ") && trimmed != "Host github.com") {
            break;
        }
        end += 1;
    }

    let mut out = String::new();
    if start > 0 {
        out.push_str(&lines[..start].join("\n"));
        if !out.ends_with('\n') {
            out.push('\n');
        }
    }
    out.push_str(new_block);
    if end < lines.len() {
        out.push('\n');
        out.push_str(&lines[end..].join("\n"));
        if existing.ends_with('\n') {
            out.push('\n');
        }
    }
    Some(out)
}

pub fn ensure_ssh_config_for_github(ssh_dir: &Path, key_path: &Path) -> Result<(), String> {
    let config_path = ssh_dir.join("config");
    let existing = std::fs::read_to_string(&config_path).unwrap_or_default();
    let key_str = key_path.to_string_lossy().replace('\\', "/");
    let block = build_github_ssh_block(&key_str);

    let next = if let Some(replaced) = replace_gitalpha_block(&existing, &block) {
        if replaced == existing {
            return Ok(());
        }
        replaced
    } else if existing.trim().is_empty() {
        block
    } else {
        format!("{block}\n{}", existing.trim_start())
    };

    std::fs::write(&config_path, next).map_err(|e| format!("Failed to update ~/.ssh/config: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&config_path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

pub async fn generate_ssh_key_in(
    ssh_dir: &Path,
    comment: &str,
    _force_regenerate: bool,
) -> Result<SshKeyStatus, String> {
    std::fs::create_dir_all(ssh_dir).map_err(|e| format!("Failed to create .ssh directory: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(ssh_dir, std::fs::Permissions::from_mode(0o700));
    }

    let key_path = next_unique_ssh_key_path(ssh_dir);

    let clean_comment = if comment.trim().is_empty() {
        "git-alpha@machine"
    } else {
        comment.trim()
    };

    let keygen = resolve_ssh_keygen_bin();
    let key_str = key_path.to_string_lossy().to_string();
    let (code, _, stderr) = run_headless_command(
        &keygen,
        &["-t", "ed25519", "-C", clean_comment, "-f", &key_str, "-N", ""],
        &[],
    )
    .await?;

    if code != 0 {
        return Err(format!("ssh-keygen failed: {}", stderr.trim()));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let pub_path = PathBuf::from(format!("{}.pub", key_path.display()));
        let _ = std::fs::set_permissions(&key_path, std::fs::Permissions::from_mode(0o600));
        let _ = std::fs::set_permissions(&pub_path, std::fs::Permissions::from_mode(0o644));
    }

    ensure_ssh_config_for_github(ssh_dir, &key_path)?;
    Ok(read_ssh_status_for(&key_path))
}

pub fn cleanup_ssh_key_in(ssh_dir: &Path, key_path: &Path) -> Result<(), String> {
    if key_path.parent() != Some(ssh_dir) {
        return Ok(());
    }
    let file_name = key_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("");
    if !file_name.starts_with("id_ed25519_gitalpha") {
        return Ok(());
    }

    let pub_path = PathBuf::from(format!("{}.pub", key_path.display()));
    let _ = std::fs::remove_file(key_path);
    let _ = std::fs::remove_file(&pub_path);

    let config_path = ssh_dir.join("config");
    if let Ok(existing) = std::fs::read_to_string(&config_path) {
        let key_str = key_path.to_string_lossy().replace('\\', "/");
        if existing.contains(&key_str) {
            if let Some(stripped) = replace_gitalpha_block(&existing, "") {
                let cleaned = stripped.trim_start_matches('\n').to_string();
                let _ = std::fs::write(&config_path, cleaned);
            }
        }
    }
    Ok(())
}

pub fn cleanup_ssh_key(key_path: &str) -> Result<(), String> {
    let ssh_dir = resolve_ssh_dir()?;
    cleanup_ssh_key_in(&ssh_dir, Path::new(key_path))
}

pub fn get_ssh_status() -> Result<SshKeyStatus, String> {
    let ssh_dir = resolve_ssh_dir()?;
    Ok(read_ssh_status_in(&ssh_dir))
}

pub async fn generate_ssh_key(
    comment: Option<&str>,
    force_regenerate: bool,
) -> Result<SshKeyStatus, String> {
    let ssh_dir = resolve_ssh_dir()?;
    generate_ssh_key_in(&ssh_dir, comment.unwrap_or("git-alpha@machine"), force_regenerate).await
}

/// Parse `"Hi <username>! You've successfully authenticated..."` from `ssh -T git@github.com`.
pub fn parse_github_ssh_username(output: &str) -> Option<String> {
    let idx = output.find("Hi ")?;
    let rest = &output[idx + 3..];
    let end = rest.find('!')?;
    let username = rest[..end].trim();
    if username.is_empty() {
        None
    } else {
        Some(username.to_string())
    }
}

pub async fn verify_ssh_connection(state_dir: &Path) -> Result<GitHubProfile, String> {
    let ssh_dir = resolve_ssh_dir()?;
    ensure_github_known_host(&ssh_dir)?;
    let status = read_ssh_status_in(&ssh_dir);
    let ssh_bin = resolve_ssh_bin();

    let mut args = vec![
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ConnectTimeout=8",
    ];
    let key_owned = status.key_path.clone();
    if status.exists {
        args.push("-i");
        args.push(&key_owned);
        args.push("-o");
        args.push("IdentitiesOnly=yes");
    }
    args.push("git@github.com");

    let (_, stdout, stderr) = run_headless_command(&ssh_bin, &args, &[]).await?;
    let combined = format!("{stdout}\n{stderr}");

    if let Some(username) = parse_github_ssh_username(&combined) {
        let profile = GitHubProfile {
            login: username.clone(),
            name: username.clone(),
            email: format!("{username}@users.noreply.github.com"),
            avatar_url: String::new(),
            auth_mode: "ssh".to_string(),
        };
        let mut persisted = load_onboarding_state(state_dir);
        persisted.auth_mode = "ssh".to_string();
        persisted.profile = Some(profile.clone());
        save_onboarding_state(state_dir, &persisted);
        return Ok(profile);
    }

    let lower = combined.to_ascii_lowercase();
    if lower.contains("could not resolve")
        || lower.contains("network is unreachable")
        || lower.contains("timed out")
        || lower.contains("connection refused")
    {
        return Err("offline: Unable to reach GitHub over SSH. Check your internet connection.".to_string());
    }

    Err("GitHub did not recognize this SSH key yet. Copy the public key above, add it to GitHub SSH Settings, and try Verify again.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_github_ssh_greeting_username() {
        let ok_msg = "Hi NomanRafique01! You've successfully authenticated, but GitHub does not provide shell access.";
        assert_eq!(
            parse_github_ssh_username(ok_msg),
            Some("NomanRafique01".to_string())
        );
        assert_eq!(parse_github_ssh_username("git@github.com: Permission denied (publickey)."), None);
    }

    #[test]
    fn updates_ssh_config_idempotently_and_replaces_key() {
        let dir = std::env::temp_dir().join("gitalpha_test_ssh_cfg");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let key_path_1 = dir.join("id_ed25519_gitalpha_1");
        let key_path_2 = dir.join("id_ed25519_gitalpha_2");

        ensure_ssh_config_for_github(&dir, &key_path_1).unwrap();
        let first = std::fs::read_to_string(dir.join("config")).unwrap();
        assert!(first.contains("Host github.com"));
        assert!(first.contains("id_ed25519_gitalpha_1"));

        ensure_ssh_config_for_github(&dir, &key_path_1).unwrap();
        let second = std::fs::read_to_string(dir.join("config")).unwrap();
        assert_eq!(first, second, "ssh config update must be idempotent");

        ensure_ssh_config_for_github(&dir, &key_path_2).unwrap();
        let third = std::fs::read_to_string(dir.join("config")).unwrap();
        assert!(third.contains("id_ed25519_gitalpha_2"));
        assert!(!third.contains("id_ed25519_gitalpha_1"));
        assert_eq!(third.matches(GIT_ALPHA_CONFIG_MARKER).count(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn generates_unique_key_paths() {
        let dir = std::env::temp_dir().join("gitalpha_test_unique_ssh");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let p1 = next_unique_ssh_key_path(&dir);
        let p2 = next_unique_ssh_key_path(&dir);
        assert_ne!(p1, p2);
        assert!(p1.file_name().unwrap().to_string_lossy().starts_with("id_ed25519_gitalpha_"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn cleans_up_pending_gitalpha_key_and_config_block() {
        let dir = std::env::temp_dir().join("gitalpha_test_cleanup_ssh");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();

        let key_path = dir.join("id_ed25519_gitalpha_999_0");
        let pub_path = dir.join("id_ed25519_gitalpha_999_0.pub");
        std::fs::write(&key_path, "PRIVATE").unwrap();
        std::fs::write(&pub_path, "ssh-ed25519 AAAA").unwrap();
        ensure_ssh_config_for_github(&dir, &key_path).unwrap();

        cleanup_ssh_key_in(&dir, &key_path).unwrap();
        assert!(!key_path.exists());
        assert!(!pub_path.exists());
        let cfg = std::fs::read_to_string(dir.join("config")).unwrap();
        assert!(!cfg.contains(GIT_ALPHA_CONFIG_MARKER));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_path_traversal_and_unrelated_keys_on_cleanup() {
        let base = std::env::temp_dir().join("gitalpha_test_ssh_traversal");
        let ssh_dir = base.join(".ssh");
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&ssh_dir).unwrap();

        let outside = base.join("id_ed25519_gitalpha_outside");
        let personal = ssh_dir.join("id_ed25519");
        std::fs::write(&outside, "KEEP").unwrap();
        std::fs::write(&personal, "KEEP_PERSONAL").unwrap();

        // Attempt path traversal and deleting user's personal key
        cleanup_ssh_key_in(&ssh_dir, &outside).unwrap();
        cleanup_ssh_key_in(&ssh_dir, &ssh_dir.join("../id_ed25519_gitalpha_outside")).unwrap();
        cleanup_ssh_key_in(&ssh_dir, &personal).unwrap();

        assert!(outside.exists(), "outside file must never be deleted");
        assert!(personal.exists(), "personal id_ed25519 key must never be deleted");

        let _ = std::fs::remove_dir_all(&base);
    }
}
