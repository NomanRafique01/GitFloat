# 03 — Rust Backend, Git Engine & IPC Commands

## Git Execution Strategy: Async System `git` CLI

Use `tokio::process::Command` calling the user's installed `git` binary instead of `libgit2`/`git2`:
- **Automatic parity:** SSH keys, Git Credential Manager, GPG commit signing, `.gitconfig`, `includeIf`, aliases, and hooks work out of the box.
- **Fast parsing:** Parse `--format` output with NUL (`\0`) or ASCII record separators (`\x1f` / `\x1e`) directly from raw bytes (`Vec<u8>`) — avoids UTF-8 crashes on legacy repos and runs in milliseconds for thousands of commits.
- **Hidden console window on Windows:** Always set `.creation_flags(0x08000000)` (`CREATE_NO_WINDOW`) on every `git` spawn so no black cmd window ever flashes.
- **No stdout buffering bloat:** Stream/parse directly and drop intermediate buffers immediately after serializing the JSON response.

---

## Complete `gg:request` Command Inventory (from `electron/backend/view-controller.ts`)

Every single command handled by `controller.onMessage(msg)` today, grouped by implementation module:

### Group A — Core Read-Only (`git/loader.rs`) — Phase 2
- `loadRepos`
- `loadRepoInfo`
- `loadCommits`
- `loadConfig`
- `commitDetails`
- `compareCommits`
- `tagDetails`
- `rescanForRepos`
- `fetchAvatar` (optional cache in `%APPDATA%/GitFloat/avatars`, lazy only when enabled)

### Group B — State & Shell Utilities (`state.rs` & `commands/app.rs`) — Phase 1/2
- `__setState` (save webview UI state)
- `setGlobalViewState`
- `setWorkspaceViewState`
- `setRepoState`
- `copyToClipboard`
- `copyFilePath`
- `openExternalUrl` (strictly allow `http:` / `https:` only)
- `openTerminal` (native `cmd.exe /K cd /d "<cwd>"` on Windows)
- `showErrorMessage`
- `openFile`
- `viewScm`
- `openExtensionSettings`

### Group C — Local Git Mutations (`git/actions.rs`) — Phase 3
- `addTag`
- `deleteTag`
- `applyStash`
- `branchFromStash`
- `dropStash`
- `popStash`
- `pushStash`
- `checkoutBranch`
- `checkoutCommit`
- `cherrypickCommit`
- `cleanUntrackedFiles`
- `createArchive` (uses `tauri-plugin-dialog` save dialog)
- `createBranch`
- `deleteBranch`
- `renameBranch`
- `dropCommit`
- `merge`
- `rebase`
- `resetToCommit`
- `revertCommit`
- `editUserDetails`
- `deleteUserDetails`
- `resetFileToRevision`

### Group D — Remotes (`git/actions.rs`) — Phase 3
- `fetch`
- `pullBranch`
- `pushBranch`
- `pushTag`
- `fetchIntoLocalBranch`
- `deleteRemoteBranch`
- `addRemote`
- `editRemote`
- `deleteRemote`
- `pruneRemote`

### Group E — Diffs & External Actions (`git/diff.rs` & `commands/app.rs`) — Phase 2/3
- `viewDiff`
- `viewDiffWithWorkingFile`
- `viewFileAtRevision`
- `openExternalDirDiff`
- `exportRepoConfig`
- `createPullRequest`
- `viewIssue`
- `startCodeReview`
- `updateCodeReview`
- `endCodeReview`

> **Tip:** Implement a match dispatcher returning exact `{ command, ... }` payloads matching `view-controller.ts` and emitting responses on the `gg:response` event channel so the frontend never knows Electron is gone.

---

## State Persistence (`src-tauri/src/state.rs`)

Replace `bootstrap.ts`, `app-state.cjs`, and `repo-session-store.cjs` with one clean module:
- Store files in `%APPDATA%/GitFloat/` (via `dirs::data_dir()`):
  - `app-state.json` — `lastProjectPath`, window bounds/preferences
  - `global-state.json` — mirrors `bootstrap.getGlobalState()`
  - `workspace-state.json` — mirrors `bootstrap.getWorkspaceState()`
  - `webview-state.json` — mirrors `bootstrap.getWebviewState()`
- **Atomic writes:** Write to `<file>.tmp`, flush, then `std::fs::rename` so a crash or power cut can never corrupt state.
- **Debounced disk writes:** Coalesce rapid `setWebviewState` calls (e.g. during scroll restore saves) with a `250ms` delay to avoid unnecessary disk I/O.

---

## Credential Askpass Helper (`src-tauri/src/git/askpass.rs`)

Replace `electron/backend/askpassManager.ts`:
1. On demand (only when running `fetch`/`pull`/`push`), bind an ephemeral localhost TCP listener on `127.0.0.1:0`.
2. Pass `GIT_ASKPASS` pointing to a tiny helper script/subcommand and `GIT_TERMINAL_PROMPT=0` in the `git` process env.
3. When `git` invokes askpass, forward the prompt to the UI via a Tauri event (`git:askpass-prompt`) or dialog, wait for user input, and return it over the local socket.
4. Shut down the listener immediately after the `git` command finishes — **0 idle sockets, 0 idle CPU**.

---

## Error Handling Rules

- Always capture `stderr` from `git` commands and return clean user-facing error strings matching Electron's format.
- Never panic inside a `#[tauri::command]` — return `Result<T, String>`.
- Guard concurrent mutations on the same repository with a lightweight `tokio::sync::Mutex<()>` (prevents `.git/index.lock` races when clicking fast).
