# 04 — Near-Zero Idle CPU & Instant Launch Plan

This document ensures the Rust + Tauri v2 version hits **0.0–0.3% idle CPU**, **30–60MB idle RAM**, and **<600ms cold launch** without sacrificing any animation or feature.

---

## 1. Zero-CPU File Watcher (`src-tauri/src/watcher.rs`)

Mirror the exact lean target list from `electron/services/repo-watcher.cjs` using the `notify` crate:

Watch **only** these paths (non-recursive where possible):
- `.git/HEAD`
- `.git/index`
- `.git/config`
- `.git/packed-refs`
- `.git/refs/heads`
- `.git/refs/remotes`
- `.git/refs/tags`

**Never watch the whole working tree or `.git/objects/`.** Watching `.git/objects/` causes massive event storms during `fetch`, `rebase`, or `gc`.

### Event Filtering & Debouncing Rules
1. Ignore any event whose filename ends with `.lock` (e.g. `index.lock`).
2. Maintain `muted_until: Option<Instant>` — call `mute_for(1500ms)` right before GitFloat itself executes a git mutation (`checkout`, `commit`, `fetch`, etc.) so it doesn't double-refresh.
3. Debounce with a single cancellable `tokio::time::sleep(Duration::from_millis(1000))` task — coalesce bursts of ref updates into **one** `gg:response` `{ "command": "refresh" }` event.
4. When the watcher is idle, the OS kernel (`ReadDirectoryChangesW` on Windows) blocks the thread at **0.0% CPU**.
5. When switching repos or closing, drop the watcher handle immediately so zero orphaned threads remain.

---

## 2. Strict Zero-Polling Policy

- **No `setInterval` / periodic `git status` polling** anywhere in Rust or JS.
- **No background avatar/network prefetch loops** when the window is unfocused or idle.
- **No idle `requestAnimationFrame` loops:**
  - `observeOverscrollStretch()` only requests a frame inside a `wheel` event and stops immediately once settled.
  - Theme wipe (`transitionTheme()`) runs purely on CSS/ViewTransition compositor for `420ms` and cleans up its class afterward.
- **No persistent `will-change: transform`:** Only added during active overscroll (`.overscroll-stretching`), removed on settle so WebView2 doesn't keep extra GPU backing layers around.

---

## 3. Instant Launch Checklist (<600ms Cold / <30ms Warm)

1. **Lazy startup sequence:**
   - Frame 1 (`0–150ms`): Create hidden frameless window, apply saved theme (`dark`/`light`) immediately with no wipe animation.
   - Frame 2 (`150–300ms`): Show window (`visible: true` once DOM + CSS are painted) with cached/skeleton shell.
   - Background (`async` in Tokio): Run `find_git()`, validate `lastProjectPath`, start `.git/` watcher, and stream `loadRepoInfo` + `loadCommits`.
2. **Never block startup on `git fetch` or network calls.** Only read local git metadata on open.
3. **Cache `git` executable path** in `app-state.json` (revalidate lazily in background instead of scanning `PATH` every launch).
4. **Release build flags:** `opt-level = "s"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`.
5. **Single-instance reuse:** Clicking the shortcut while GitFloat is running focuses the existing window in **<30ms**.

---

## 4. Memory Budget (30–60MB Idle Target)

| Component | Target | How to Keep It Low |
| :--- | :--- | :--- |
| Rust backend process | 5–12MB | Avoid loading whole git history into RAM at once; paginate (`initialLoadCommits`) |
| WebView2 browser/renderer | 25–48MB | Existing lean vanilla JS/CSS UI, no heavy JS frameworks |
| **Total Idle RAM** | **30–60MB** | Measure in Windows Task Manager (combine GitFloat + child WebView2 processes) |

### Extra Memory Wins
- Cap in-memory commit cache per open repo to the currently loaded window.
- Clear diff payload buffers after returning them to the webview.
- Don't enable WebView2 DevTools in release builds.

---

## 5. Benchmark Protocol (Phase 2 Gate)

Measure on the same repo (e.g. 500–2,000 commits) comparing Electron vs Tauri v2 release build:

1. **Cold start time:** Process start → first interactive commit row rendered (average of 5 runs).
2. **Idle CPU:** Open repo, leave untouched for 60 seconds, record average CPU % in Task Manager / Process Explorer.
   - Pass criteria: **<= 0.3% average idle CPU**.
3. **Idle RAM:** Sum of GitFloat + child WebView2 processes after 60 seconds idle.
   - Pass criteria: **<= 60MB** (or clearly far below Electron's baseline).
4. **Scroll & animation smoothness:**
   - Scroll rapidly to top and bottom edge → verify overscroll stretch feels identical with zero frame drops.
   - Click theme toggle → verify top-to-bottom wipe completes smoothly in `420ms` with no flash.
5. **Installer size:** Verify final NSIS `.exe` size in `src-tauri/target/release/bundle/nsis/`.
   - Pass criteria: **~6–12MB**.
