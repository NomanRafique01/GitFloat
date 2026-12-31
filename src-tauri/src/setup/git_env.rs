use super::run_headless_command;
#[cfg(target_os = "linux")]
use super::run_streaming_command;
#[cfg(target_os = "windows")]
use super::CREATE_NO_WINDOW;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::process::Command;

const MIN_GIT_VERSION: (u32, u32, u32) = (2, 25, 0);
#[cfg(target_os = "windows")]
const RECONNECT_TIMEOUT: Duration = Duration::from_secs(15);
#[cfg(target_os = "windows")]
const RECONNECT_POLL_INTERVAL: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCheckResult {
    pub installed: bool,
    pub version: Option<String>,
    pub meets_minimum: bool,
    pub executable_path: Option<String>,
    pub on_path: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgressEvent {
    pub stage: String,
    pub percent: u8,
    pub downloaded_mb: f64,
    pub total_mb: f64,
    pub remaining_seconds: Option<u8>,
    pub message: String,
}

#[allow(dead_code)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LinuxPackageManager {
    Apt,
    Dnf,
    Pacman,
    Zypper,
}

/// Parse `"git version 2.47.1.windows.1"` or `"2.39.5"` into `(major, minor, patch)`.
pub fn parse_git_version(raw: &str) -> Option<(u32, u32, u32)> {
    let cleaned = raw.trim().strip_prefix("git version ").unwrap_or(raw.trim());
    let mut nums = cleaned
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty())
        .take(3)
        .filter_map(|s| s.parse::<u32>().ok());
    let major = nums.next()?;
    let minor = nums.next().unwrap_or(0);
    let patch = nums.next().unwrap_or(0);
    Some((major, minor, patch))
}

pub fn meets_minimum_version(version: (u32, u32, u32)) -> bool {
    version >= MIN_GIT_VERSION
}

/// Probe standard Windows Git installation directories when `PATH` is stale.
pub fn resolve_git_executable_windows_in(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| p.is_file()).cloned()
}

