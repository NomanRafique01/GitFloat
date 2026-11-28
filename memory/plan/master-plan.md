# GitFloat — Master Electron Plan

## 0. Product brief

GitFloat will turn the cloned VS Code Git Graph extension into a focused desktop Git client:

1. Launch the app.
2. Choose one project folder.
3. Validate that the folder is a Git repository.
4. Start tracking that repository immediately.
5. Show the same Git Graph workflow users already know from the VS Code extension.

The first release is a repository workstation, not a full IDE. The graph is the product surface. The app should feel quiet when nothing is happening, wake up only when Git state changes, and remain useful on large repositories without continuously polling or re-rendering the entire graph.

## 1. Decisions made from the repository audit

### Reuse the existing implementation

The cloned repository already contains the most valuable domain logic:

- `src/dataSource.ts` — Git process execution and parsing for commits, branches, tags, stashes, diffs, remotes, status, and Git actions.
- `src/types.ts` — the request/response and Git model contracts.
- `src/repoFileWatcher.ts` — debounced refresh behavior and mutation muting.
- `src/repoManager.ts` and `src/extensionState.ts` — repository registration, persisted state, and configuration concepts.
- `web/main.ts`, `web/graph.ts`, and the web styles — the existing Git Graph interaction model and renderer.
- `src/commands.ts` and `src/diffDocProvider.ts` — command behavior that must be re-homed into desktop services.

Do not rewrite the graph algorithm or Git parsing unless a measured problem requires it. Extract VS Code-specific dependencies behind interfaces and keep the current behavior as the compatibility baseline.

### Recommended desktop architecture

```text
Electron main process
  ├─ App lifecycle and window management
  ├─ ProjectSession: one selected repository at a time
  ├─ GitService: existing DataSource adapted to Node
  ├─ RepoWatcher: targeted fs.watch + debounce
  ├─ AppState: last project, view settings, graph settings
  └─ IPC handlers with typed request/response messages

Preload bridge
  └─ contextBridge API: project, git, watcher, settings, shell, clipboard

Renderer process
  ├─ Existing Git Graph UI and graph renderer
  ├─ Project picker / empty state
  ├─ Commit details and diff panels
  ├─ Settings, find, dialogs, context menus
  └─ Dark graphite design system
```

Use a single renderer window and a single active `ProjectSession` in v1. Do not scan the entire disk, discover multiple repositories, or keep watchers alive for inactive projects. A future multi-repo feature can be added after the single-project path is reliable.

### Important constraints

- Electron security: `contextIsolation: true`, `nodeIntegration: false`, a narrow preload API, validated IPC payloads, and no arbitrary renderer access to `child_process` or filesystem APIs.
- No Git commands from the renderer. Every Git action goes through the main process.
- No permanent polling loop. Repository changes are event-driven and debounced.
- No full graph refresh for every file event. Classify changes and refresh only the affected data.
- Never run destructive Git actions without the existing confirmation flow and an explicit, human-readable warning.
- Keep the renderer dependency-light. Preserve the existing vanilla TypeScript web layer unless a future measured need justifies a framework.

## 2. Two-pass design plan

### Pass 1 — product-specific visual system

#### Visual idea

The Git graph is a living topology: branches diverge, merge, and converge. Make that topology the one memorable visual device. The interface is a dark, calm workstation where colored graph lanes provide the hierarchy; surrounding chrome stays quiet and does not compete with commit history.

#### Color tokens

```css
:root {
  --color-ground: #0b0d10;
  --color-surface: #11151a;
  --color-surface-raised: #171d24;
  --color-surface-active: #202933;
  --color-ink: #eef2f6;
  --color-ink-muted: #9aa6b2;
  --color-ink-subtle: #6f7b88;
  --color-border: #28313b;
  --color-accent: #6cc8ff;
  --color-success: #62d39b;
  --color-warning: #f0c674;
  --color-danger: #f07878;
  --color-focus: #9bdcff;
  --graph-lane-1: #6cc8ff;
  --graph-lane-2: #d28cff;
  --graph-lane-3: #78d7a4;
  --graph-lane-4: #f2bb75;
  --graph-lane-5: #f184a8;
}
```

