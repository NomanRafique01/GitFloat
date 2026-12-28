# GitFloat → Rust + Tauri v2 Migration (Master Plan)

> **Location:** `temp_memory/00_MASTER_TAURI_RUST_MIGRATION.md`
> **Goal:** Replace Electron with **Rust + Tauri v2** while preserving **100% of GitFloat's UI, animations, and behavior**, achieving **instant launch (<600ms cold / <30ms warm overlay)**, **low RAM (~30–60MB idle)**, **near-zero CPU (0.0–0.3% idle)**, and a **~6–12MB Windows installer**.

---

## Non-Negotiable Requirements

1. **Same UI as-is:** Reuse `src/` (`index.html`, `src/styles/*.css`, `src/webview/*`) without rewriting it in React/Svelte/etc.
2. **Same Animations & Feel:**
   - Git graph **overscroll stretch** (`observeOverscrollStretch()` in `src/webview/main.ts`, `.overscroll-stretching` / `.overscroll-settling` in `src/styles/graph-theme.css`).
   - **Top-to-bottom theme wipe** (`transitionTheme()` in `src/webview/shell.js`, `html.theme-wiping::view-transition-*` in `src/styles/base.css`).
   - Windows WebView2 is Chromium-based, so both work identically with zero visual changes.
3. **Same Working / Parity:** Every command currently routed through `electron/preload.cjs`, `electron/ipc/handlers.cjs`, `electron/gg-ipc.cjs`, and `electron/backend/view-controller.ts` must keep identical request/response shapes.
4. **Near-Zero Idle CPU:** Strictly event-driven architecture. Zero `setInterval` git polling. OS-native file watching (`notify`) only on key `.git/` metadata paths.
5. **Instant Launch & Low RAM:** No Node.js runtime, no bundled Chromium, release binary optimized with LTO + strip + single-instance window reuse.
6. **Zero Electron at Completion:** Keep `electron/` untouched only as a reference during migration; delete it only after Phase 4 parity checks pass.

---

## Implementation Documents Index

| File | Purpose |
| :--- | :--- |
| [00_MASTER_TAURI_RUST_MIGRATION.md](./00_MASTER_TAURI_RUST_MIGRATION.md) | Master roadmap, file mapping, targets, and phase gates (this file) |
| [01_ARCHITECTURE_AND_PROJECT_SETUP.md](./01_ARCHITECTURE_AND_PROJECT_SETUP.md) | `src-tauri/` layout, `Cargo.toml`, release optimizations, `tauri.conf.json`, frameless window & overlay mode |
| [02_FRONTEND_BRIDGE_AND_ANIMATIONS.md](./02_FRONTEND_BRIDGE_AND_ANIMATIONS.md) | Complete `window.gitfloat` + `gg:*` Tauri bridge spec and animation preservation checklist |
| [03_RUST_BACKEND_GIT_ENGINE_AND_IPC.md](./03_RUST_BACKEND_GIT_ENGINE_AND_IPC.md) | Full `view-controller.ts` command inventory, async `git` CLI runner, state persistence, askpass |
| [04_NEAR_ZERO_CPU_AND_INSTANT_LAUNCH.md](./04_NEAR_ZERO_CPU_AND_INSTANT_LAUNCH.md) | Performance budgets, debounced `.git/` watcher, zero-polling rules, benchmark plan |
| [05_TESTING_PARITY_AND_RELEASE.md](./05_TESTING_PARITY_AND_RELEASE.md) | Electron vs Tauri parity matrix, NSIS packaging, retiring `electron/` |

---

## Target Performance Budget

| Metric | Electron (Baseline) | Tauri v2 + Rust (Target) |
| :--- | :--- | :--- |
| Installer size (Windows x64) | ~100MB+ | **6–12MB** (WebView2 Evergreen) |
| Idle RAM (single repo loaded) | ~150–300MB | **30–60MB** |
| Idle CPU (no user interaction) | ~0.5–2% | **0.0–0.3%** |
| Cold launch to visible window | ~1.5–3.0s | **300–600ms** |
| Warm reopen (overlay / single instance) | ~200–500ms | **<30ms** |
| Git graph load (1,000 commits) | Fast | **<= Electron** (async Rust parsing) |

---

## Electron → Rust File Mapping

