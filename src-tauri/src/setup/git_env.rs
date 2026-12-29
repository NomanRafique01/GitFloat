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

/// Check if `git` is installed and meets the minimum version requirement.
pub async fn check_git_environment() -> GitCheckResult {
    if let Ok((0, stdout, _)) = run_headless_command("git", &["--version"], &[]).await {
        let trimmed = stdout.trim();
        let ver_str = trimmed.strip_prefix("git version ").unwrap_or(trimmed).to_string();
        let meets = parse_git_version(trimmed).map(meets_minimum_version).unwrap_or(false);
        return GitCheckResult {
            installed: true,
            version: Some(ver_str),
            meets_minimum: meets,
            executable_path: Some("git".to_string()),
            error: None,
        };
    }

    #[cfg(target_os = "windows")]
    if let Some(exe) = resolve_git_executable_windows() {
        if let Some(parent) = exe.parent() {
            prepend_to_process_path(parent);
        }
        let exe_str = exe.to_string_lossy().to_string();
        if let Ok((0, stdout, _)) = run_headless_command(&exe_str, &["--version"], &[]).await {
            let trimmed = stdout.trim();
            let ver_str = trimmed.strip_prefix("git version ").unwrap_or(trimmed).to_string();
            let meets = parse_git_version(trimmed).map(meets_minimum_version).unwrap_or(false);
            return GitCheckResult {
                installed: true,
                version: Some(ver_str),
                meets_minimum: meets,
                executable_path: Some(exe_str),
                error: None,
            };
        }
    }

    GitCheckResult {
        installed: false,
        version: None,
        meets_minimum: false,
        executable_path: None,
        error: Some("Git is not installed or not found on PATH.".to_string()),
    }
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
                    message: "Installing Git silently...".to_string(),
                },
            );
            let exe_str = temp_exe.to_string_lossy().to_string();
            let (code, _, stderr) = run_headless_command(
                &exe_str,
                &["/VERYSILENT", "/NORESTART", "/NOCANCEL", "/SP-"],
                &[],
            )
            .await?;
            let _ = tokio::fs::remove_file(&temp_exe).await;
            if code != 0 {
                return Err(format!("Git installer exited with code {code}: {stderr}"));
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
