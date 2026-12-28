# 01 — Architecture & Project Setup (`src-tauri/`)

## Directory Structure

```text
GitFloat/
├── src/                          # Existing UI (95%+ untouched)
│   ├── index.html
│   ├── styles/
│   └── webview/
│       └── tauri-bridge.js       # NEW: replaces electron/preload.cjs
├── dist/                         # Built webview output (reused as frontendDist)
├── src-tauri/
│   ├── Cargo.toml
│   ├── build.rs
│   ├── tauri.conf.json
│   ├── capabilities/
│   │   └── default.json          # Tauri v2 minimal permission surface
│   ├── icons/                    # Converted from assets/icon.ico / icon.png
│   └── src/
│       ├── main.rs               # Entry point, single-instance, plugin registration
│       ├── lib.rs                # App builder (shared clean structure)
│       ├── window.rs             # Frameless window, theme, maximize, overlay mode
│       ├── state.rs              # AppState, repo state, bootstrap JSON, atomic writes
│       ├── config.rs             # Exact defaults matching electron/backend/config.ts
│       ├── watcher.rs            # Zero-CPU debounced .git/ watcher (notify crate)
│       ├── logger.rs             # Lightweight optional debug logger
│       ├── commands/
│       │   ├── mod.rs
│       │   ├── app.rs            # app:*, project:*, shell:*, clipboard:*, window:*
│       │   └── gg.rs             # gg_initial_state, gg_request dispatcher
│       └── git/
│           ├── mod.rs            # find_git(), command runner helper
│           ├── types.rs          # Serde mirrors of electron/backend/types.ts
│           ├── parser.rs         # Fast raw-byte parser for git log/status/refs
│           ├── loader.rs         # Read-only ops (repos, repoInfo, commits, details, diff)
│           ├── actions.rs        # Write ops (checkout, branch, tag, stash, merge, rebase...)
│           └── askpass.rs        # Localhost credential helper callback
└── temp_memory/                  # Migration docs
```

---

## `Cargo.toml` (Minimal, Fast, Low-Memory)

Only add crates that directly earn their keep:

```toml
[package]
name = "gitfloat"
version = "0.1.0"
edition = "2021"

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = ["tray-icon"] }
tauri-plugin-dialog = "2"
tauri-plugin-clipboard-manager = "2"
tauri-plugin-opener = "2"
tauri-plugin-single-instance = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["rt-multi-thread", "process", "sync", "time", "net", "io-util"] }
notify = "6"
dirs = "5"
url = "2"

[profile.release]
opt-level = "s"        # Small binary, fast cache locality
lto = true             # Cross-crate dead code elimination
codegen-units = 1      # Max optimization
panic = "abort"        # Smaller binary, faster unwinding removal
strip = true           # Strip debug symbols
```

### Why These Choices Keep Overhead Low
- **No `git2` / OpenSSL / libssh2 bloat** — system `git` handles SSH, HTTPS credentials, GPG, and hooks automatically.
- **No heavy web server or embedded DB** — state is small JSON files saved atomically.
- **`tokio` with only needed features** — fast compile and small runtime footprint.
- **Release profile** keeps the final `.exe` tiny (~4–8MB before NSIS compression).

---

## `tauri.conf.json` Highlights

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "GitFloat",
  "version": "0.1.0",
  "identifier": "com.gitfloat.app",
  "build": {
    "beforeBuildCommand": "npm run build:webview",
    "frontendDist": "../dist"
  },
  "app": {
    "windows": [
      {
        "label": "main",
        "title": "GitFloat",
        "width": 1200,
        "height": 780,
        "minWidth": 720,
        "minHeight": 480,
        "decorations": false,
        "transparent": true,
        "shadow": true,
        "center": true,
        "visible": false
      }
    ],
    "security": {
      "csp": "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self';"
    }
  },
  "bundle": {
    "active": true,
    "targets": ["nsis"],
    "icon": [
      "icons/icon.ico",
      "icons/icon.png"
    ],
    "windows": {
      "webviewInstallMode": {
        "type": "downloadBootstrapper",
        "silent": true
      },
      "nsis": {
        "installMode": "currentUser",
        "installerIcon": "icons/icon.ico",
        "headerImage": null
      }
    }
  }
}
```

### Instant Perceived Launch Trick
- Start the window with `"visible": false` so there is **zero white flash** on launch.
- Call `window.show()` immediately after initial theme attribute + first paint (via a `window_ready` command or right after `DOMContentLoaded` in `shell.js`).
- Combine with `tauri-plugin-single-instance`: launching GitFloat when already open focuses the existing window in **<30ms**.

---

## Frameless Window & Overlay Mode (`window.rs`)

Match `electron/main.cjs` behavior:
- **Minimize / Toggle Maximize / Close:** Native Tauri `Window` APIs.
- **Maximized change event:** Listen to `WindowEvent::Resized` and emit `window:maximized-changed` only when the `is_maximized()` boolean actually changes (avoids spamming the webview during drag-resize).
- **Theme sync (`window:set-theme`):** Set WebView2 window theme (`window.set_theme(Some(Theme::Dark | Theme::Light))`) so native window shadows/scrollbars match immediately.
- **Overlay mode (`window:toggle-overlay`):**
  - `window.set_always_on_top(enabled)`
  - `window.set_ignore_cursor_events(ignore)` for click-through toggle
  - Keep window decorations off and background transparent when overlay mode is active.

---

## Minimal Security Capabilities (`capabilities/default.json`)

Only grant the exact permissions needed by GitFloat:
- `core:default`
- `core:window:allow-minimize`
- `core:window:allow-toggle-maximize`
- `core:window:allow-close`
- `core:window:allow-start-dragging`
- `dialog:allow-open`
- `dialog:allow-save`
- `dialog:allow-message`
- `clipboard-manager:allow-write-text`

No broad shell-execute permission exposed to JS — all `git` and terminal spawning stays strictly inside validated Rust commands.