pub fn parse_reg_query_value(stdout: &str, value_name: &str) -> Option<PathBuf> {
    for line in stdout.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix(value_name) {
            // `reg query` prints: `<Name>    REG_SZ    <Value>`
            if let Some(idx) = rest.find("REG_") {
                let after_type = &rest[idx..];
                if let Some(ws) = after_type.find(char::is_whitespace) {
                    let val = after_type[ws..].trim().trim_matches('"');
                    if !val.is_empty() {
                        return Some(PathBuf::from(val));
                    }
                }
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
async fn query_windows_git_registry_roots() -> Vec<PathBuf> {
    let queries = [
        (r"HKLM\SOFTWARE\GitForWindows", "InstallPath"),
        (r"HKCU\SOFTWARE\GitForWindows", "InstallPath"),
        (r"HKLM\SOFTWARE\WOW6432Node\GitForWindows", "InstallPath"),
        (
            r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Git_is1",
            "InstallLocation",
        ),
        (
            r"HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Git_is1",
            "InstallLocation",
        ),
    ];
    let mut roots = Vec::new();
    for (key, value_name) in queries {
        if let Ok((0, stdout, _)) = run_headless_command("reg", &["query", key, "/v", value_name], &[]).await {
            if let Some(root) = parse_reg_query_value(&stdout, value_name) {
                if !roots.contains(&root) {
                    roots.push(root);
                }
            }
        }
    }
    roots
}

pub fn resolve_git_executable_windows() -> Option<PathBuf> {
    let mut candidates = vec![
        PathBuf::from(r"C:\Program Files\Git\cmd\git.exe"),
        PathBuf::from(r"C:\Program Files (x86)\Git\cmd\git.exe"),
    ];
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        candidates.push(PathBuf::from(local_app_data).join(r"Programs\Git\cmd\git.exe"));
    }
    resolve_git_executable_windows_in(&candidates)
}

#[cfg(target_os = "windows")]
async fn resolve_git_executable_windows_all() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    for root in query_windows_git_registry_roots().await {
        candidates.push(root.join("cmd").join("git.exe"));
        candidates.push(root.join("bin").join("git.exe"));
    }
    if let Some(found) = resolve_git_executable_windows_in(&candidates) {
        return Some(found);
    }
    resolve_git_executable_windows()
}

#[cfg(target_os = "linux")]
fn resolve_git_executable_linux() -> Option<PathBuf> {
    let mut candidates = vec![
        PathBuf::from("/usr/bin/git"),
        PathBuf::from("/usr/local/bin/git"),
        PathBuf::from("/bin/git"),
        PathBuf::from("/home/linuxbrew/.linuxbrew/bin/git"),
        PathBuf::from("/snap/bin/git"),
    ];
    if let Ok(home) = std::env::var("HOME") {
        candidates.push(PathBuf::from(home).join(".local/bin/git"));
    }
    resolve_git_executable_windows_in(&candidates)
}

/// Normalize a directory path string for PATH comparison.
fn normalize_dir_for_compare(dir: &Path) -> String {
    let s = dir.to_string_lossy().trim().trim_end_matches(['\\', '/']).to_string();
    #[cfg(target_os = "windows")]
    {
        s.to_ascii_lowercase()
    }
    #[cfg(not(target_os = "windows"))]
    {
        s
    }
}

pub fn path_contains_dir(path_env: &str, dir: &Path) -> bool {
    let target = normalize_dir_for_compare(dir);
    if target.is_empty() {
        return false;
    }
    std::env::split_paths(path_env).any(|entry| normalize_dir_for_compare(&entry) == target)
}

pub fn is_dir_in_any_path(path_lists: &[&str], dir: &Path) -> bool {
    path_lists.iter().any(|p| path_contains_dir(p, dir))
}

#[cfg(target_os = "windows")]
async fn query_windows_persistent_paths() -> (String, String) {
    let user_path = match run_headless_command("reg", &["query", r"HKCU\Environment", "/v", "Path"], &[]).await {
        Ok((0, stdout, _)) => parse_reg_query_value(&stdout, "Path")
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        _ => String::new(),
    };
    let sys_path = match run_headless_command(
        "reg",
        &[
            "query",
            r"HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
            "/v",
            "Path",
        ],
        &[],
    )
    .await
    {
        Ok((0, stdout, _)) => parse_reg_query_value(&stdout, "Path")
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        _ => String::new(),
    };
    (user_path, sys_path)
}

#[cfg(target_os = "windows")]
async fn is_exe_on_persistent_windows_path(exe: &Path) -> bool {
    let Some(dir) = exe.parent() else {
        return false;
    };
    let (user_path, sys_path) = query_windows_persistent_paths().await;
    is_dir_in_any_path(&[&user_path, &sys_path], dir)
}

pub fn append_dir_to_path_string(current_path: &str, dir: &Path) -> String {
    if path_contains_dir(current_path, dir) {
        return current_path.to_string();
    }
    let dir_str = dir.to_string_lossy();
    let trimmed = current_path.trim_end_matches([';', ':']);
    if trimmed.is_empty() {
        dir_str.to_string()
    } else {
        let sep = if cfg!(target_os = "windows") { ";" } else { ":" };
        format!("{trimmed}{sep}{dir_str}")
    }
}

pub fn upsert_shell_path_line(content: &str, dir: &Path) -> String {
    let dir_str = dir.to_string_lossy();
    let export_line = format!("export PATH=\"{dir_str}:$PATH\"");
    if content.lines().any(|line| line.contains(dir_str.as_ref())) {
        return content.to_string();
    }
    let mut out = content.to_string();
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str("# Added by Git Alpha\n");
    out.push_str(&export_line);
    out.push('\n');
    out
}

/// Prepend a directory to the current process `PATH` so newly installed Git works without restart.
pub fn prepend_to_process_path(dir: &Path) {
    let current = std::env::var_os("PATH").unwrap_or_default();
    let mut paths: Vec<PathBuf> = std::env::split_paths(&current).collect();
    if !paths.iter().any(|p| p == dir) {
        paths.insert(0, dir.to_path_buf());
        if let Ok(joined) = std::env::join_paths(paths) {
            std::env::set_var("PATH", joined);
        }
    }
}

pub async fn validate_git_executable(exe: &Path, on_path: bool) -> Result<GitCheckResult, String> {
    let exe_str = exe.to_string_lossy().to_string();
    let (code, stdout, stderr) = run_headless_command(&exe_str, &["--version"], &[]).await?;
    if code != 0 {
        return Err(if stderr.trim().is_empty() {
            "Selected file did not respond to `git --version`.".to_string()
        } else {
            stderr.trim().to_string()
        });
    }
    let trimmed = stdout.trim();
    let ver_str = trimmed.strip_prefix("git version ").unwrap_or(trimmed).to_string();
    let meets = parse_git_version(trimmed).map(meets_minimum_version).unwrap_or(false);
    if !meets {
        return Err(format!("Git {ver_str} is below the minimum supported version (2.25.0)."));
    }
    if let Some(parent) = exe.parent() {
        prepend_to_process_path(parent);
    }
    Ok(GitCheckResult {
        installed: true,
        version: Some(ver_str),
        meets_minimum: meets,
        executable_path: Some(exe_str),
        on_path,
        error: None,
    })
}

/// Check if `git` is installed and meets the minimum version requirement.
pub async fn check_git_environment() -> GitCheckResult {
    if let Ok((0, stdout, _)) = run_headless_command("git", &["--version"], &[]).await {
        let trimmed = stdout.trim();
        let ver_str = trimmed.strip_prefix("git version ").unwrap_or(trimmed).to_string();
        let meets = parse_git_version(trimmed).map(meets_minimum_version).unwrap_or(false);

        #[cfg(target_os = "windows")]
        let (exe_path, on_path) = {
            if let Ok((0, where_out, _)) = run_headless_command("where", &["git"], &[]).await {
                if let Some(first_line) = where_out.lines().map(str::trim).find(|l| !l.is_empty()) {
                    let p = PathBuf::from(first_line);
                    let persistent = is_exe_on_persistent_windows_path(&p).await;
                    (first_line.to_string(), persistent)
                } else {
                    ("git".to_string(), true)
                }
            } else {
                ("git".to_string(), true)
            }
        };

        #[cfg(not(target_os = "windows"))]
        let (exe_path, on_path) = ("git".to_string(), true);

        return GitCheckResult {
            installed: true,
            version: Some(ver_str),
            meets_minimum: meets,
            executable_path: Some(exe_path),
            on_path,
            error: None,
        };
    }

    #[cfg(target_os = "windows")]
    if let Some(exe) = resolve_git_executable_windows_all().await {
        let on_path = is_exe_on_persistent_windows_path(&exe).await;
        if let Ok(res) = validate_git_executable(&exe, on_path).await {
            return res;
        }
    }

    #[cfg(target_os = "linux")]
    if let Some(exe) = resolve_git_executable_linux() {
        let on_path = exe
            .parent()
            .and_then(|dir| std::env::var("PATH").ok().map(|p| path_contains_dir(&p, dir)))
            .unwrap_or(false);
        if let Ok(res) = validate_git_executable(&exe, on_path).await {
            return res;
        }
    }

    GitCheckResult {
        installed: false,
        version: None,
        meets_minimum: false,
        executable_path: None,
        on_path: false,
        error: Some("Git is not installed or not found on PATH.".to_string()),
    }
}

pub async fn add_git_to_path(executable_path: Option<&str>) -> Result<GitCheckResult, String> {
    let exe_path = match executable_path.map(str::trim).filter(|s| !s.is_empty() && *s != "git") {
        Some(raw) => PathBuf::from(raw),
        None => {
            #[cfg(target_os = "windows")]
            {
                resolve_git_executable_windows_all()
                    .await
                    .ok_or_else(|| "Could not locate git.exe on your system.".to_string())?
            }
            #[cfg(target_os = "linux")]
            {
                resolve_git_executable_linux()
                    .ok_or_else(|| "Could not locate git on your system.".to_string())?
            }
            #[cfg(not(any(target_os = "windows", target_os = "linux")))]
            {
                return Err("Adding Git to PATH is supported on Windows and Linux.".to_string());
            }
        }
    };

    let dir = exe_path
        .parent()
        .ok_or_else(|| "Invalid Git executable path.".to_string())?;

    // Validate before mutating persistent PATH.
    let mut result = validate_git_executable(&exe_path, true).await?;

    #[cfg(target_os = "windows")]
    {
        let current_user_path = match run_headless_command("reg", &["query", r"HKCU\Environment", "/v", "Path"], &[]).await {
            Ok((0, stdout, _)) => parse_reg_query_value(&stdout, "Path")
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_default(),
            _ => String::new(),
        };
        let updated = append_dir_to_path_string(&current_user_path, dir);
        let ps_cmd = "[Environment]::SetEnvironmentVariable('Path', $env:GITALPHA_NEW_PATH, 'User')";
        let (code, _, stderr) = run_headless_command(
            "powershell",
            &["-NoProfile", "-NonInteractive", "-Command", ps_cmd],
            &[("GITALPHA_NEW_PATH", updated.as_str())],
        )
        .await?;
        if code != 0 {
            return Err(format!("Failed to update Windows User PATH: {}", stderr.trim()));
        }
    }

    #[cfg(target_os = "linux")]
    {
        let home = std::env::var("HOME")
            .map(PathBuf::from)
            .map_err(|_| "HOME directory is not set.".to_string())?;
        let mut updated_any = false;
        for rc_name in [".profile", ".bashrc", ".zshrc"] {
            let rc_path = home.join(rc_name);
            if rc_name == ".profile" || rc_path.exists() {
                let existing = std::fs::read_to_string(&rc_path).unwrap_or_default();
                let next = upsert_shell_path_line(&existing, dir);
                if next != existing {
                    std::fs::write(&rc_path, next)
                        .map_err(|e| format!("Failed to update {}: {e}", rc_path.display()))?;
                }
                updated_any = true;
            }
        }
        if !updated_any {
            return Err("No shell profile file could be updated.".to_string());
        }
    }

    prepend_to_process_path(dir);
    result.on_path = true;
    Ok(result)
}

fn bytes_to_mb(bytes: u64) -> f64 {
    ((bytes as f64 / (1024.0 * 1024.0)) * 10.0).round() / 10.0
}

fn compute_percent(downloaded: u64, total: u64) -> u8 {
    if total == 0 {
        return 0;
    }
    ((downloaded.saturating_mul(100) / total).min(100)) as u8
}

fn parse_content_length_from_headers(headers: &str) -> u64 {
    let mut last_len = 0u64;
    for line in headers.lines() {
        let lower = line.to_ascii_lowercase();
        if let Some(val) = lower.strip_prefix("content-length:") {
            if let Ok(parsed) = val.trim().parse::<u64>() {
                last_len = parsed;
            }
        }
    }
    last_len
}

async fn probe_url(url: &str, timeout_secs: u64) -> Result<u64, String> {
    let timeout_str = timeout_secs.to_string();
    let (code, stdout, stderr) = run_headless_command(
        "curl",
        &["-fsSIL", "--connect-timeout", &timeout_str, url],
        &[],
    )
    .await?;
    if code == 0 {
        Ok(parse_content_length_from_headers(&stdout))
    } else {
        Err(if stderr.trim().is_empty() {
            format!("curl probe exited with {code}")
        } else {
            stderr.trim().to_string()
        })
    }
}

/// Download `url` to `dest_path` using headless `curl` with `-C -` resume, live byte progress,
/// and a configurable reconnect timeout (15s in production).
pub async fn download_with_reconnect<F>(
    url: &str,
    dest_path: &Path,
    reconnect_timeout: Duration,
    poll_interval: Duration,
    mut on_progress: F,
) -> Result<(), String>
where
    F: FnMut(InstallProgressEvent),
{
    let _ = tokio::fs::remove_file(dest_path).await;
    let mut total_size = probe_url(url, 8).await.unwrap_or(0);
    let dest_str = dest_path.to_string_lossy().to_string();

    loop {
        let mut cmd = Command::new("curl");
        cmd.args([
            "-f",
            "-s",
            "-S",
            "-L",
            "-C",
            "-",
            "--connect-timeout",
            "8",
            "-o",
            &dest_str,
            url,
        ]);
        cmd.stdout(Stdio::null());
        cmd.stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start curl download: {e}"))?;

        let mut last_bytes = 0u64;
        let exit_status = loop {
            if let Ok(Some(status)) = child.try_wait() {
                break status;
            }
            let current_bytes = tokio::fs::metadata(dest_path)
                .await
                .map(|m| m.len())
                .unwrap_or(last_bytes);
            if current_bytes != last_bytes {
                last_bytes = current_bytes;
                on_progress(InstallProgressEvent {
                    stage: "downloading".to_string(),
                    percent: compute_percent(current_bytes, total_size),
                    downloaded_mb: bytes_to_mb(current_bytes),
                    total_mb: bytes_to_mb(total_size),
                    remaining_seconds: None,
                    message: "Downloading Git installer...".to_string(),
                });
            }
            tokio::time::sleep(Duration::from_millis(120)).await;
        };

        let final_bytes = tokio::fs::metadata(dest_path)
            .await
            .map(|m| m.len())
            .unwrap_or(last_bytes);

        if exit_status.success() && (total_size == 0 || final_bytes >= total_size) {
            let effective_total = total_size.max(final_bytes);
            on_progress(InstallProgressEvent {
                stage: "downloading".to_string(),
                percent: 100,
                downloaded_mb: bytes_to_mb(final_bytes),
                total_mb: bytes_to_mb(effective_total),
                remaining_seconds: None,
                message: "Download complete.".to_string(),
            });
            return Ok(());
        }

        // Connection dropped or interrupted — wait up to `reconnect_timeout` to resume.
        let deadline = Instant::now() + reconnect_timeout;
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                let _ = tokio::fs::remove_file(dest_path).await;
                on_progress(InstallProgressEvent {
                    stage: "aborted".to_string(),
                    percent: compute_percent(final_bytes, total_size),
                    downloaded_mb: bytes_to_mb(final_bytes),
                    total_mb: bytes_to_mb(total_size),
                    remaining_seconds: Some(0),
                    message: "Connection lost. Git download was cancelled.".to_string(),
                });
                return Err("offline_aborted: Connection lost during download.".to_string());
            }

            let secs = remaining.as_secs().min(255) as u8;
            on_progress(InstallProgressEvent {
                stage: "reconnecting".to_string(),
                percent: compute_percent(final_bytes, total_size),
                downloaded_mb: bytes_to_mb(final_bytes),
                total_mb: bytes_to_mb(total_size),
                remaining_seconds: Some(secs.max(1)),
                message: format!("Reconnecting... ({}s)", secs.max(1)),
            });

            tokio::time::sleep(poll_interval.min(remaining)).await;

            if let Ok(probed_len) = probe_url(url, 3).await {
                if total_size == 0 && probed_len > 0 {
                    total_size = probed_len;
                }
                break;
            }
        }
    }
}