These colors are deliberately graphite + cool blue, not the generic black + acid-green developer-tool palette. Use flat tone steps instead of gradients, glows, or decorative shadows. Graph lane colors are data, not decoration, and must remain distinguishable with shape/weight and accessible labels rather than color alone.

#### Typography

- Primary family: system technical sans (`-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`) for fast startup, native metrics, and platform familiarity.
- Data family: `ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace` only for commit hashes, file paths, ref names, and aligned technical values.
- Use a compact minor-third scale for dense desktop data. Keep the UI to five visible text sizes or fewer.
- Headings are sentence case, left-aligned, and short. Do not use tracked-out all-caps eyebrows or decorative labels.
- Enable `font-variant-numeric: tabular-nums` for dates, counts, and status values.

#### Layout concept

```text
┌─────────────────────────────────────────────────────────────┐
│ title bar: project path · status · refresh · window actions  │
├──────────────┬──────────────────────────────────────────────┤
│ project rail │ graph workspace                              │
│ 52–64 px     │ toolbar / filters                            │
│              │ ┌──────────────────────┬───────────────────┐ │
│ recent       │ │ graph + commit list  │ commit details    │ │
│ project      │ │ independent scroll   │ resizable panel   │ │
│ actions      │ └──────────────────────┴───────────────────┘ │
└──────────────┴──────────────────────────────────────────────┘
```

- At 1440px+, show a compact navigation rail, the graph/list canvas, and a resizable commit-detail panel.
- At 1024px, collapse the rail labels and dock commit details below or as an overlay.
- At 768px, use one primary pane with a drawer for details and settings.
- Use container queries for the graph/list/detail components so they respond to their pane width, not only the global viewport.
- Keep scroll containers independent: graph/list, details, and settings should not make the whole app jump.
- Constrain the main content on ultra-wide screens; do not let commit rows stretch into unreadable empty space.

#### Component rules

- Use tone changes and spacing for grouping; avoid a wall of rounded cards.
- Buttons say what they do: `Refresh`, `Fetch`, `Open terminal`, `Create branch`.
- Use compact 4px–6px radii only where a control needs a boundary; do not make every surface a pill.
- Provide clear hover, focus, pressed, disabled, loading, empty, error, and stale-data states.
- Keep dialogs short and task-oriented. Destructive actions show the target repository, target ref, and consequence.
- One orchestrated opening transition is enough. Routine updates should be immediate or use a small state change; do not animate every row.

### Pass 2 — uniqueness and anti-slop review

Before implementation, reject any screen treatment that could be swapped into a generic SaaS dashboard. The following checks are mandatory:

- The graph remains the dominant visual and interaction surface.
- No gradients, glow effects, decorative blobs, icon-topped feature cards, or repeated pill badges.
- No generic dashboard metrics that do not help navigate or act on Git history.
- The dark theme uses graphite tone steps and graph lanes; accent color is reserved for action/focus and meaningful state.
- The opening state answers one question: “Which project am I tracking?”
- The working state answers two questions quickly: “Where am I in history?” and “What can I do to this commit or branch?”
- The design is still recognizable with graph colors disabled, because labels, lanes, selection, and focus states carry the meaning.

## 3. Four-phase implementation plan

## ~~Phase 1 — Electron foundation and project session~~ [Done]

### Goal

Create a secure desktop shell that launches quickly, lets the user choose exactly one project folder, and starts a tracked Git session without opening VS Code.

### Work

1. Add Electron entry points: `electron/main.ts`, `electron/preload.ts`, and a renderer bootstrap.
2. Decide whether to keep the current package as the source package or add a small `app/` package. Prefer one package and shared TypeScript types to avoid duplicate dependency trees.
3. Add a minimal build/package path for Windows first, with room for macOS/Linux later. Keep packaging separate from development build output.
4. Add a `ProjectSession` state machine:
   - `idle`
   - `selecting`
   - `validating`
   - `loading`
   - `tracking`
   - `refreshing`
   - `error`
