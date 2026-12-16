# Phase 1: Centred Graph Workspace & Column Removal

> **Master Plan:** [GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md](../plan/GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md)  
> **Covers Spec Sections:** §1, §2 (column replacement), §3 (graph centring), §9 (ordering & interaction preservation), §11 (frontend-only boundary)  
> **Dependencies:** None (starting phase)

---

## 1. Objective

Replace the conventional multi-column commit table (`Description | Graph | Date | Author | Commit`) with a graph-centred workspace canvas inside `#content`, positioning the graph's central main-branch trunk (`x = 0`) at the true horizontal centre of the available workspace and dynamically recalculating that centre on window resize.

---

## 2. Affected Frontend Components

- `src/webview/main.ts` (`GitGraphView.render`, `GitGraphView.renderTable`, `GitGraphView.renderGraph`, `GitGraphView.makeTableResizable`, `GitGraphView.observeWindowSizeChanges`, commit row lookup helpers)
- `src/webview/graph.ts` (`Graph.computeLayoutMetrics`, `Graph.render`, `Graph.limitMaxWidth`)
- `src/index.html` (`#content` container structure inside `#gg-root > #view`)
- `src/webview/styles/main.css` & `src/styles/graph-theme.css` (table column header removal, centred `#commitGraph` container positioning, `#content` layout)

---

## 3. Implementation Steps

1. **Remove multi-column table presentation (`src/webview/main.ts`, `src/webview/styles/main.css`, `src/styles/graph-theme.css`):**
   - Retire `#tableColHeaders` and the separate `Description`, `Graph`, `Date`, `Author`, and `Commit` columns from `renderTable()`.
   - Remove column-resize handles (`makeTableResizable()` / `.resizeCol`) that previously coupled `#commitGraph` width and `left` offset to `#tableHeaderGraphCol`.
   - Keep a lightweight, height-synchronised row/hit-target layer (or virtual row coordinate mapping keyed by `data-id`) so vertical commit spacing (`config.grid.y`), commit selection, `findCommitElemWithId()`, `findWidget`, muted-commit state, and context menus continue to map 1:1 to `this.commits[i]`.
   - Retain all commit metadata (`message`, `hash`, `author`, `email`, `date`, `heads`, `remotes`, `tags`, `stash`) in `this.commits` for Phase 3 badges and Phase 4 details panel.

2. **Calculate true horizontal workspace centre (`src/webview/graph.ts`, `src/webview/main.ts`):**
   - Replace the `#tableHeaderGraphCol` lookup in `Graph.computeLayoutMetrics()` with measurement of the actual usable workspace container (`#content` / `#view` `clientWidth`), which already excludes `.sidebar` and persistent shell chrome.
   - Set `centerX = workspaceWidth / 2` so the central vertical trunk (`x = 0`) sits at the true horizontal centre of the commit workspace.
   - Reserve symmetric horizontal space on both left and right of `centerX` for branch lanes and commit badges.
   - Ensure `#commitGraph` spans the usable `#content` width (`left: 0; width: 100%`) without brittle fixed left margins or hard-coded screen coordinates.

3. **Preserve vertical alignment & resize responsiveness (`src/webview/main.ts`, `src/webview/graph.ts`):**
   - Keep `config.grid.y` and `config.grid.offsetY` consistent with commit row height and `expandedCommit` / `#cdv` height when open.
   - Update `observeWindowSizeChanges()` so resizing the window recalculates `workspaceWidth`, `centerX`, `effectiveGridX`, and re-renders the graph cleanly via `requestAnimationFrame`.
   - Keep `#controls`, `.sidebar`, `.topbar`, `.statusbar`, and `#footer` (`#loadMoreCommitsBtn`) unchanged.

---

## 4. Acceptance Criteria

- [ ] No `Description`, `Graph`, `Date`, `Author`, or `Commit` column headers or separate history table columns are rendered.
- [ ] The main branch vertical trunk (`x = 0`) is positioned at the true horizontal centre of the available `#content` workspace (accounting for `.sidebar`).
- [ ] Resizing the application window keeps the graph centred without horizontal clipping or brittle fixed offsets.
- [ ] Commit ordering, `this.commits` data, branch filtering, remote branch visibility, `#controls`, `.sidebar`, and `.statusbar` remain intact.
- [ ] `npm run build:webview` succeeds with zero TypeScript errors.
- [ ] Zero files under `electron/` are modified.
