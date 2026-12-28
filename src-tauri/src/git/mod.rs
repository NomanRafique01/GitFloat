pub mod actions;
pub mod askpass;
pub mod details;
pub mod loader;
pub mod remotes;
pub mod types;

use std::path::Path;
use tauri::AppHandle;
use tokio::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub const UNCOMMITTED: &str = "UNCOMMITTED";
pub const GIT_LOG_SEPARATOR: &str = "XX7Nal-YARtTpjCikii9nJxER19D6diSyk-AWkPb";

pub async fn spawn_git(args: &[&str], repo: Option<&str>) -> Result<Vec<u8>, String> {
    let mut cmd = Command::new("git");
    cmd.args(args);
    if let Some(dir) = repo {
        cmd.current_dir(dir);
    }
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to spawn git: {e}"))?;

    if out.status.success() {
        Ok(out.stdout)
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !stderr.is_empty() {
            Err(stderr)
        } else if !stdout.is_empty() {
            Err(stdout)
        } else {
            Err(format!("Git exited with status {:?}", out.status.code()))
        }
    }
}

pub async fn spawn_git_lossy(args: &[&str], repo: Option<&str>) -> Result<String, String> {
    let bytes = spawn_git(args, repo).await?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

pub async fn spawn_git_with_askpass(
    app: &AppHandle,
    args: &[&str],
    repo: &str,
) -> Result<String, String> {
    let _guard = askpass::start_askpass_session(app.clone()).await;
    let mut cmd = Command::new("git");
    cmd.args(args);
    cmd.current_dir(repo);
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    if let Some(ref g) = _guard {
        if let Some(script) = g.script_path() {
            cmd.env("GIT_ASKPASS", script);
            cmd.env("SSH_ASKPASS", script);
        }
    }
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to spawn git: {e}"))?;

    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !stderr.is_empty() {
            Err(stderr)
        } else if !stdout.is_empty() {
            Err(stdout)
        } else {
            Err(format!("Git exited with status {:?}", out.status.code()))
        }
    }
}

pub async fn spawn_git_allow_err(args: &[&str], repo: Option<&str>) -> Result<(String, String), String> {
    let mut cmd = Command::new("git");
    cmd.args(args);
    if let Some(dir) = repo {
        cmd.current_dir(dir);
    }
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to spawn git: {e}"))?;

    Ok((
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    ))
}

pub async fn detect_git() -> (bool, Option<String>, Option<String>) {
    match spawn_git_lossy(&["--version"], None).await {
        Ok(raw) => {
            let trimmed = raw.trim();
            let version = trimmed.strip_prefix("git version ").unwrap_or(trimmed).to_string();
            (true, Some(version), None)
        }
        Err(_) => (
            false,
            None,
            Some("Git is not installed or not available on PATH.".to_string()),
        ),
    }
}

pub async fn repo_root(candidate: &str) -> Option<String> {
    if candidate.trim().is_empty() || !Path::new(candidate).exists() {
        return None;
    }
    let out = spawn_git_lossy(&["rev-parse", "--show-toplevel"], Some(candidate))
        .await
        .ok()?;
    let trimmed = out.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(normalize_path(trimmed))
    }
}

pub fn normalize_path(raw: &str) -> String {
    #[cfg(target_os = "windows")]
    {
        raw.replace('\\', "/")
    }
    #[cfg(not(target_os = "windows"))]
    {
        raw.to_string()
    }
}
