# GitFloat Phase 2 — Master Implementation Plan

> **Source Specification:** [GITFLOAT_PHASE_2_BIDIRECTIONAL_COMMIT_GRAPH_IMPLEMENTATION.md](../../../GITFLOAT_PHASE_2_BIDIRECTIONAL_COMMIT_GRAPH_IMPLEMENTATION.md)  
> **Scope:** Frontend-only redesign of the repository commit-history workspace (`src/webview/`, `src/styles/`, `src/index.html`, and frontend tests).  
> **Hard Boundary:** Zero changes to `electron/`, IPC channels/payloads, `electron/preload.cjs`, Git service logic, backend graph data structures, or database/session persistence.

---

## 1. Current Frontend Architecture Baseline

Before modifying any code, the repository inspection established the following frontend architecture:

| Area | Current File(s) | Current Behaviour |
|---|---|---|
| Workspace Shell & DOM | `src/index.html` | Renders `.topbar`, `.sidebar`, `#gg-root > #view > (#controls + #content + #footer)`, and `.statusbar`. `#content` contains `#commitGraph` and `#commitTable`. |
| Graph Engine | `src/webview/graph.ts` | `Branch`, `Vertex`, and `Graph` classes. `Graph.loadCommits()` builds vertices/branches via `determinePath()`. `Graph.computeLayoutMetrics()` anchors `#commitGraph` to `#tableHeaderGraphCol` (`offsetLeft` / `offsetWidth`) and sets `centerX = svgWidth / 2`. `Graph.render()` draws SVG `<path>` and `<circle>` elements and manages hover tooltips (`showTooltip`). |
| Workspace Controller & Table | `src/webview/main.ts` | `GitGraphView` class. `render()` calls `renderTable()` and `renderGraph()`. `renderTable()` builds `<table>` with `Description \| Graph \| Date \| Author \| Commit` columns (`#tableColHeaders`, `tr.commit[data-id][data-color]`). Handles commit selection (`expandedCommit`, `loadCommitDetails`, `showCommitDetails`, `closeCommitDetails`), `makeTableResizable()`, `observeWindowSizeChanges()`, context menus, and `findWidget`. |
| Graph & Theme Styles | `src/styles/graph-theme.css`, `src/webview/styles/main.css`, `src/styles/tokens.css`, `src/styles/overlays-theme.css` | Styles `#commitGraph`, `#commitTable`, `.gitRef` pills, `#graphTooltip*`, and `#cdv` in dark and light themes (`[data-theme="dark" \| "light"]`). |
| Build & Checks | `package.json`, `tsconfig.webview.json`, `jest.config.cjs` | `npm run build:webview` compiles `src/webview/**/*` to `dist/webview/` and copies CSS/JS. `npm test` runs `tests/unit/phase4.test.cjs`. `npm run check` syntax-checks `electron/*.cjs`. |

---

## 2. Sequential Phase Breakdown

| Phase | Title | File | Primary Focus | Dependencies |
|---|---|---|---|---|
| **Phase 1** | Centred Graph Workspace & Column Removal | [phase-1-centred-graph-workspace.md](../phases/phase-1-centred-graph-workspace.md) | Remove `Description \| Date \| Author \| Commit` table columns; make `#commitGraph` the centred visual axis of `#content` with dynamic resize recalculation. | None |
| **Phase 2** | Bidirectional Branch Layout & Side Continuity | [phase-2-bidirectional-branch-continuity.md](../phases/phase-2-bidirectional-branch-continuity.md) | Deterministic left/right top-level branch assignment, mandatory parent-to-child side inheritance, and accurate merge routing without trunk crossings. | Phase 1 |
| **Phase 3** | Two-Sided Commit Badges, Stems & Collision-Free Lanes | [phase-3-collision-free-badges-and-stems.md](../phases/phase-3-collision-free-badges-and-stems.md) | Attach compact commit-description badges on both sides via thin branch-coloured stems, with deterministic collision detection and multi-lane placement. | Phase 1, Phase 2 |
| **Phase 4** | Interactive Commit-Details Panel & Selection Continuity | [phase-4-interactive-commit-details-panel.md](../phases/phase-4-interactive-commit-details-panel.md) | Compact floating commit-details popover/panel on badge click using existing frontend metadata, with Escape/outside-click close, keyboard access, and context-menu preservation. | Phase 1, Phase 3 |
| **Phase 5** | Responsive Behaviour, Hardening & Verification | [phase-5-responsive-layout-and-verification.md](../phases/phase-5-responsive-layout-and-verification.md) | Responsive width/lane adaptation, reduced-motion & overflow hardening, frontend unit tests, build/check verification, and full Section 13 checklist sign-off. | Phases 1–4 |