#[cfg(target_os = "windows")]
async fn resolve_latest_git_windows_url() -> Result<String, String> {
    let (code, stdout, stderr) = run_headless_command(
        "curl",
        &[
            "-fsSL",
            "--connect-timeout",
            "8",
            "-H",
            "User-Agent: GitAlpha-Setup",
            "https://api.github.com/repos/git-for-windows/git/releases/latest",
        ],
        &[],
    )
    .await?;

    if code != 0 {
        return Err(format!("Failed to resolve Git release: {}", stderr.trim()));
    }

    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("Invalid GitHub release JSON: {e}"))?;

    let assets = json
        .get("assets")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "No release assets found".to_string())?;

    for asset in assets {
        let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
        if name.starts_with("Git-") && name.ends_with("-64-bit.exe") && !name.contains("rc") {
            if let Some(url) = asset.get("browser_download_url").and_then(|v| v.as_str()) {
                return Ok(url.to_string());
            }
        }
    }

    Err("No 64-bit Git for Windows installer found in latest release".to_string())
}

#[allow(dead_code)]
pub fn select_linux_package_manager(available: &[&str]) -> Option<LinuxPackageManager> {
    if available.contains(&"apt-get") {
        Some(LinuxPackageManager::Apt)
    } else if available.contains(&"dnf") {
        Some(LinuxPackageManager::Dnf)
    } else if available.contains(&"pacman") {
        Some(LinuxPackageManager::Pacman)
    } else if available.contains(&"zypper") {
        Some(LinuxPackageManager::Zypper)
    } else {
        None
    }
}

