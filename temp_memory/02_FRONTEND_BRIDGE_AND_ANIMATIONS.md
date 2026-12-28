# 02 — Frontend Bridge & Animation Parity

## Core Rule

**Do NOT rewrite `src/`.** Keep:
- `src/index.html`
- `src/styles/*.css` (including `graph-theme.css`, `toolbar.css`, `base.css`, `tokens.css`)
- `src/webview/main.ts`, `graph.ts`, `badgeLayout.ts`, `contextMenu.ts`, `dialog.ts`, `dropdown.ts`, `findWidget.ts`, `settingsWidget.ts`, `shell.js`, `bootstrap.js`

Only add **one small adapter file**: `src/webview/tauri-bridge.js`, loaded **before** `bootstrap.js` and `shell.js` in `src/index.html`.

---

## Complete `window.gitfloat` Contract (Exact Mirror of `electron/preload.cjs`)

Every method currently exposed by `electron/preload.cjs` maps 1:1 to Tauri v2:

| `window.gitfloat` Method | Electron Channel | Tauri v2 Command / Event |
| :--- | :--- | :--- |
| `getState()` | `ipcRenderer.invoke('app:get-state')` | `invoke('app_get_state')` |
| `getGitStatus()` | `ipcRenderer.invoke('app:get-git-status')` | `invoke('app_get_git_status')` |
| `chooseProject()` | `ipcRenderer.invoke('project:choose')` | `invoke('project_choose')` |
| `openLastProject()` | `ipcRenderer.invoke('project:open-last')` | `invoke('project_open_last')` |
| `refreshProject()` | `ipcRenderer.invoke('project:refresh')` | `invoke('project_refresh')` |
| `getCommits(options)` | `ipcRenderer.invoke('git:get-commits', options)` | `invoke('git_get_commits', { options })` |
| `loadMoreCommits()` | `ipcRenderer.invoke('git:load-more')` | `invoke('git_load_more')` |
| `setFilters(filters)` | `ipcRenderer.invoke('git:set-filters', filters)` | `invoke('git_set_filters', { filters })` |
| `getCommitDetails(commitHash)` | `ipcRenderer.invoke('git:get-commit-details', commitHash)` | `invoke('git_get_commit_details', { commitHash })` |
| `getFileDiff(commitHash, filePath, oldPath)` | `ipcRenderer.invoke('git:get-file-diff', ...)` | `invoke('git_get_file_diff', { commitHash, filePath, oldPath })` |
| `fetchRemotes(prune)` | `ipcRenderer.invoke('git:fetch', prune)` | `invoke('git_fetch', { prune })` |
| `checkoutTarget(target)` | `ipcRenderer.invoke('git:checkout', target)` | `invoke('git_checkout', { target })` |
| `createBranch(name, startPoint, checkout)` | `ipcRenderer.invoke('git:create-branch', ...)` | `invoke('git_create_branch', { name, startPoint, checkout })` |
| `deleteBranch(name, force)` | `ipcRenderer.invoke('git:delete-branch', ...)` | `invoke('git_delete_branch', { name, force })` |
| `cherryPickCommit(commitHash)` | `ipcRenderer.invoke('git:cherry-pick', commitHash)` | `invoke('git_cherry_pick', { commitHash })` |
| `revertCommit(commitHash)` | `ipcRenderer.invoke('git:revert', commitHash)` | `invoke('git_revert', { commitHash })` |
| `resetToCommit(commitHash, mode)` | `ipcRenderer.invoke('git:reset', ...)` | `invoke('git_reset', { commitHash, mode })` |
| `openProjectFolder(projectPath)` | `ipcRenderer.invoke('shell:open-path', projectPath)` | `invoke('shell_open_path', { projectPath })` |
| `openExternalUrl(url)` | `ipcRenderer.invoke('shell:open-external', url)` | `invoke('shell_open_external', { url })` |
| `openTerminal()` | `ipcRenderer.invoke('shell:open-terminal')` | `invoke('shell_open_terminal')` |
| `copyText(text)` | `ipcRenderer.invoke('clipboard:write', text)` | `invoke('clipboard_write', { text })` |
| `minimize()` | `ipcRenderer.invoke('window:minimize')` | `invoke('window_minimize')` |
| `toggleMaximize()` | `ipcRenderer.invoke('window:toggle-maximize')` | `invoke('window_toggle_maximize')` |
| `close()` | `ipcRenderer.invoke('window:close')` | `invoke('window_close')` |
| `onMaximizedChanged(cb)` | `ipcRenderer.on('window:maximized-changed', ...)` | `listen('window:maximized-changed', ...)` |
| `setWindowTheme(theme)` | `ipcRenderer.send('window:set-theme', theme)` | `invoke('window_set_theme', { theme })` |
| `toggleOverlay(enabled)` | `ipcRenderer.invoke('window:toggle-overlay', enabled)` | `invoke('window_toggle_overlay', { enabled })` |
| `setOverlayClickThrough(ignore)` | `ipcRenderer.send('overlay:set-ignore-mouse', ignore)` | `invoke('overlay_set_ignore_mouse', { ignore })` |
| `setOverlayWheelCapture(enabled)` | `ipcRenderer.send('overlay:set-wheel-capture', enabled)` | `invoke('overlay_set_wheel_capture', { enabled })` |
| `onOverlayWheel(cb)` | `ipcRenderer.on('overlay:wheel', ...)` | `listen('overlay:wheel', ...)` |
| `getGGState()` | `ipcRenderer.sendSync('gg:initial-state')` | **Important:** See async note below |
| `sendGGRequest(msg)` | `ipcRenderer.invoke('gg:request', msg)` | `invoke('gg_request', { msg })` |
| `setWebviewState(state)` | `ipcRenderer.invoke('gg:request', { command: '__setState', state })` | `invoke('gg_request', { msg: { command: '__setState', state } })` |
| `onGGResponse(cb)` | `ipcRenderer.on('gg:response', ...)` | `listen('gg:response', ...)` |
| `on('session:state', cb)` | `ipcRenderer.on('session:state', ...)` | `listen('session:state', ...)` |