5. Implement `dialog.showOpenDialog({ properties: ['openDirectory'] })` in the main process.
6. Validate the chosen path with `git rev-parse --show-toplevel`; normalize the returned root and reject non-repositories with a useful fix message.
7. Persist only the last valid project path and user settings. Do not persist secrets, tokens, or arbitrary Git output.
8. Add the empty state: project picker, recent project action, Git availability check, and clear error state if Git is missing.
9. Define typed IPC contracts from the current request/response types, but replace `vscode` objects with neutral app types.

### Reuse/extract

- Keep the Git parsing and command model from `DataSource`.
- Extract `findGit`, path normalization, error formatting, and clipboard/shell helpers from the VS Code utility layer.
- Replace `vscode.ExtensionContext` storage with a small JSON-backed app state adapter using Electron `app.getPath('userData')`.

### Exit criteria

- App launches to a usable empty state without a project.
- Selecting a valid repository reaches `tracking` and shows repository identity.
- Selecting a non-Git folder never starts a watcher or Git history load.
- Closing and reopening the app restores the last valid project only after re-validating it.
- Renderer cannot access Node APIs directly.
- A packaged development build starts with no console security warnings.

## ~~Phase 2 — Git engine, watcher, and refresh pipeline~~ [Done]

### Goal

Port the extension’s Git services into a single-repository desktop session with event-driven refresh and predictable performance.

### Work

1. Create a neutral `GitService` around the current `DataSource`:
   - `loadRepoInfo`
   - `loadCommits` with pagination
   - `loadCommitDetails`
   - `loadDiff`
   - branch/tag/stash/remotes operations
   - fetch/pull/push/merge/rebase/reset/revert/cherry-pick actions
2. Create `RepoSessionStore` for current repository state, current branch filters, commit window, selected commit, and pending operation.
3. Port `RepoFileWatcher` to targeted Node watching:
   - watch `.git/HEAD`, `.git/index`, `.git/config`, refs, packed refs, and relevant working-tree changes;
   - use `fs.watch` or another minimal native watcher first;
   - debounce bursts around 750ms;
   - mute watcher events while a Git mutation is running, then allow a short settling window;
   - stop all handles when the project is changed, window closes, or session errors.
4. Classify change severity:
   - HEAD/ref/index change → refresh repo info and graph;
   - working-tree-only change → update status badge/details only;
   - config/remote change → refresh config and remote controls;
   - unknown event → one guarded full refresh.
5. Add request cancellation and stale-response protection. A slow request for the previous repository must never overwrite the current project.
6. Add an in-memory cache for the latest repo info, commit page, and selected commit details. Cache by repo root + query state and invalidate only when the relevant change class arrives.
7. Keep `maxCommits` bounded and load more history on demand. Never load the entire repository log on startup.
8. Stream progress states to the renderer: loading, refreshing, no commits, Git error, auth/remote failure, and stale data.
9. Add tests around Git command arguments, parser compatibility, watcher debounce, operation muting, cancellation, and stale responses.

### Low-CPU budgets

These are release gates, not promises to hide bad behavior:

- Idle renderer: no polling loop and no recurring timer except bounded debounce/cleanup timers.
- Idle process wakeups: only OS watcher notifications and user events.
- No graph recomputation unless the commit dataset, layout width, or graph settings change.
- No DOM rebuild for a status-only update.
- Initial graph load: one bounded commit request plus required repo metadata; additional pages load on explicit scroll/command.
- During a normal file-save burst, coalesce events into one refresh after the debounce window.

### Exit criteria

- One selected project is tracked reliably across branch changes, commits, rebases, and checkout.
- External Git changes appear without manual refresh, with no refresh storm.
- Git mutations refresh the graph once and leave no dangling watcher/process.
- A repository with a large history remains responsive because history is paginated and stale requests are ignored.

