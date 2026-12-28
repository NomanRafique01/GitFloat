use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::json;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;

pub struct RepoWatcher {
    inner: Mutex<WatcherInner>,
}

struct WatcherInner {
    watcher: Option<RecommendedWatcher>,
    watched_root: Option<String>,
    muted_until: Arc<Mutex<Option<Instant>>>,
    debounce_tx: Option<mpsc::UnboundedSender<()>>,
}

impl RepoWatcher {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(WatcherInner {
                watcher: None,
                watched_root: None,
                muted_until: Arc::new(Mutex::new(None)),
                debounce_tx: None,
            }),
        }
    }

    pub fn mute_for(&self, millis: u64) {
        if let Ok(inner) = self.inner.lock() {
            if let Ok(mut guard) = inner.muted_until.lock() {
                *guard = Some(Instant::now() + Duration::from_millis(millis));
            }
        }
    }

    pub fn start(&self, app: AppHandle, repo_root: &str) {
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };
        if inner.watched_root.as_deref() == Some(repo_root) && inner.watcher.is_some() {
            return;
        }

        // Stop any previous watcher before starting a new one.
        inner.watcher = None;
        inner.debounce_tx = None;
        inner.watched_root = Some(repo_root.to_string());

        let (tx, mut rx) = mpsc::unbounded_channel::<()>();
        let muted_until = inner.muted_until.clone();
        let app_clone = app.clone();

        // Single lightweight async debounce task: 0% CPU when idle.
        tauri::async_runtime::spawn(async move {
            while rx.recv().await.is_some() {
                loop {
                    tokio::select! {
                        biased;
                        msg = rx.recv() => {
                            if msg.is_none() {
                                return;
                            }
                        }
                        _ = tokio::time::sleep(Duration::from_millis(1000)) => {
                            let is_muted = muted_until
                                .lock()
                                .ok()
                                .and_then(|g| *g)
                                .map(|until| Instant::now() < until)
                                .unwrap_or(false);
                            if !is_muted {
                                let _ = app_clone.emit("gg:response", json!({ "command": "refresh" }));
                            }
                            break;
                        }
                    }
                }
            }
        });

        let tx_clone = tx.clone();
        let muted_clone = inner.muted_until.clone();
        let Ok(mut watcher) = RecommendedWatcher::new(
            move |res: Result<Event, notify::Error>| {
                let Ok(ev) = res else { return };
                let has_lock = ev.paths.iter().any(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.ends_with(".lock"))
                        .unwrap_or(false)
                });
                if has_lock {
                    return;
                }
                let is_muted = muted_clone
                    .lock()
                    .ok()
                    .and_then(|g| *g)
                    .map(|until| Instant::now() < until)
                    .unwrap_or(false);
                if !is_muted {
                    let _ = tx_clone.send(());
                }
            },
            Config::default(),
        ) else {
            return;
        };

        let git_dir = Path::new(repo_root).join(".git");
        let targets: [PathBuf; 7] = [
            git_dir.join("HEAD"),
            git_dir.join("index"),
            git_dir.join("config"),
            git_dir.join("packed-refs"),
            git_dir.join("refs").join("heads"),
            git_dir.join("refs").join("remotes"),
            git_dir.join("refs").join("tags"),
        ];

        for target in &targets {
            if target.exists() {
                let mode = if target.is_dir() {
                    RecursiveMode::Recursive
                } else {
                    RecursiveMode::NonRecursive
                };
                let _ = watcher.watch(target, mode);
            }
        }

        inner.watcher = Some(watcher);
        inner.debounce_tx = Some(tx);
    }

    pub fn stop(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.watcher = None;
            inner.debounce_tx = None;
            inner.watched_root = None;
        }
    }
}
