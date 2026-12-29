use serde_json::json;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

pub struct AskpassState {
    pending: Mutex<HashMap<u64, oneshot::Sender<String>>>,
    next_id: Mutex<u64>,
}

impl AskpassState {
    pub fn new() -> Self {
        Self {
            pending: Mutex::new(HashMap::new()),
            next_id: Mutex::new(1),
        }
    }

    pub fn respond(&self, id: u64, value: String) {
        if let Ok(mut guard) = self.pending.lock() {
            if let Some(tx) = guard.remove(&id) {
                let _ = tx.send(value);
            }
        }
    }

    fn register(&self) -> (u64, oneshot::Receiver<String>) {
        let (tx, rx) = oneshot::channel();
        let id = self
            .next_id
            .lock()
            .map(|mut g| {
                let cur = *g;
                *g += 1;
                cur
            })
            .unwrap_or(1);
        if let Ok(mut guard) = self.pending.lock() {
            guard.insert(id, tx);
        }
        (id, rx)
    }
}

pub struct AskpassGuard {
    script_path: Option<PathBuf>,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

impl AskpassGuard {
    pub fn script_path(&self) -> Option<&PathBuf> {
        self.script_path.as_ref()
    }
}

impl Drop for AskpassGuard {
    fn drop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if let Some(ref p) = self.script_path {
            let _ = std::fs::remove_file(p);
        }
    }
}

pub async fn start_askpass_session(app: AppHandle) -> Option<AskpassGuard> {
    let exe = std::env::current_exe().ok()?;
    let listener = TcpListener::bind("127.0.0.1:0").await.ok()?;
    let port = listener.local_addr().ok()?.port();

    #[cfg(target_os = "windows")]
    let script_path = {
        let p = std::env::temp_dir().join(format!("gitalpha-askpass-{port}.cmd"));
        let body = format!("@echo off\r\n\"{}\" --askpass-client {port} %*\r\n", exe.display());
        std::fs::write(&p, body).ok()?;
        p
    };

    #[cfg(not(target_os = "windows"))]
    let script_path = {
        use std::os::unix::fs::PermissionsExt;
        let p = std::env::temp_dir().join(format!("gitalpha-askpass-{port}.sh"));
        let body = format!("#!/bin/sh\nexec \"{}\" --askpass-client {port} \"$@\"\n", exe.display());
        std::fs::write(&p, body).ok()?;
        let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o700));
        p
    };

    let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();

    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut shutdown_rx => break,
                accepted = listener.accept() => {
                    let Ok((mut stream, _)) = accepted else { break };
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let (reader, mut writer) = stream.split();
                        let mut buf_reader = BufReader::new(reader);
                        let mut prompt = String::new();
                        let _ = buf_reader.read_line(&mut prompt).await;
                        let prompt = prompt.trim().to_string();

                        let prompt_lower = prompt.to_lowercase();
                        if prompt_lower.contains("github.com") {
                            let runtime = app_clone.state::<crate::state::AppRuntime>();
                            if let Some(token) = crate::setup::github_auth::load_token(&runtime.state_dir) {
                                let auto_answer = if prompt_lower.contains("username") {
                                    "x-access-token".to_string()
                                } else {
                                    token
                                };
                                let _ = writer.write_all(auto_answer.as_bytes()).await;
                                let _ = writer.shutdown().await;
                                return;
                            }
                        }

                        let state = app_clone.state::<AskpassState>();
                        let (id, rx) = state.register();
                        let is_password = prompt_lower.contains("password");

                        let _ = app_clone.emit("git:askpass", json!({
                            "id": id,
                            "prompt": prompt,
                            "isPassword": is_password
                        }));

                        let answer = tokio::time::timeout(
                            std::time::Duration::from_secs(120),
                            rx
                        ).await.ok().and_then(|r| r.ok()).unwrap_or_default();

                        let _ = writer.write_all(answer.as_bytes()).await;
                        let _ = writer.shutdown().await;
                    });
                }
            }
        }
    });

    Some(AskpassGuard {
        script_path: Some(script_path),
        shutdown_tx: Some(shutdown_tx),
    })
}
