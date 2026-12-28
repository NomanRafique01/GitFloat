# 05 — Testing, Parity Checklist & Release

## Side-by-Side Parity Matrix (Electron vs Tauri v2)

Keep `electron/` intact until **every** item below passes on the Tauri v2 release build:

### UI & Animations
- [ ] Frameless window renders identically (topbar, toolbar, graph, statusbar, borders, shadows)
- [ ] Minimize, maximize/restore, close, and window drag-region work identically
- [ ] Light and dark themes match pixel-for-pixel (including scrollbar colors and badges)
- [ ] **Top-to-bottom theme wipe** runs cleanly in `420ms` from `#theme-toggle` with no flash on startup
- [ ] **Rapid double-click on theme toggle** finishes cleanly without getting stuck
- [ ] **Overscroll stretch** at top and bottom of git graph feels identical (smooth spring back, aligned SVG + badges + rows)
- [ ] Bottom stretch does **not** interfere with `loadMoreCommits()` when more history is available
- [ ] `prefers-reduced-motion: reduce` disables both animations cleanly
- [ ] Overlay mode (always-on-top, click-through) matches Electron

### Git Read Operations
- [ ] Detect `git` on `PATH` and handle missing `git` gracefully
- [ ] Open repository via folder picker and restore `lastProjectPath` on launch
- [ ] Reject non-Git folders with clean error dialog
- [ ] Load commit graph, lanes, colors, branch/tag/HEAD badges, stash rows
- [ ] Load more commits on scroll near bottom
- [ ] Expand commit details view and view file diffs
- [ ] Compare two commits and view tag details
- [ ] Find widget searches commits/hashes/authors correctly

### Git Write Operations
- [ ] Create, rename, checkout, delete branch (normal & force)
- [ ] Checkout commit (detached HEAD)
- [ ] Add, delete, push tag
- [ ] Push, apply, pop, drop stash, branch from stash
- [ ] Cherry-pick, revert, reset (soft/mixed/hard), drop commit
- [ ] Merge and rebase
- [ ] Fetch, pull, push, fetch into local branch, delete remote branch
- [ ] Add, edit, delete, prune remote
- [ ] Create archive (`.zip` / `.tar`) via native save dialog
- [ ] Clean untracked files
- [ ] Edit/delete user details
- [ ] Askpass credential dialog works for HTTPS auth

### System & Watcher
- [ ] External `git` changes in terminal trigger automatic debounced refresh (`~1s`)
- [ ] `.lock` files do not trigger noisy refreshes
- [ ] Open project folder in Explorer works
- [ ] Open native terminal in repo root works
- [ ] Open external URL strictly allows `http:`/`https:` only
- [ ] Copy hash/text/file path to clipboard works
- [ ] Single-instance focus reuses existing running window

### Performance Gate
- [ ] Cold launch < 600ms
- [ ] Warm focus < 30ms
- [ ] Idle CPU 0.0–0.3% (measured over 60s)
- [ ] Idle RAM 30–60MB
- [ ] Release NSIS installer ~6–12MB

---

## Packaging & Release Commands (Windows)

```powershell
# 1. Build webview assets (same frontend)
npm run build:webview

# 2. Verify Rust compiles cleanly
cd src-tauri
cargo check

# 3. Build optimized Tauri v2 release + NSIS installer
npx @tauri-apps/cli build
```

Output installer location:
`src-tauri/target/release/bundle/nsis/GitFloat_0.1.0_x64-setup.exe`

---

## Retiring Electron (Only After All Checks Pass)

1. Tag the final Electron-working commit in git (e.g. `git tag electron-final`).
2. Delete `electron/` (and optionally migrate `electron/cli/` to a standalone Rust binary later).
3. Remove `electron`, `electron-builder`, and Electron-specific scripts from `package.json`.
4. Update `docs/release-checklist.md` to use `tauri build`.
5. Keep `src/` and `tools/copy-webview.cjs` as the clean frontend build pipeline.