## ~~Phase 3 — Graph parity and desktop interaction design~~ [Done]

### Goal

Reach behavior parity with the VS Code Git Graph while giving the app a deliberate dark workstation UI.

### Work

1. Port the existing `web/main.ts`, `web/graph.ts`, dropdowns, dialogs, find widget, context menus, settings widget, and text formatting into the renderer with a small adapter layer.
2. Replace `acquireVsCodeApi()` and `postMessage()` with the typed preload bridge. Keep UI command names stable where possible so existing logic is easier to migrate.
3. Preserve parity for the core flow first:
   - branch/tag/remote/stash rendering;
   - commit selection and details;
   - find/search;
   - branch filters and remote visibility;
   - refresh and fetch;
   - commit/branch context actions;
   - diff/file views;
   - terminal and external URL actions.
4. Add the new project-first shell:
   - initial folder picker;
   - project path and repository status in the title area;
   - recent project menu;
   - change project action;
   - visible tracking/refresh status.
5. Apply the design system from Section 2 to CSS custom properties. Replace VS Code theme variables with app tokens, but retain a compatibility mapping during migration.
6. Use the graph as the visual anchor. Keep commit rows dense but readable, with branch lane geometry, selected-commit treatment, and details panel hierarchy doing the work.
7. Implement resizable detail panel and independent scroll containers. Use CSS `@container` for the commit list, details panel, and narrow settings views.
8. Add keyboard-first navigation:
   - `Cmd/Ctrl+O` choose project;
   - `Cmd/Ctrl+R` refresh;
   - `Cmd/Ctrl+K` command palette;
   - `/` find commits;
   - `j`/`k` move through commits when focus is in the graph;
   - `Enter` open details;
   - `Esc` close dialogs/panels;
   - preserve visible focus rings and native menu semantics.
9. Add accessibility basics: semantic buttons, labeled controls, keyboard menus, high-contrast focus, non-color status indicators, reduced-motion preference, and screen-reader text for graph lane meaning.
10. Add responsive states for 768px, 1024px, 1440px, and 2560px. At ultra-wide widths, cap the content measure and avoid stretched commit text.

### Exit criteria

- A user can complete the common VS Code Git Graph flow from folder selection to commit detail without a behavior regression.
- The app never shows VS Code-only UI or terms that do not make sense in a standalone app.
- The graph, list, and details panel remain usable at all four desktop widths.
- Every interactive action has a loading, success, error, and disabled state where applicable.
- No default visual patterns from the anti-slop review remain in the product chrome.

## ~~Phase 4 — Performance, hardening, packaging, and release~~ [Done]

### Goal

Make the app safe to ship and quiet enough to leave open while working on a project.

### Work

1. Add a performance harness with representative repositories:
   - empty repository;
   - small repository;
   - large history;
   - many branches/tags;
   - frequent working-tree changes;
   - detached HEAD and conflict states.
2. Measure cold launch, project validation, first graph render, refresh latency, memory after 30 minutes idle, and CPU while idle/refreshing.
3. Add renderer profiling around graph layout, DOM update count, scroll handling, and commit detail rendering. Use virtualization/windowing only where profiling proves it is necessary.
4. Enforce an idle policy:
   - zero periodic Git polling;
   - no animation loops while idle;
   - stop watchers when no project is active;
   - release cached commit pages when switching projects;
   - avoid avatar/network fetches unless the user opens a related view or enables them.
5. Harden IPC and Git execution:
   - allow-list channels;
   - validate paths and enum values;
   - pass Git arguments as arrays, never shell-concatenated strings;
   - sanitize external URLs before opening;
   - keep credentials out of logs;
   - show actionable errors for missing Git and remote authentication.
