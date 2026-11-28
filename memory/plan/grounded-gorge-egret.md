# GitFloat ← Git Graph v1.30.0 Full UI Port

## Context

GitFloat's current graph (`src/js/graph.js`) is a trimmed hand-rewrite of Git Graph's engine, and its UI (`src/js/app.js`) diverges from the real extension (5 lane colors, wrong grid constants, no ref labels in SVG, no CDV stretch, no tooltips, no settings widget). The user wants the **exact** visual + logic behavior of the Git Graph VS Code extension, sourced verbatim from `vendor_lib/`. Decisions confirmed:
- **Full UI port**: replace GitFloat's renderer with the real Git Graph webview code (graph, table, ref labels, dropdowns, context menus, commit details view, find widget, settings widget).
- **Add a tsc build step**: copy vendor `.ts` files, compile with the vendor's own tsconfig approach (`module=none` globals for webview; `commonjs` for the main-process backend).

License: vendor is MIT — keep `LICENSES/GIT-GRAPH-MIT.txt` + attribution headers on copied files.

## Architecture (locked)

1. **Renderer = verbatim `vendor_lib/web/*.ts`** compiled `module=none, target=es5` (same as `vendor_lib/web/tsconfig.json`), loaded as ordered `<script>` tags — no bundler, no concat (that only exists because VS Code webviews want one file).
2. **Backend = verbatim `vendor_lib/src/dataSource.ts`** (+ trimmed utils/types) compiled to CommonJS, running in the Electron **main process**. A new `view-controller.ts` mirrors the message switch of `vendor_lib/src/gitGraphView.ts:175-624`.
3. **Keep `sandbox:true` + `contextIsolation:true`.** The vendored web code only needs DOM + `acquireVsCodeApi()` (`web/utils.ts:2`) + globals `initialState/globalState/workspaceState` (`web/global.d.ts:18-20`, injected as a top-level `var` by the vendor at `gitGraphView.ts:735`). We shim both in a plain-JS `bootstrap.js`:
   - `window.acquireVsCodeApi = () => ({ postMessage, getState, setState })` over IPC.
   - One `ipcRenderer.sendSync('gg:initial-state')` at load fetches `{initialState, globalState, workspaceState, savedWebviewState}` (must be **sync** — `main.ts:3188` calls `getState()` at eval time).
   - All 31 `--vscode-*` CSS vars set **inline on `documentElement`** (required: `getVSCodeStyle` at `web/utils.ts:553` reads inline style), hardcoded to VS Code Dark+ values.
   - `--git-graph-color0..11` + `[data-color=i]` rules generated exactly like `gitGraphView.ts:706-710`.
   - Responses: main → `gg:response` event → `window.postMessage(m, '*')` so `main.ts:3192`'s listener works verbatim.
4. **All `GG.*` enum references are `const enum`** (verified) → compile-time inlined; webview build needs only the backend's emitted `.d.ts`. Build order: `build:backend` before `build:webview`.
5. **Pagination/session model switches to vendor semantics**: `maxCommits+1` probe, initial 300 / +100 auto-load-more on scroll (web-side already, `main.ts:2008-2012`). GitFloat's `skip`-based `loadMoreCommits` and the `session:state` snapshot pipeline are deleted. `repo-watcher.cjs` stays: on change → send `{command:'refresh'}` to the view.
6. **Single-repo model**: the open project maps to a one-entry `GitRepoSet` keyed by root, built with vendor defaults from `src/config.ts` (graph colours 12-palette, grid `{x:16,y:24,offsetX:16,offsetY:12,expandY:250}`, etc.).
7. **Shell**: keep GitFloat's window chrome + welcome overlay. Opening/switching a project = set path in main, then `webContents.reload()` (clean re-bootstrap; avoids partial re-init edge cases). A tiny new `src/js/shell.js` handles only topbar/welcome/choose-project; everything else is the vendored UI.

## File operations

