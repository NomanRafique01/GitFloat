use super::github_auth::{load_onboarding_state, save_onboarding_state, GitHubProfile};
use super::run_headless_command;
use serde::Serialize;
use std::path::{Path, PathBuf};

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

/// Always use a dedicated Git Alpha key so existing `~/.ssh/id_ed25519` keys are never overwritten or collided with.
pub fn select_ssh_key_path(ssh_dir: &Path) -> PathBuf {
    ssh_dir.join("id_ed25519_gitalpha")
}

pub fn read_ssh_status_in(ssh_dir: &Path) -> SshKeyStatus {
    let key_path = select_ssh_key_path(ssh_dir);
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

pub fn ensure_ssh_config_for_github(ssh_dir: &Path, key_path: &Path) -> Result<(), String> {
    let config_path = ssh_dir.join("config");
    let existing = std::fs::read_to_string(&config_path).unwrap_or_default();
    let key_str = key_path.to_string_lossy().replace('\\', "/");

    if existing.contains(&key_str) {
        return Ok(());
    }

    let block = format!(
        "\n# Added by Git Alpha\nHost github.com\n  HostName github.com\n  User git\n  IdentityFile \"{key_str}\"\n  IdentitiesOnly yes\n"
    );
    let next = if existing.is_empty() {
        block.trim_start().to_string()
    } else {
        format!("{existing}{block}")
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
    force_regenerate: bool,
) -> Result<SshKeyStatus, String> {
    std::fs::create_dir_all(ssh_dir).map_err(|e| format!("Failed to create .ssh directory: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(ssh_dir, std::fs::Permissions::from_mode(0o700));
    }

    let key_path = select_ssh_key_path(ssh_dir);
    let pub_path = PathBuf::from(format!("{}.pub", key_path.display()));

    if force_regenerate {
        let _ = std::fs::remove_file(&key_path);
        let _ = std::fs::remove_file(&pub_path);
    } else if key_path.is_file() && pub_path.is_file() {
        ensure_ssh_config_for_github(ssh_dir, &key_path)?;
        return Ok(read_ssh_status_in(ssh_dir));
    }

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
        let _ = std::fs::set_permissions(&key_path, std::fs::Permissions::from_mode(0o600));
        let _ = std::fs::set_permissions(&pub_path, std::fs::Permissions::from_mode(0o644));
    }

    ensure_ssh_config_for_github(ssh_dir, &key_path)?;
    Ok(read_ssh_status_in(ssh_dir))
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
    let status = read_ssh_status_in(&ssh_dir);
    let ssh_bin = resolve_ssh_bin();

    let mut args = vec![
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=accept-new",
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
    fn updates_ssh_config_idempotently() {
        let dir = std::env::temp_dir().join("gitalpha_test_ssh_cfg");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let key_path = dir.join("id_ed25519_gitalpha");

        ensure_ssh_config_for_github(&dir, &key_path).unwrap();
        let first = std::fs::read_to_string(dir.join("config")).unwrap();
        assert!(first.contains("Host github.com"));
        assert!(first.contains("id_ed25519_gitalpha"));

        ensure_ssh_config_for_github(&dir, &key_path).unwrap();
        let second = std::fs::read_to_string(dir.join("config")).unwrap();
        assert_eq!(first, second, "ssh config update must be idempotent");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