| Current File (`electron/`) | Lines | New Location (`src-tauri/src/` or `src/`) | Notes |
| :--- | :---: | :--- | :--- |
| `electron/main.cjs` | 461 | `src-tauri/src/main.rs` + `window.rs` | Frameless window, theme, overlay, maximize events |
| `electron/preload.cjs` | 58 | `src/webview/tauri-bridge.js` | Thin adapter mapping `window.gitfloat` → Tauri v2 IPC |
| `electron/ipc/handlers.cjs` | 111 | `src-tauri/src/commands/app.rs` | Dialogs, clipboard, terminal, external URL |
| `electron/gg-ipc.cjs` | 146 | `src-tauri/src/commands/gg.rs` | `gg_initial_state`, `gg_request`, `gg:response` event |
| `electron/services/repo-watcher.cjs` | 55 | `src-tauri/src/watcher.rs` | `notify` crate watching exact `.git/` metadata paths |
| `electron/services/app-state.cjs` | 48 | `src-tauri/src/state.rs` | Persistent JSON state in `%APPDATA%/GitFloat` |
| `electron/services/repo-session-store.cjs` | 66 | `src-tauri/src/state.rs` | Per-repo state & commit window cursor |
| `electron/backend/bootstrap.ts` | 270 | `src-tauri/src/state.rs` | Initial state builder for webview |
| `electron/backend/config.ts` | 590 | `src-tauri/src/config.rs` | Exact config defaults & overrides |
| `electron/backend/types.ts` | 1,260 | `src-tauri/src/git/types.rs` | Serde structs mirroring exact JSON field names |
| `electron/backend/view-controller.ts` | 527 | `src-tauri/src/commands/gg.rs` | Command dispatcher (`loadRepos`, `loadCommits`, etc.) |
| `electron/backend/dataSource.ts` | 1,845 | `src-tauri/src/git/loader.rs`, `actions.rs`, `diff.rs` | Async `tokio::process::Command` running system `git` |
| `electron/backend/askpassManager.ts` | 109 | `src-tauri/src/git/askpass.rs` | Localhost callback for Git credential prompts |
| `electron/backend/utils.ts` | 291 | `src-tauri/src/git/mod.rs` | `find_git()`, version check, path helpers |
| `electron/backend/logger.ts` | 30 | `src-tauri/src/logger.rs` | Lightweight tracing/log file (debug only) |
| `electron/cli/*` | ~2,081 | Optional Phase 5 | Keep separate; do not block desktop migration |

---

## Phased Roadmap

### Phase 1 — Tauri Shell & Bridge (2–3 days)
- Initialize `src-tauri/` (Tauri v2) pointing `frontendDist` to existing built webview assets.
- Implement frameless window, minimize/maximize/close, theme sync, single-instance plugin.
- Add `src/webview/tauri-bridge.js` implementing the exact `window.gitfloat` contract.
- **Gate:** App opens in <600ms showing exact GitFloat UI; theme wipe and window controls work smoothly.

### Phase 2 — Read-Only Git Graph Engine (4–5 days)
- Implement `find_git()`, `state.rs`, `config.rs`, and `git/loader.rs`.
- Port `loadRepos`, `loadRepoInfo`, `loadCommits`, `loadConfig`, `commitDetails`, `compareCommits`, `tagDetails`.
- Verify commit graph SVG, badges, table layout, and **overscroll stretch animation** match Electron pixel-for-pixel.
- **Gate:** Benchmark RAM (30–60MB), idle CPU (0.0–0.3%), and cold launch (<600ms) on a real repo.

### Phase 3 — Write Actions & Zero-CPU Watcher (5–7 days)
- Port all mutation commands (checkout, branch/tag CRUD, merge, rebase, cherry-pick, revert, reset, drop, stash, remotes, fetch/pull/push, archive, clean).
- Port `watcher.rs` using `notify` with `.lock` filtering, `mute_for()`, and `1000ms` debounce.
- Wire `shell:open-path`, `shell:open-terminal`, `shell:open-external` (HTTPS/HTTP sanitized), `clipboard:write`, native save/open dialogs.
- **Gate:** Every graph action updates the UI reliably with zero polling loops.

### Phase 4 — Askpass, Overlay Mode & Release (3–5 days)
- Port `askpass.rs` credential flow and `overlay` mode (`set_ignore_cursor_events`, always-on-top, wheel forwarding if used on Windows).
- Configure NSIS installer (`tauri.conf.json`) and release `Cargo.toml` flags.
- Run full side-by-side parity matrix against Electron.
- **Gate:** Installer ~6–12MB, all parity checks pass, ready to remove `electron/` and Electron deps from `package.json`.

---

## Core Architectural Rules

1. **System `git` CLI over `libgit2`:** Reuses user's SSH agent, GPG signing, Git Credential Manager, hooks, and `.gitconfig` automatically.
2. **Never break JSON field names:** Frontend (`src/webview/main.ts`, `graph.ts`, etc.) expects the exact TypeScript shapes from `electron/backend/types.ts`. Match them with `#[serde(rename_all = "camelCase")]` or explicit `#[serde(rename = "...")]`.
3. **Never touch `src/styles/*` unless required for WebView2 compatibility.**
4. **Never add background timers.** All refreshes are triggered by user actions or debounced OS file-watcher events.