### Copy verbatim → GitFloat
| From (vendor_lib) | To | Edit |
|---|---|---|
| `web/graph.ts`, `main.ts`, `dialog.ts`, `dropdown.ts`, `contextMenu.ts`, `findWidget.ts`, `settingsWidget.ts`, `textFormatter.ts` | `src/webview/*.ts` | none |
| `web/utils.ts` | `src/webview/utils.ts` | none |
| `web/global.d.ts` | `src/webview/global.d.ts` | line 1: `import * as GG from '../../dist/backend/types'` |
| `web/styles/*.css` (all 6–7) | `src/webview/styles/` | none |
| `src/types.ts` | `electron/backend/types.ts` | none |
| `src/dataSource.ts` | `electron/backend/dataSource.ts` | import edits only (§ Backend) |
| `src/utils.ts` | `electron/backend/utils.ts` | trim to pure helpers: `GitExecutable`, `abbrevCommit`, `resolveSpawnOutput`, `getNonce`, `UNCOMMITTED`, message constants, version check |
| `src/utils/{disposable,event}.ts` | `electron/backend/utils/` | replace `vscode.Disposable` with local `IDisposable` |
| `LICENSE` | `LICENSES/GIT-GRAPH-MIT.txt` | — |
| `jest.config.js`, `tests/{dataSource.test.ts, mocks/spawn.ts, helpers/*, tsconfig.json}` | `tests/vendor/` | path rewrites `src/` → `electron/backend/`; drop `mocks/vscode.ts` usage |

### Create
- `src/webview/bootstrap.js` — the shim above (plain JS, loaded first).
- `src/webview/shell.js` — topbar/welcome/choose-project wiring (replaces app.js duties for chrome only).
- `electron/backend/bootstrap.ts` — config defaults (transcribe from `vendor_lib/src/config.ts` + package.json contributes), state JSON persistence under `app.getPath('userData')`.
- `electron/backend/view-controller.ts` — Electron analog of `GitGraphView.onMessage`.
- `electron/gg-ipc.cjs` — registers `gg:initial-state` (sync) + `gg:request` (invoke) → view-controller; pushes `gg:response`.
- `tsconfig.backend.json` (commonjs, es2019, strict, declaration, outDir `dist/backend`) and `tsconfig.webview.json` (copy of vendor `web/tsconfig.json`, outDir `dist/webview`).
- `src/webview/styles/vscode-vars.css` — `:root` mirror of the Dark+ var values.

### Delete (staged, see milestones)
- M3: `electron/services/git-service.cjs`, `repo-session-store.cjs`; slim `project-session.cjs`.
- M4: `src/js/app.js`, `src/js/graph.js`, `src/styles/{graph,details,dialogs}.css`; keep `base/tokens/shell/welcome.css` for chrome.

## Build pipeline

devDeps: `typescript`, `@types/node`, `jest`, `ts-jest`; deps: `iconv-lite` (used by dataSource for non-UTF8 git output).

```
build:backend  = tsc -p tsconfig.backend.json
build:webview  = tsc -p tsconfig.webview.json
build          = npm run build:backend && npm run build:webview
start          = npm run build && electron .
```

Script tag order in `index.html` (mirrors vendor `.vscode/package-web.js` concat order):
`bootstrap.js → utils.js → contextMenu.js → dialog.js → dropdown.js → findWidget.js → graph.js → settingsWidget.js → textFormatter.js → main.js → shell.js`
CSS: `vscode-vars.css → main.css → contextMenu/dialog/dropdown/findWidget/settingsWidget.css`.

## IPC message coverage (view-controller)

**M2 — essential (complete graph experience):**
`loadRepos` (single-repo set; `check:true` re-validate), `loadRepoInfo`, `loadCommits` (full param set: branches, maxCommits, showTags, showRemoteBranches, onlyFollowFirstParent, commitOrdering, remotes, hideRemotes, stashes; `refreshId` echo), `loadConfig`, `refresh`, `commitDetails` (commit/stash/uncommitted dispatch), `compareCommits`, `tagDetails`, `setGlobalViewState`/`setWorkspaceViewState`/`setRepoState` (persist JSON), `copyToClipboard`/`copyFilePath`/`openExternalUrl`/`showErrorMessage`/`openTerminal` (reuse existing handlers.cjs IPC).

