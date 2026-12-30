use super::run_headless_command;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};

/// Public GitHub OAuth App Client ID (override at compile time via GITALPHA_GITHUB_CLIENT_ID
/// or pass a custom client_id from the UI/config).
pub const DEFAULT_GITHUB_CLIENT_ID: Option<&str> = option_env!("GITALPHA_GITHUB_CLIENT_ID");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitHubProfile {
    pub login: String,
    pub name: String,
    pub email: String,
    pub avatar_url: String,
    pub auth_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PersistedOnboardingState {
    pub onboarding_completed: bool,
    pub auth_mode: String,
    pub profile: Option<GitHubProfile>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatusResponse {
    pub onboarding_completed: bool,
    pub authenticated: bool,
    pub auth_mode: String,
    pub has_token: bool,
    pub has_default_client_id: bool,
    pub profile: Option<GitHubProfile>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFlowStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFlowPollResponse {
    pub status: String,
    pub interval: Option<u64>,
    pub profile: Option<GitHubProfile>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TokenPollOutcome {
    Authorized(String),
    Pending,
    SlowDown(Option<u64>),
    Expired,
    Denied,
    Error(String),
}

pub fn load_onboarding_state(state_dir: &Path) -> PersistedOnboardingState {
    let path = state_dir.join("auth-state.json");
    std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

pub fn save_onboarding_state(state_dir: &Path, state: &PersistedOnboardingState) {
    let _ = std::fs::create_dir_all(state_dir);
    let path = state_dir.join("auth-state.json");
    let tmp = state_dir.join("auth-state.json.tmp");
    if let Ok(json) = serde_json::to_string_pretty(state) {
        if std::fs::write(&tmp, json).is_ok() {
            let _ = std::fs::rename(&tmp, &path);
        }
    }
}

fn token_file_path(state_dir: &Path) -> PathBuf {
    state_dir.join(".gh-token")
}

pub fn store_token(state_dir: &Path, token: &str) -> Result<(), String> {
    let _ = std::fs::create_dir_all(state_dir);
    let path = token_file_path(state_dir);
    std::fs::write(&path, token.trim()).map_err(|e| format!("Failed to save token: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

pub fn load_token(state_dir: &Path) -> Option<String> {
    let path = token_file_path(state_dir);
    let raw = std::fs::read_to_string(path).ok()?;
    let trimmed = raw.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

pub fn clear_token(state_dir: &Path) {
    let _ = std::fs::remove_file(token_file_path(state_dir));
}

pub fn build_auth_status(state_dir: &Path) -> AuthStatusResponse {
    let persisted = load_onboarding_state(state_dir);
    let has_token = load_token(state_dir).is_some();
    let mode = if persisted.auth_mode.is_empty() {
        "none".to_string()
    } else {
        persisted.auth_mode.clone()
    };
    let authenticated = (has_token && (mode == "oauth" || mode == "pat" || mode == "local-auto"))
        || (mode == "ssh" && persisted.profile.is_some());
    AuthStatusResponse {
        onboarding_completed: persisted.onboarding_completed,
        authenticated,
        auth_mode: mode,
        has_token,
        has_default_client_id: DEFAULT_GITHUB_CLIENT_ID.is_some(),
        profile: persisted.profile,
    }
}

pub fn parse_device_code_response(raw: &str) -> Result<DeviceFlowStart, String> {
    let v: Value = serde_json::from_str(raw).map_err(|e| format!("Invalid GitHub response: {e}"))?;
    if let Some(err) = v.get("error_description").and_then(|x| x.as_str()) {
        return Err(err.to_string());
    }
    if let Some(err) = v.get("error").and_then(|x| x.as_str()) {
        return Err(err.to_string());
    }
    Ok(DeviceFlowStart {
        device_code: v
            .get("device_code")
            .and_then(|x| x.as_str())
            .ok_or_else(|| "Missing device_code".to_string())?
            .to_string(),
        user_code: v
            .get("user_code")
            .and_then(|x| x.as_str())
            .ok_or_else(|| "Missing user_code".to_string())?
            .to_string(),
        verification_uri: v
            .get("verification_uri")
            .and_then(|x| x.as_str())
            .unwrap_or("https://github.com/login/device")
            .to_string(),
        expires_in: v.get("expires_in").and_then(|x| x.as_u64()).unwrap_or(900),
        interval: v.get("interval").and_then(|x| x.as_u64()).unwrap_or(5),
    })
}

pub fn parse_token_poll_response(raw: &str) -> TokenPollOutcome {
    let Ok(v) = serde_json::from_str::<Value>(raw) else {
        return TokenPollOutcome::Error("Invalid response from GitHub.".to_string());
    };
    if let Some(token) = v.get("access_token").and_then(|x| x.as_str()) {
        if !token.is_empty() {
            return TokenPollOutcome::Authorized(token.to_string());
        }
    }
    match v.get("error").and_then(|x| x.as_str()) {
        Some("authorization_pending") => TokenPollOutcome::Pending,
        Some("slow_down") => TokenPollOutcome::SlowDown(v.get("interval").and_then(|x| x.as_u64())),
        Some("expired_token") => TokenPollOutcome::Expired,
        Some("access_denied") => TokenPollOutcome::Denied,
        Some(other) => {
            let desc = v
                .get("error_description")
                .and_then(|x| x.as_str())
                .unwrap_or(other);
            TokenPollOutcome::Error(desc.to_string())
        }
        None => TokenPollOutcome::Error("Unexpected GitHub OAuth response.".to_string()),
    }
}

pub fn resolve_best_github_email(user_json: &Value, emails_json: Option<&Value>) -> String {
    if let Some(arr) = emails_json.and_then(|v| v.as_array()) {
        if let Some(primary) = arr.iter().find(|e| {
            e.get("primary").and_then(|v| v.as_bool()) == Some(true)
                && e.get("verified").and_then(|v| v.as_bool()) == Some(true)
        }) {
            if let Some(email) = primary.get("email").and_then(|v| v.as_str()) {
                return email.to_string();
            }
        }
        if let Some(verified) = arr
            .iter()
            .find(|e| e.get("verified").and_then(|v| v.as_bool()) == Some(true))
        {
            if let Some(email) = verified.get("email").and_then(|v| v.as_str()) {
                return email.to_string();
            }
        }
    }
    if let Some(email) = user_json
        .get("email")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
    {
        return email.to_string();
    }
    let login = user_json
        .get("login")
        .and_then(|v| v.as_str())
        .unwrap_or("user");
    if let Some(id) = user_json.get("id").and_then(|v| v.as_u64()) {
        format!("{id}+{login}@users.noreply.github.com")
    } else {
        format!("{login}@users.noreply.github.com")
    }
}

fn is_network_error(stderr: &str) -> bool {
    let lower = stderr.to_ascii_lowercase();
    lower.contains("could not resolve")
        || lower.contains("failed to connect")
        || lower.contains("timed out")
        || lower.contains("network is unreachable")
        || lower.contains("couldn't connect")
}

pub async fn start_device_flow(client_id_override: Option<&str>) -> Result<DeviceFlowStart, String> {
    let client_id = client_id_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or(DEFAULT_GITHUB_CLIENT_ID)
        .ok_or_else(|| "missing_client_id: GitHub OAuth Client ID is not configured.".to_string())?;

    let body = format!("client_id={client_id}&scope=repo%20read%3Auser%20user%3Aemail");
    let (code, stdout, stderr) = run_headless_command(
        "curl",
        &[
            "-fsSL",
            "--connect-timeout",
            "8",
            "-X",
            "POST",
            "-H",
            "Accept: application/json",
            "-H",
            "User-Agent: GitAlpha",
            "-d",
            &body,
            "https://github.com/login/device/code",
        ],
        &[],
    )
    .await?;

    if code != 0 {
        if is_network_error(&stderr) {
            return Err("offline: Unable to reach GitHub. Check your internet connection.".to_string());
        }
        return Err(format!("GitHub request failed: {}", stderr.trim()));
    }

    parse_device_code_response(&stdout)
}

async fn fetch_github_profile(token: &str, auth_mode: &str) -> Result<GitHubProfile, String> {
    let auth_header = format!("Authorization: Bearer {token}");
    let (code, user_raw, stderr) = run_headless_command(
        "curl",
        &[
            "-fsSL",
            "--connect-timeout",
            "8",
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            "User-Agent: GitAlpha",
            "-H",
            &auth_header,
            "https://api.github.com/user",
        ],
        &[],
    )
    .await?;

    if code != 0 {
        if is_network_error(&stderr) {
            return Err("offline: Unable to reach GitHub API.".to_string());
        }
        return Err("Invalid or unauthorized GitHub token.".to_string());
    }

    let user_json: Value =
        serde_json::from_str(&user_raw).map_err(|e| format!("Invalid GitHub user JSON: {e}"))?;
    let login = user_json
        .get("login")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "GitHub response missing login.".to_string())?
        .to_string();
    let name = user_json
        .get("name")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&login)
        .to_string();
    let avatar_url = user_json
        .get("avatar_url")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let emails_json = match run_headless_command(
        "curl",
        &[
            "-fsSL",
            "--connect-timeout",
            "6",
            "-H",
            "Accept: application/vnd.github+json",
            "-H",
            "User-Agent: GitAlpha",
            "-H",
            &auth_header,
            "https://api.github.com/user/emails",
        ],
        &[],
    )
    .await
    {
        Ok((0, emails_raw, _)) => serde_json::from_str::<Value>(&emails_raw).ok(),
        _ => None,
    };

    let email = resolve_best_github_email(&user_json, emails_json.as_ref());

    Ok(GitHubProfile {
        login,
        name,
        email,
        avatar_url,
        auth_mode: auth_mode.to_string(),
    })
}

pub async fn poll_device_flow(
    state_dir: &Path,
    device_code: &str,
    client_id_override: Option<&str>,
) -> DeviceFlowPollResponse {
    let client_id = match client_id_override
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or(DEFAULT_GITHUB_CLIENT_ID)
    {
        Some(id) => id,
        None => {
            return DeviceFlowPollResponse {
                status: "error".to_string(),
                interval: None,
                profile: None,
                message: Some("GitHub OAuth Client ID is not configured.".to_string()),
            };
        }
    };

    let body = format!(
        "client_id={client_id}&device_code={device_code}&grant_type=urn:ietf:params:oauth:grant-type:device_code"
    );
    let Ok((code, stdout, stderr)) = run_headless_command(
        "curl",
        &[
            "-fsSL",
            "--connect-timeout",
            "8",
            "-X",
            "POST",
            "-H",
            "Accept: application/json",
            "-H",
            "User-Agent: GitAlpha",
            "-d",
            &body,
            "https://github.com/login/oauth/access_token",
        ],
        &[],
    )
    .await
    else {
        return DeviceFlowPollResponse {
            status: "offline".to_string(),
            interval: None,
            profile: None,
            message: Some("Failed to run network check.".to_string()),
        };
    };

    if code != 0 {
        return DeviceFlowPollResponse {
            status: if is_network_error(&stderr) {
                "offline".to_string()
            } else {
                "error".to_string()
            },
            interval: None,
            profile: None,
            message: Some(stderr.trim().to_string()),
        };
    }

    match parse_token_poll_response(&stdout) {
        TokenPollOutcome::Authorized(token) => match fetch_github_profile(&token, "oauth").await {
            Ok(profile) => {
                if let Err(e) = store_token(state_dir, &token) {
                    return DeviceFlowPollResponse {
                        status: "error".to_string(),
                        interval: None,
                        profile: None,
                        message: Some(e),
                    };
                }
                let mut persisted = load_onboarding_state(state_dir);
                persisted.auth_mode = "oauth".to_string();
                persisted.profile = Some(profile.clone());
                save_onboarding_state(state_dir, &persisted);
                DeviceFlowPollResponse {
                    status: "authorized".to_string(),
                    interval: None,
                    profile: Some(profile),
                    message: None,
                }
            }
            Err(e) => DeviceFlowPollResponse {
                status: if e.starts_with("offline:") {
                    "offline".to_string()
                } else {
                    "error".to_string()
                },
                interval: None,
                profile: None,
                message: Some(e),
            },
        },
        TokenPollOutcome::Pending => DeviceFlowPollResponse {
            status: "pending".to_string(),
            interval: None,
            profile: None,
            message: None,
        },
        TokenPollOutcome::SlowDown(interval) => DeviceFlowPollResponse {
            status: "slow_down".to_string(),
            interval,
            profile: None,
            message: None,
        },
        TokenPollOutcome::Expired => DeviceFlowPollResponse {
            status: "expired".to_string(),
            interval: None,
            profile: None,
            message: Some("Authorization code expired. Please try again.".to_string()),
        },
        TokenPollOutcome::Denied => DeviceFlowPollResponse {
            status: "denied".to_string(),
            interval: None,
            profile: None,
            message: Some("Authorization was cancelled in GitHub.".to_string()),
        },
        TokenPollOutcome::Error(msg) => DeviceFlowPollResponse {
            status: "error".to_string(),
            interval: None,
            profile: None,
            message: Some(msg),
        },
    }
}

pub fn parse_git_credential_output(raw: &str) -> Option<String> {
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(pw) = trimmed.strip_prefix("password=") {
            let token = pw.trim();
            if !token.is_empty() {
                return Some(token.to_string());
            }
        }
    }
    None
}

async fn run_git_credential_fill(git_bin: &str) -> Option<String> {
    use std::process::Stdio;
    use tokio::io::AsyncWriteExt;
    use tokio::process::Command;

    let mut cmd = Command::new(git_bin);
    cmd.args(["credential", "fill"]);
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    cmd.env("GCM_INTERACTIVE", "never");
    cmd.stdin(Stdio::piped());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(super::CREATE_NO_WINDOW);

    let mut child = cmd.spawn().ok()?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(b"protocol=https\nhost=github.com\n\n").await;
        drop(stdin);
    }

    // Allow up to 10s for first-time cold start of Windows Credential Manager / Linux keyring.
    let out = tokio::time::timeout(
        std::time::Duration::from_secs(10),
        child.wait_with_output(),
    )
    .await
    .ok()?
    .ok()?;

    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    parse_git_credential_output(&stdout)
}

async fn try_detect_local_github_token() -> Option<String> {
    // 1. Try GitHub CLI (`gh auth token`) on Windows & Linux (including standard install paths).
    let mut gh_candidates = vec!["gh".to_string()];
    #[cfg(target_os = "windows")]
    {
        gh_candidates.push(r"C:\Program Files\GitHub CLI\gh.exe".to_string());
        gh_candidates.push(r"C:\Program Files (x86)\GitHub CLI\gh.exe".to_string());
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            gh_candidates.push(format!(r"{local_app_data}\Programs\GitHub CLI\gh.exe"));
        }
    }
    for gh_bin in &gh_candidates {
        if let Ok((0, stdout, _)) = run_headless_command(gh_bin, &["auth", "token"], &[]).await {
            let token = stdout.trim();
            if !token.is_empty() {
                return Some(token.to_string());
            }
        }
    }

    // 2. Try Git Credential Manager / libsecret / store (`git credential fill`) non-interactively.
    let git_bin = super::git_env::check_git_environment()
        .await
        .executable_path
        .unwrap_or_else(|| "git".to_string());

    if let Some(token) = run_git_credential_fill(&git_bin).await {
        return Some(token);
    }

    // Cold-start safety: retry once briefly in case credential helper just initialized.
    tokio::time::sleep(std::time::Duration::from_millis(350)).await;
    run_git_credential_fill(&git_bin).await
}

pub async fn auto_connect_local(state_dir: &Path) -> Result<Option<GitHubProfile>, String> {
    let Some(token) = try_detect_local_github_token().await else {
        return Ok(None);
    };

    match fetch_github_profile(&token, "local-auto").await {
        Ok(profile) => {
            store_token(state_dir, &token)?;
            let mut persisted = load_onboarding_state(state_dir);
            persisted.auth_mode = "local-auto".to_string();
            persisted.profile = Some(profile.clone());
            save_onboarding_state(state_dir, &persisted);
            Ok(Some(profile))
        }
        Err(e) if e.starts_with("offline:") => Err(e),
        Err(_) => Ok(None),
    }
}

pub async fn login_with_pat(state_dir: &Path, token: &str) -> Result<GitHubProfile, String> {
    let clean = token.trim();
    if clean.is_empty() {
        return Err("Please enter a GitHub Personal Access Token.".to_string());
    }
    let profile = fetch_github_profile(clean, "pat").await?;
    store_token(state_dir, clean)?;
    let mut persisted = load_onboarding_state(state_dir);
    persisted.auth_mode = "pat".to_string();
    persisted.profile = Some(profile.clone());
    save_onboarding_state(state_dir, &persisted);
    Ok(profile)
}

pub fn continue_offline(state_dir: &Path) -> AuthStatusResponse {
    let mut persisted = load_onboarding_state(state_dir);
    if persisted.auth_mode.is_empty() || persisted.auth_mode == "none" {
        persisted.auth_mode = "offline".to_string();
    }
    persisted.onboarding_completed = true;
    save_onboarding_state(state_dir, &persisted);
    build_auth_status(state_dir)
}

pub fn complete_onboarding(state_dir: &Path) -> AuthStatusResponse {
    let mut persisted = load_onboarding_state(state_dir);
    persisted.onboarding_completed = true;
    save_onboarding_state(state_dir, &persisted);
    build_auth_status(state_dir)
}

pub fn logout(state_dir: &Path) -> AuthStatusResponse {
    clear_token(state_dir);
    let persisted = PersistedOnboardingState {
        onboarding_completed: false,
        auth_mode: "none".to_string(),
        profile: None,
    };
    save_onboarding_state(state_dir, &persisted);
    build_auth_status(state_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_device_flow_start_and_poll_outcomes() {
        let start = parse_device_code_response(
            r#"{"device_code":"dc_123","user_code":"ABCD-1234","verification_uri":"https://github.com/login/device","expires_in":900,"interval":5}"#,
        )
        .unwrap();
        assert_eq!(start.user_code, "ABCD-1234");
        assert_eq!(start.interval, 5);

        assert_eq!(
            parse_token_poll_response(r#"{"error":"authorization_pending"}"#),
            TokenPollOutcome::Pending
        );
        assert_eq!(
            parse_token_poll_response(r#"{"error":"slow_down","interval":10}"#),
            TokenPollOutcome::SlowDown(Some(10))
        );
        assert_eq!(
            parse_token_poll_response(r#"{"error":"expired_token"}"#),
            TokenPollOutcome::Expired
        );
        assert_eq!(
            parse_token_poll_response(r#"{"error":"access_denied"}"#),
            TokenPollOutcome::Denied
        );
        assert_eq!(
            parse_token_poll_response(r#"{"access_token":"gho_secret123","token_type":"bearer"}"#),
            TokenPollOutcome::Authorized("gho_secret123".to_string())
        );
    }

    #[test]
    fn resolves_primary_or_noreply_github_email() {
        let user = json!({ "id": 42, "login": "octocat", "email": null });
        let emails = json!([
            { "email": "alt@example.com", "primary": false, "verified": true },
            { "email": "main@example.com", "primary": true, "verified": true }
        ]);
        assert_eq!(resolve_best_github_email(&user, Some(&emails)), "main@example.com");
        assert_eq!(
            resolve_best_github_email(&user, None),
            "42+octocat@users.noreply.github.com"
        );
    }

    #[test]
    fn persists_token_and_offline_auth_status_locally() {
        let dir = std::env::temp_dir().join("gitalpha_test_auth_store");
        let _ = std::fs::remove_dir_all(&dir);

        assert!(!build_auth_status(&dir).authenticated);

        store_token(&dir, "gho_test_token").unwrap();
        assert_eq!(load_token(&dir), Some("gho_test_token".to_string()));

        let status = continue_offline(&dir);
        assert!(status.onboarding_completed);
        assert_eq!(status.auth_mode, "offline");

        let logged_out = logout(&dir);
        assert!(!logged_out.authenticated);
        assert!(!logged_out.has_token);
        assert_eq!(load_token(&dir), None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_git_credential_fill_password() {
        let sample = "protocol=https\r\nhost=github.com\r\nusername=octocat\r\npassword=  gho_abc123  \r\n";
        assert_eq!(
            parse_git_credential_output(sample),
            Some("gho_abc123".to_string())
        );
        assert_eq!(
            parse_git_credential_output("protocol=https\nhost=github.com\npassword=\n"),
            None
        );
        assert_eq!(parse_git_credential_output(""), None);
    }

    #[test]
    fn handles_malformed_github_responses_and_corrupt_state() {
        assert!(parse_device_code_response("<html>502 Bad Gateway</html>").is_err());
        assert!(parse_device_code_response(r#"{"error":"bad_verification_code","error_description":"Invalid client"}"#).is_err());
        assert!(matches!(
            parse_token_poll_response("not-json"),
            TokenPollOutcome::Error(_)
        ));

        let user = json!({ "id": 99, "login": "dev", "email": "pub@example.com" });
        let emails = json!([
            { "email": "unverified@example.com", "primary": true, "verified": false },
            { "email": "verified@example.com", "primary": false, "verified": true }
        ]);
        assert_eq!(resolve_best_github_email(&user, Some(&emails)), "verified@example.com");

        let dir = std::env::temp_dir().join("gitalpha_test_corrupt_auth");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("auth-state.json"), "{corrupt-json").unwrap();
        let status = build_auth_status(&dir);
        assert!(!status.authenticated);
        assert!(!status.onboarding_completed);
        assert_eq!(status.auth_mode, "none");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
