pub mod git_config;
pub mod git_env;
pub mod github_auth;
pub mod ssh_auth;

use std::process::Stdio;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Run a command completely headlessly (no console window on Windows).
pub async fn run_headless_command(
    program: &str,
    args: &[&str],
    env_overrides: &[(&str, &str)],
) -> Result<(i32, String, String), String> {
    let mut cmd = Command::new(program);
    cmd.args(args);
    for (k, v) in env_overrides {
        cmd.env(k, v);
    }
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd
        .output()
        .await
        .map_err(|e| format!("Failed to spawn {program}: {e}"))?;

    Ok((
        out.status.code().unwrap_or(-1),
        String::from_utf8_lossy(&out.stdout).into_owned(),
        String::from_utf8_lossy(&out.stderr).into_owned(),
    ))
}

/// Run a command headlessly while streaming stdout/stderr lines to a callback.
#[allow(dead_code)]
pub async fn run_streaming_command<F>(
    program: &str,
    args: &[&str],
    mut on_line: F,
) -> Result<i32, String>
where
    F: FnMut(&str) + Send,
{
    let mut cmd = Command::new(program);
    cmd.args(args);
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn {program}: {e}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let mut out_lines = stdout.map(|s| BufReader::new(s).lines());
    let mut err_lines = stderr.map(|s| BufReader::new(s).lines());

    loop {
        tokio::select! {
            res = async {
                match out_lines.as_mut() {
                    Some(r) => r.next_line().await,
                    None => Ok(None),
                }
            }, if out_lines.is_some() => {
                match res {
                    Ok(Some(line)) => on_line(&line),
                    _ => out_lines = None,
                }
            }
            res = async {
                match err_lines.as_mut() {
                    Some(r) => r.next_line().await,
                    None => Ok(None),
                }
            }, if err_lines.is_some() => {
                match res {
                    Ok(Some(line)) => on_line(&line),
                    _ => err_lines = None,
                }
            }
            else => break,
        }
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Failed waiting for {program}: {e}"))?;
    Ok(status.code().unwrap_or(-1))
}