**M2 — error-ack stubs** (so dialogs never hang): `fetchAvatar` (also keep `fetchAvatars:false` default so web won't send it), `viewScm`, `openExtensionSettings`, `openFile`, `viewDiff*`, `viewFileAtRevision`, `resetFileToRevision`, code-review commands → `"Not available in GitFloat"` rendered by the vendored dialog.

**M4 — local mutations** (direct dataSource calls, response shapes field-for-field from `gitGraphView.ts:175-624`): checkout branch/commit, create/delete/rename branch, merge, rebase (non-interactive), cherry-pick, revert, reset, drop commit, add/delete tag, stash apply/pop/drop/branch-from/push, clean untracked, create archive (`dialog.showSaveDialog`).

**M5 — network + credentials:** port `src/askpass/` (node-only apart from prompt surface → Electron modal), then fetch/pull/push/pushTag/add-edit-delete-prune remote/fetchIntoLocalBranch/deleteRemoteBranch. Fallback: let system git credential manager prompt.

## Backend port details

- `dataSource.ts` imports vscode only at the edges (config/logging). Replace with: constructor-injected config object (from `bootstrap.ts` defaults) + a no-op/file `Logger`. Keep `child_process.spawn` usage verbatim (`dataSource.ts:1818-1838`).
- Git parsing becomes **verbatim vendor semantics**: separator `XX7Nal-...` (`dataSource.ts:18`), `%H %P %aN %aE %at %s` format, refs embedded per-commit via `getRefs`/show-ref (`dataSource.ts:1551`), synthetic `UNCOMMITTED '*'` row, stash nodes spliced after base commit, `getBranches` for current branch name.
- `main.cjs` requires `../dist/backend/...`; keep git-availability check → `body.unableToLoad` path exists in vendored HTML generation (`gitGraphView.ts:713-717`), replicate in index.html.

## Milestones (each ends runnable)

**M0 — Scaffold, verbatim compile.** tsconfigs + devDeps + all copies; `npm run build` green; app still runs old UI. *Verify:* `tsc` zero errors on both projects.

**M1 — Webview boots vs stub backend.** New `index.html` (vendored `#view` skeleton from `gitGraphView.ts:719-736` + GitFloat chrome), `bootstrap.js`, preload `gg:*` additions, main handlers returning canned `initialState` + fake `responseLoadCommits` in dev. *Verify:* vendored JS runs with zero console errors; rows/graph/dropdowns render with theme shim; welcome overlay + reload-on-project-open works.

**M2 — Real graph + core commands.** Port dataSource (+utils/disposable/event, null askpass), implement essential command table. *Verify:* side-by-side against the VS Code extension on the GitFloat repo itself (has merges — good fixture): curves, 12-color lanes, ref labels, CDV expand stretch, find widget, settings widget, auto load-more, tooltips. Ported jest `dataSource.test.ts` suite green (this is the fidelity proof for parsing).

**M3 — Session integration + backend cleanup.** repo-watcher → pushed `refresh`; delete `git-service.cjs`/`repo-session-store.cjs`; slim `project-session.cjs`; split `tests/unit/phase4.test.cjs` (watcher/app-state cases stay; git-service cases replaced by vendor suite); re-point `tests/perf-harness.cjs` at `dataSource.getCommits`. *Verify:* commit from an external terminal → graph auto-refreshes; `npm test` green.

**M4 — Old renderer removal + local mutations.** Delete `src/js/*` + old graph/details/dialogs CSS; land mutation commands. *Verify:* exercise branch create/delete/checkout, merge, reset, revert, cherry-pick, stash CRUD, tag add/delete on a scratch repo; errors render through the vendored dialog.

**M5 — Network + extras.** Askpass port + remote commands; optional avatar manager (node `https`, off by default). *Verify:* push/pull/fetch against a local bare repo.

## Risks & mitigations

1. **Sync state at eval time** → `sendSync` only; strip `avatars` from persisted webview state to keep payload small.
2. **`getVSCodeStyle` reads inline styles only** → all 31 vars set inline in bootstrap; keep a checklist.
3. **const-enum cross-project inlining** → strict build order backend→webview + clean step in `build`.
4. **main.ts VS Code-only flows** → every stub error-acks so the vendored dialog + action-running overlay always resolve.
5. **Windows askpass** (`askpass.sh` needs Git's shell) → confined to M5; fallback = system credential manager.
6. **Perf at 300+ commits** → identical to vendor (proven in VS Code); bench harness re-pointed in M3.

## Critical files
- `vendor_lib/web/main.ts` (boot :3180-3188, message contract :3192-3415), `web/graph.ts` (engine), `web/utils.ts` (:2 acquireVsCodeApi, :553 getVSCodeStyle)
- `vendor_lib/src/gitGraphView.ts` (DOM skeleton :719-736, router :175-624, colour vars :706-710), `src/dataSource.ts`, `src/types.ts`, `src/config.ts` (defaults :271-282, :363-373)
- GitFloat: `electron/main.cjs`, `electron/preload.cjs`, `src/index.html`, `package.json`