6. Add app lifecycle handling: second-instance focus, clean shutdown, watcher disposal, child-process cleanup, crash-safe state writes, and unsaved-operation protection.
7. Package a signed/unsigned Windows build for internal testing first, then add macOS/Linux targets if required. Include Git as a detected system dependency unless the product decision later changes to bundling it.
8. Run the existing test suite, add Electron integration tests, and perform manual smoke tests for every core Git action.
9. Write user documentation for installation, Git requirement, project selection, refresh behavior, keyboard shortcuts, and safe/destructive commands.
10. Create a release checklist with rollback notes and a known-limitations list.

### Release acceptance gates

- Functional: core graph and Git action parity passes on the test repository matrix.
- Performance: no polling while idle; refresh storms are coalesced; memory and CPU remain stable in a 30-minute idle run.
- Security: no Node access from the renderer; IPC validation and external URL handling are tested.
- UX: project picker, error recovery, keyboard focus, reduced motion, and dark-theme contrast pass manual review.
- Packaging: clean install, launch, project select, update/restart, and uninstall work on the target platform.

## 4. Proposed target structure

```text
memory/
  plan/
    master-plan.md

electron/
  main.ts
  preload.ts
  ipc/
    channels.ts
    handlers.ts
  services/
    projectSession.ts
    gitService.ts
    repoWatcher.ts
    appState.ts
    shellService.ts

shared/
  ipc-types.ts
  git-types.ts
  settings-types.ts

renderer/
  index.html
  bootstrap.ts
  app/
    projectPicker.ts
    workspace.ts
    commandPalette.ts
  git-graph/
    main.ts
    graph.ts
    ...existing web modules...
  styles/
    tokens.css
    shell.css
    graph.css
    dialogs.css
```

The exact folder split can follow the current repository conventions. The important boundary is process ownership: filesystem, Git, shell, and persistence stay in the main process; rendering and user interaction stay in the renderer; the preload bridge is typed and intentionally small.

## 5. Implementation order inside each phase

1. Preserve behavior with a small adapter.
2. Add tests for the adapter and the risky boundary.
3. Add the simplest working UI state.
4. Add the dark token system and layout constraints.
5. Add keyboard/accessibility states.
6. Measure CPU/memory/refresh behavior.
7. Remove unnecessary work before adding polish.

Do not start by rewriting the whole extension or introducing a large frontend framework. The existing project already has a substantial Git Graph UI; the fastest path to a reliable app is to make the process boundary explicit, keep the graph behavior intact, and then improve the desktop shell around it.

## 6. Known risks and mitigations

| Risk | Mitigation |
|---|---|
| VS Code APIs are deeply embedded | Introduce neutral interfaces and migrate one service at a time; keep request/response names stable. |
| Large repositories make the graph expensive | Paginate Git history, debounce watchers, cache bounded results, and profile before virtualizing. |
| File watchers emit noisy bursts | Target Git metadata, classify changes, mute during mutations, and coalesce with a single debounce. |
| Destructive Git actions are unsafe | Preserve confirmations, show exact target/consequence, and test argument construction. |
| Dark UI becomes low-contrast | Use tone steps, contrast checks, focus states, and non-color indicators. |
| Electron security regressions | No renderer Node access, narrow preload, validated IPC, and security smoke tests in CI. |
| Scope expands into a full IDE | Keep v1 to one project, Git Graph parity, diff/details, and essential Git actions. |

## 7. Definition of done

GitFloat is ready for a first real user when a developer can install it, open it, choose a project folder, see the repository graph, leave it open while working, and trust that the graph updates when Git state changes without consuming noticeable CPU. The core VS Code Git Graph workflow must remain intact, while the new app provides a clearer project session, standalone desktop behavior, a coherent dark theme, and safe failure states.

## 8. Planning note

The local `design-taste-frontend` skill package includes its main instructions but not the referenced app-screen, color, layout, motion, or typography reference files. This plan therefore applies the available anti-slop, two-pass, responsive, desktop-architecture, typography, and theme guidance directly and records the missing references rather than pretending they were available.