#[cfg(target_os = "linux")]
async fn detect_linux_package_manager() -> Option<LinuxPackageManager> {
    let mut found = Vec::new();
    for pm in ["apt-get", "dnf", "pacman", "zypper"] {
        if let Ok((0, _, _)) = run_headless_command("which", &[pm], &[]).await {
            found.push(pm);
        }
    }
    select_linux_package_manager(&found)
}

fn emit_progress(app: &AppHandle, event: InstallProgressEvent) {
    let _ = app.emit("setup:install-progress", event);
}

/// Download & silently install Git for the current OS with live progress events.
pub async fn install_git_environment(app: AppHandle) -> Result<GitCheckResult, String> {
    #[cfg(target_os = "windows")]
    {
        emit_progress(
            &app,
            InstallProgressEvent {
                stage: "resolving".to_string(),
                percent: 0,
                downloaded_mb: 0.0,
                total_mb: 0.0,
                remaining_seconds: None,
                message: "Finding latest Git for Windows release...".to_string(),
            },
        );

        let temp_exe = std::env::temp_dir().join("GitAlpha-GitInstaller-64bit.exe");
        let mut installed_via_winget = false;

        match resolve_latest_git_windows_url().await {
            Ok(url) => {
                let app_clone = app.clone();
                download_with_reconnect(
                    &url,
                    &temp_exe,
                    RECONNECT_TIMEOUT,
                    RECONNECT_POLL_INTERVAL,
                    move |ev| emit_progress(&app_clone, ev),
                )
                .await?;
            }
            Err(resolve_err) => {
                if let Ok((0, _, _)) = run_headless_command("winget", &["--version"], &[]).await {
                    emit_progress(
                        &app,
                        InstallProgressEvent {
                            stage: "installing".to_string(),
                            percent: 0,
                            downloaded_mb: 0.0,
                            total_mb: 0.0,
                            remaining_seconds: None,
                            message: "Installing Git via winget...".to_string(),
                        },
                    );
                    let (code, _, stderr) = run_headless_command(
                        "winget",
                        &[
                            "install",
                            "--id",
                            "Git.Git",
                            "-e",
                            "--source",
                            "winget",
                            "--accept-package-agreements",
                            "--accept-source-agreements",
                            "--silent",
                        ],
                        &[],
                    )
                    .await?;
                    if code != 0 {
                        return Err(format!("winget install failed: {stderr}"));
                    }
                    installed_via_winget = true;
                } else {
                    return Err(resolve_err);
                }
            }
        }

        if !installed_via_winget {
            emit_progress(
                &app,
                InstallProgressEvent {
                    stage: "installing".to_string(),
                    percent: 100,
                    downloaded_mb: 0.0,
                    total_mb: 0.0,
                    remaining_seconds: None,
                    message: "Opening Git installation wizard...".to_string(),
                },
            );
            let exe_str = temp_exe.to_string_lossy().to_string();
            let status = Command::new(&exe_str)
                .status()
                .await
                .map_err(|e| format!("Failed to launch Git installer wizard: {e}"))?;
            let _ = tokio::fs::remove_file(&temp_exe).await;
            if !status.success() {
                return Err(format!(
                    "Git installation wizard exited with code {:?}",
                    status.code()
                ));
            }
        }

        emit_progress(
            &app,
            InstallProgressEvent {
                stage: "verifying".to_string(),
                percent: 100,
                downloaded_mb: 0.0,
                total_mb: 0.0,
                remaining_seconds: None,
                message: "Verifying Git installation...".to_string(),
            },
        );
        let check = check_git_environment().await;
        if check.installed {
            emit_progress(
                &app,
                InstallProgressEvent {
                    stage: "completed".to_string(),
                    percent: 100,
                    downloaded_mb: 0.0,
                    total_mb: 0.0,
                    remaining_seconds: None,
                    message: "Git installed successfully.".to_string(),
                },
            );
            Ok(check)
        } else {
            Err("Git installation finished, but git executable was not detected.".to_string())
        }
    }

    #[cfg(target_os = "linux")]
    {
        let pm = detect_linux_package_manager()
            .await
            .ok_or_else(|| "No supported package manager found (apt-get, dnf, pacman, zypper).".to_string())?;

        let args: Vec<&str> = match pm {
            LinuxPackageManager::Apt => vec!["apt-get", "install", "-y", "git"],
            LinuxPackageManager::Dnf => vec!["dnf", "install", "-y", "git"],
            LinuxPackageManager::Pacman => vec!["pacman", "-S", "--noconfirm", "git"],
            LinuxPackageManager::Zypper => vec!["zypper", "--non-interactive", "install", "git"],
        };

        emit_progress(
            &app,
            InstallProgressEvent {
                stage: "installing".to_string(),
                percent: 10,
                downloaded_mb: 0.0,
                total_mb: 0.0,
                remaining_seconds: None,
                message: "Installing Git via system package manager...".to_string(),
            },
        );

        let app_clone = app.clone();
        let code = run_streaming_command("pkexec", &args, move |line| {
            let _ = app_clone.emit("setup:log", line.to_string());
        })
        .await?;

        if code != 0 {
            return Err(format!("Package manager exited with code {code}"));
        }

        let check = check_git_environment().await;
        if check.installed {
            emit_progress(
                &app,
                InstallProgressEvent {
                    stage: "completed".to_string(),
                    percent: 100,
                    downloaded_mb: 0.0,
                    total_mb: 0.0,
                    remaining_seconds: None,
                    message: "Git installed successfully.".to_string(),
                },
            );
            Ok(check)
        } else {
            Err("Git installation finished, but git was not found.".to_string())
        }
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = app;
        Err("Automatic Git installation is supported on Windows and Linux.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn parses_git_versions_and_enforces_minimum() {
        assert_eq!(parse_git_version("git version 2.47.1.windows.1"), Some((2, 47, 1)));
        assert_eq!(parse_git_version("git version 2.39.5"), Some((2, 39, 5)));
        assert_eq!(parse_git_version("2.25.0"), Some((2, 25, 0)));
        assert_eq!(parse_git_version("not-a-version"), None);
        assert_eq!(
            parse_git_version("BUG (fork bomb): C:\\Program Files\\Git\\bin\\git.exe"),
            None
        );
        assert_eq!(parse_git_version(""), None);

        assert_eq!(compute_percent(0, 0), 0);
        assert_eq!(compute_percent(9999, 100), 100);

        assert!(meets_minimum_version((2, 47, 1)));
        assert!(meets_minimum_version((2, 25, 0)));
        assert!(!meets_minimum_version((2, 24, 9)));
        assert!(!meets_minimum_version((1, 9, 0)));
    }

    #[test]
    fn resolves_windows_candidate_and_linux_package_manager() {
        let dir = std::env::temp_dir().join("gitalpha_test_win_probe");
        let _ = std::fs::create_dir_all(&dir);
        let fake_git = dir.join("git.exe");
        std::fs::write(&fake_git, b"stub").unwrap();

        let missing = dir.join("missing.exe");
        let found = resolve_git_executable_windows_in(&[missing, fake_git.clone()]);
        assert_eq!(found, Some(fake_git.clone()));

        let _ = std::fs::remove_file(&fake_git);
        let _ = std::fs::remove_dir(&dir);

        assert_eq!(select_linux_package_manager(&["dnf", "apt-get"]), Some(LinuxPackageManager::Apt));
        assert_eq!(select_linux_package_manager(&["pacman"]), Some(LinuxPackageManager::Pacman));
        assert_eq!(select_linux_package_manager(&[]), None);
    }

    #[test]
    fn parses_content_length_from_http_headers() {
        let headers = "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: 65536\r\n\r\n";
        assert_eq!(parse_content_length_from_headers(headers), 65536);
        assert_eq!(parse_content_length_from_headers("HTTP/1.1 200 OK\r\n\r\n"), 0);
    }

    #[test]
    fn parses_reg_query_and_updates_path_idempotently() {
        let reg_out = "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\GitForWindows\r\n    InstallPath    REG_SZ    D:\\Tools\\Git\r\n";
        assert_eq!(
            parse_reg_query_value(reg_out, "InstallPath"),
            Some(PathBuf::from(r"D:\Tools\Git"))
        );
        assert_eq!(parse_reg_query_value(reg_out, "MissingKey"), None);

        let dir = Path::new(r"D:\Tools\Git\cmd");
        let base_path = r"C:\Windows\System32;C:\Program Files\nodejs";
        assert!(!path_contains_dir(base_path, dir));

        let updated = append_dir_to_path_string(base_path, dir);
        assert!(path_contains_dir(&updated, dir));
        // Idempotent: appending again does not duplicate
        assert_eq!(append_dir_to_path_string(&updated, dir), updated);

        // Trailing slash / case-insensitive match on Windows
        #[cfg(target_os = "windows")]
        assert!(path_contains_dir(r"C:\Windows;d:\tools\git\cmd\", dir));

        // Persistent multi-scope PATH check (User + System)
        assert!(is_dir_in_any_path(&[r"C:\Users\pc\bin", r"D:\Tools\Git\cmd"], dir));
        assert!(!is_dir_in_any_path(&[r"C:\Users\pc\bin", r"C:\Windows\System32"], dir));

        // Linux shell rc upsert is idempotent
        let rc = "export FOO=bar\n";
        let unix_dir = Path::new("/opt/git/bin");
        let rc_updated = upsert_shell_path_line(rc, unix_dir);
        assert!(rc_updated.contains("export PATH=\"/opt/git/bin:$PATH\""));
        assert_eq!(upsert_shell_path_line(&rc_updated, unix_dir), rc_updated);
    }

    #[tokio::test]
    async fn streaming_download_emits_progress_and_completes() {
        let payload = vec![b'A'; 4096];
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let payload_clone = payload.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { break };
                let mut buf = [0u8; 1024];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                if req.starts_with("HEAD ") {
                    let h = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", payload_clone.len());
                    let _ = sock.write_all(h.as_bytes()).await;
                } else {
                    let h = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", payload_clone.len());
                    let _ = sock.write_all(h.as_bytes()).await;
                    let _ = sock.write_all(&payload_clone).await;
                    break;
                }
            }
        });

        let dest = std::env::temp_dir().join("gitalpha_test_dl_ok.bin");
        let mut events = Vec::new();
        let res = download_with_reconnect(
            &format!("http://{addr}/git.exe"),
            &dest,
            Duration::from_secs(2),
            Duration::from_millis(50),
            |ev| events.push(ev),
        )
        .await;

        assert!(res.is_ok(), "download failed: {res:?}");
        assert_eq!(std::fs::read(&dest).unwrap(), payload);
        assert!(events.iter().any(|e| e.stage == "downloading" && e.percent == 100));
        let _ = std::fs::remove_file(&dest);
    }

    #[tokio::test]
    async fn streaming_download_reconnects_and_resumes_with_range() {
        let payload: Vec<u8> = (0..2048).map(|i| (i % 251) as u8).collect();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let get_count = Arc::new(AtomicUsize::new(0));
        let get_count_clone = get_count.clone();
        let payload_clone = payload.clone();

        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { break };
                let mut buf = [0u8; 1024];
                let bytes_read = sock.read(&mut buf).await.unwrap_or(0);
                let req_str = String::from_utf8_lossy(&buf[..bytes_read]);

                if req_str.starts_with("HEAD ") {
                    let _ = sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2048\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n").await;
                    continue;
                }

                let n = get_count_clone.fetch_add(1, Ordering::SeqCst);
                if n == 0 {
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
                        payload_clone.len()
                    );
                    let _ = sock.write_all(header.as_bytes()).await;
                    let _ = sock.write_all(&payload_clone[..1024]).await;
                } else {
                    let header = "HTTP/1.1 206 Partial Content\r\nContent-Length: 1024\r\nContent-Range: bytes 1024-2047/2048\r\nConnection: close\r\n\r\n";
                    let _ = sock.write_all(header.as_bytes()).await;
                    let _ = sock.write_all(&payload_clone[1024..]).await;
                    break;
                }
            }
        });

        let dest = std::env::temp_dir().join("gitalpha_test_dl_resume.bin");
        let mut events = Vec::new();
        let res = download_with_reconnect(
            &format!("http://{addr}/git.exe"),
            &dest,
            Duration::from_secs(3),
            Duration::from_millis(50),
            |ev| events.push(ev),
        )
        .await;

        assert!(res.is_ok(), "expected resume to succeed: {res:?}");
        assert_eq!(std::fs::read(&dest).unwrap(), payload);
        assert!(events.iter().any(|e| e.stage == "reconnecting"));
        let _ = std::fs::remove_file(&dest);
    }

    #[tokio::test]
    async fn streaming_download_aborts_and_cleans_up_after_reconnect_timeout() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else { break };
                let mut buf = [0u8; 1024];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                if req.starts_with("HEAD ") {
                    let _ = sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 4096\r\nConnection: close\r\n\r\n").await;
                } else {
                    let _ = sock
                        .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 4096\r\nConnection: close\r\n\r\npartial")
                        .await;
                    break;
                }
            }
            drop(listener);
        });

        let dest = std::env::temp_dir().join("gitalpha_test_dl_abort.bin");
        let mut events = Vec::new();
        let res = download_with_reconnect(
            &format!("http://{addr}/git.exe"),
            &dest,
            Duration::from_millis(300),
            Duration::from_millis(80),
            |ev| events.push(ev),
        )
        .await;

        assert!(res.is_err());
        assert!(res.unwrap_err().starts_with("offline_aborted:"));
        assert!(!dest.exists(), "partial temp file must be deleted on abort");
        assert!(events.iter().any(|e| e.stage == "reconnecting"));
        assert!(events.iter().any(|e| e.stage == "aborted"));
    }
}