### Handling `sendSync('gg:initial-state')` Cleanly
Tauri IPC is strictly async (which is good for 0% blocking and fast boot).
In `src/webview/tauri-bridge.js`, preload `gg_initial_state` once before `bootstrap.js` initializes the vendored view:
1. Call `const cached = await invoke('gg_initial_state')` during bootstrap (takes ~1–3ms).
2. Store it in a local variable and return it synchronously from `window.gitfloat.getGGState()`.
3. Better yet, update `bootstrap.js` (just a few lines) to accept a promise/ready gate so **zero blocking sync IPC** ever runs.

---

## Preserving Exact Animations on WebView2

Both animations already built in GitFloat work natively in Windows WebView2 (Edge/Chromium engine):

### 1. Git Graph Overscroll Stretch
- **Files:** `src/webview/main.ts` (`observeOverscrollStretch()`), `src/styles/graph-theme.css` (`.overscroll-stretching`, `.overscroll-settling`), `src/styles/toolbar.css` (`overscroll-behavior-y: contain`).
- **Why it stays identical:** Uses standard passive `wheel` listener, `Math.tanh` resistance, `translate3d`/`scaleY` on `#content`, `requestAnimationFrame`, and removes `will-change` + inline `transform` once settled.
- **CPU check:** **0% CPU at rest** (no active animation frame loop, no `will-change` layer kept alive).
- **WebView2 tip:** Verify `wheel` event `deltaMode` and trackpad smoothing feel identical; constants (`MAX_TRANSLATE_PX = 20`, `MAX_SCALE_DELTA = 0.035`, `STIFFNESS = 220`, `RESET_DELAY_MS = 110`) require no change.

### 2. Top-to-Bottom Theme Wipe
- **Files:** `src/webview/shell.js` (`transitionTheme()`), `src/styles/base.css` (`html.theme-wiping::view-transition-*`, `@keyframes gitfloat-theme-wipe`).
- **Why it stays identical:** Uses Chromium's native `document.startViewTransition()` with GPU snapshot `clip-path: inset(0 0 100% 0)` → `inset(0 0 0% 0)` over `420ms` (`cubic-bezier(0.22, 1, 0.36, 1)`).
- **CPU check:** **0% CPU at rest** (`theme-wiping` class is removed immediately in `transition.finished.finally(...)`).
- **Fallback:** Already handles `prefers-reduced-motion: reduce` and older WebView2 builds gracefully by calling `applyTheme(next)` directly.

---

## Build Integration (`tools/copy-webview.cjs`)

Add `'tauri-bridge.js'` to the copy list in `tools/copy-webview.cjs` so `npm run build:webview` emits it into `dist/webview/tauri-bridge.js` alongside `bootstrap.js` and `shell.js`.

Also update `src/index.html` to guard/detect Tauri:
- If `window.__TAURI__` exists, `tauri-bridge.js` defines `window.gitfloat`.
- During the transition period, Electron's `preload.cjs` still works untouched until `electron/` is retired.
