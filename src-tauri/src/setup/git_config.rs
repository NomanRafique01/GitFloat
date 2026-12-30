use super::git_env::check_git_environment;
use super::run_headless_command;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitConfigStatus {
    pub configured: bool,
    pub user_name: String,
    pub user_email: String,
    pub default_branch: String,
    pub suggested_name: String,
}

async fn resolve_git_bin() -> String {
    let check = check_git_environment().await;
    check.executable_path.unwrap_or_else(|| "git".to_string())
}

async fn read_global_key(key: &str, config_override: Option<&Path>) -> String {
    let env_storage: Vec<(&str, String)> = match config_override {
        Some(p) => vec![("GIT_CONFIG_GLOBAL", p.to_string_lossy().to_string())],
        None => Vec::new(),
    };
    let env_refs: Vec<(&str, &str)> = env_storage.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let git_bin = resolve_git_bin().await;
    match run_headless_command(&git_bin, &["config", "--global", "--get", key], &env_refs).await {
        Ok((0, stdout, _)) => stdout.trim().to_string(),
        _ => String::new(),
    }
}

async fn write_global_key(key: &str, value: &str, config_override: Option<&Path>) -> Result<(), String> {
    let env_storage: Vec<(&str, String)> = match config_override {
        Some(p) => vec![("GIT_CONFIG_GLOBAL", p.to_string_lossy().to_string())],
        None => Vec::new(),
    };
    let env_refs: Vec<(&str, &str)> = env_storage.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let git_bin = resolve_git_bin().await;
    let (code, _, stderr) =
        run_headless_command(&git_bin, &["config", "--global", key, value], &env_refs).await?;
    if code == 0 {
        Ok(())
    } else {
        Err(format!("Failed to set git config {key}: {}", stderr.trim()))
    }
}

pub async fn check_git_config(config_override: Option<&Path>) -> GitConfigStatus {
    let user_name = read_global_key("user.name", config_override).await;
    let user_email = read_global_key("user.email", config_override).await;
    let default_branch = read_global_key("init.defaultBranch", config_override).await;

    let suggested_name = if !user_name.is_empty() {
        user_name.clone()
    } else {
        std::env::var("USERNAME")
            .or_else(|_| std::env::var("USER"))
            .unwrap_or_default()
    };

    GitConfigStatus {
        configured: !user_name.is_empty() && !user_email.is_empty(),
        user_name,
        user_email,
        default_branch: if default_branch.is_empty() {
            "main".to_string()
        } else {
            default_branch
        },
        suggested_name,
    }
}

pub async fn save_git_config(
    user_name: &str,
    user_email: &str,
    default_branch: Option<&str>,
    config_override: Option<&Path>,
) -> Result<GitConfigStatus, String> {
    let name = user_name.trim();
    let email = user_email.trim();
    if name.is_empty() {
        return Err("Git user.name cannot be empty.".to_string());
    }
    if email.is_empty() || !email.contains('@') {
        return Err("Please enter a valid email address for Git user.email.".to_string());
    }

    let branch = default_branch
        .map(str::trim)
        .filter(|b| !b.is_empty())
        .unwrap_or("main");

    write_global_key("user.name", name, config_override).await?;
    write_global_key("user.email", email, config_override).await?;
    write_global_key("init.defaultBranch", branch, config_override).await?;

    Ok(check_git_config(config_override).await)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reads_and_writes_isolated_git_config() {
        let cfg_path = std::env::temp_dir().join("gitalpha_test_gitconfig");
        let _ = std::fs::remove_file(&cfg_path);

        let initial = check_git_config(Some(&cfg_path)).await;
        assert!(!initial.configured);
        assert_eq!(initial.user_name, "");
        assert_eq!(initial.user_email, "");

        let invalid = save_git_config("Alice", "invalid-email", None, Some(&cfg_path)).await;
        assert!(invalid.is_err());

        let saved = save_git_config("Alice Dev", "alice@example.com", Some("main"), Some(&cfg_path))
            .await
            .expect("save_git_config should succeed");

        assert!(saved.configured);
        assert_eq!(saved.user_name, "Alice Dev");
        assert_eq!(saved.user_email, "alice@example.com");
        assert_eq!(saved.default_branch, "main");

        let _ = std::fs::remove_file(&cfg_path);
    }
}