---

## 3. Complete Requirement Traceability Matrix

Every requirement from `GITFLOAT_PHASE_2_BIDIRECTIONAL_COMMIT_GRAPH_IMPLEMENTATION.md` is mapped to a phase below:

| Spec Section | Requirement Summary | Assigned Phase |
|---|---|---|
| **§1** | Inspect frontend graph renderer, row renderer, SVG paths, styles, selection state; trace existing data/contracts; make focused frontend-only changes. | Baseline (§1 above) & Phase 1 |
| **§2** | Replace conventional columns (Description, Graph, Date, Author, Commit ID) with graph-centred composition; retain metadata for details panel; keep toolbar, sidebar, status bar, and unrelated UI unchanged; map every badge to a real commit. | Phase 1 & Phase 3 & Phase 4 |
| **§3** | Centre graph's main visual axis horizontally in available workspace (accounting for sidebar & controls); main branch as central vertical trunk; reserve space on both sides; dynamic calculation on window resize. | Phase 1 |
| **§4.1** | Deterministic, layout-aware top-level branch side assignment (left/right of main trunk); no random side changes between renders. | Phase 2 |
| **§4.2** | Mandatory parent-to-child side inheritance: sub-branches and descendants stay on parent's side; never cross central trunk to opposite side just to fill space; branch family treated as continuous group. | Phase 2 |
| **§4.3** | Merge & exceptional topology: preserve real parent/child and merge relationships; do not flip branch family on merge; clean merge connectors with minimal local adjustment only if strict same-side routing is geometrically impossible. | Phase 2 |
| **§4.4** | Distribution: use both sides where topology provides independent branch families; balance top-level families without sacrificing parent-child continuity; avoid unnecessary crossings. | Phase 2 |
| **§5** | Attach commit-description badges on BOTH sides anchored to real commit nodes via thin stems; left-side family badges extend left, right-side extend right; never all-left, all-right, or randomly alternating; tree metaphor. | Phase 3 |
| **§6** | Collision-free badge placement (hard requirement): bounding-box collision detection (including padding/borders), protect nodes/paths/stems/controls, deterministic multi-lane placement, vertical offset + elbow/leader connector when needed, compact widths & truncation for dense histories. | Phase 3 |
| **§7** | Connector & badge styling: 1–2px branch-coloured stems, horizontal where possible, elbow only on offset; compact dark/light-compatible badges with subtle branch-colour border/accent, single-line truncated subject, consistent sizing on both sides. | Phase 3 |
| **§8** | Interactive commit-details panel: clicking any left/right badge opens compact floating popover/panel showing only real frontend metadata (full subject, full hash, author, date/time, refs); branch-colour accent; close button, outside click, Escape; viewport-safe positioning; keyboard focus; live update on another badge click; preserve selection & context menus. | Phase 4 |
| **§9** | Preserve graph correctness & existing behaviour: commit order, identities, parent/child & merge topology, branch paths/refs, remote visibility, branch filtering, branch colours, selection, context menus, keyboard navigation, hover/focus. | Phases 1–4 & verified in Phase 5 |
| **§10** | Responsive layout & collision handling: centred graph at all desktop widths, two-sided badges where width allows, preserved side inheritance, width reduction/extra lanes before overlap, deliberate narrow-viewport fallback, no horizontal overflow/clipping, no flicker, `prefers-reduced-motion`. | Phase 5 |
| **§11** | Strict frontend-only boundary: no changes to backend Git service, graph data generation, IPC, preload, database, or branch/colour allocation. | Enforced across all phases; audited in Phase 5 |
| **§12–14** | Incremental implementation, full Section 13 verification checklist, and final report with build/test/lint results. | Phase 5 |

---

## 4. Strict Guardrails (All Phases)

1. **No Backend / IPC Edits:** Files under `electron/` (including `electron/main.cjs`, `electron/preload.cjs`, `electron/ipc/handlers.cjs`, `electron/services/*`, `electron/backend/*`) must remain untouched (`git diff electron/` must be empty).
2. **Real Data Only:** All commit metadata, parent/child edges, refs, and colours come exclusively from `GG.GitCommit`, `this.commitHead`, `this.commitLookup`, and `this.config.colours` already passed to `GitGraphView` and `Graph`.
3. **Incremental Compilation:** Every phase must leave `npm run build:webview` passing with zero TypeScript errors (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`).
