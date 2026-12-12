# Phase 5: Responsive Behaviour, Hardening & Verification

> **Master Plan:** [GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md](../plan/GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md)  
> **Covers Spec Sections:** §9 (preservation), §10 (responsive layout & collision handling), §11 (frontend-only boundary), §12–14 (testing, checklist, final report)  
> **Dependencies:** Phases 1–4

---

## 1. Objective

Harden responsive layout behaviour across desktop and narrow window sizes, add automated frontend unit tests for branch-side inheritance and collision-free badge placement, verify every item in the Section 13 checklist, and confirm zero backend/IPC/preload changes.

---

## 2. Affected Frontend Components & Tests

- `src/webview/badgeLayout.ts`, `src/webview/graph.ts`, `src/webview/main.ts` (responsive thresholds, resize debouncing via `requestAnimationFrame`, narrow-viewport fallback)
- `src/styles/graph-theme.css` & `src/webview/styles/main.css` (`@media (prefers-reduced-motion: reduce)`, overflow prevention)
- **New/updated frontend tests:** `tests/vendor/badgeLayout.test.ts` (or `tests/unit/phase2-graph.test.cjs` — aligned with existing Jest/Node test runners)

---

## 3. Implementation Steps

1. **Responsive width & narrow-viewport fallback (`src/webview/badgeLayout.ts`, `src/webview/graph.ts`, `src/webview/main.ts`):**
   - Verify graph centring, badge max-width scaling, and multi-lane density across desktop widths (e.g., 1024px, 1280px, 1440px, 1920px).
   - Scale down badge max-width and connector stem lengths gracefully as width narrows before allowing any overlap.
   - If the viewport becomes too narrow to comfortably fit two-sided badges alongside the graph, activate a deliberate narrow-viewport fallback (e.g., compact single-side/inline-safe badge rail or condensed badges) that preserves graph topology and keeps commit details accessible — **never** silently flipping child branches in normal desktop widths.
   - Ensure zero horizontal overflow (`scrollWidth <= clientWidth` on `#view` / `#content`) and no layout flicker during resize.

2. **Reduced motion & theme polish (`src/styles/graph-theme.css`):**
   - Wrap any badge/popover transitions in `@media (prefers-reduced-motion: no-preference)` or disable transitions under `@media (prefers-reduced-motion: reduce)`.
   - Verify dark and light theme contrast for graph lines, nodes, stems, badges, refs, and details popover.

3. **Write frontend unit tests:**
   - Test `badgeLayout.ts`:
     - Left-side and right-side placement matches branch family side.
     - Zero bounding-box overlaps across dense commit histories (e.g., 50+ commits on the same side).
     - Protected graph node/path exclusion zone is never overlapped.
     - Elbow stem waypoints are generated when vertical offset is applied.
     - Narrow-viewport fallback triggers cleanly without NaN/negative widths.
   - Test branch-side inheritance logic:
     - Child and grandchild branches inherit parent branch's side and never cross `x = 0`.

4. **Run verification & boundary audit:**
   - Run `npm run build:webview`
   - Run `npm test` (and Jest if configured for new `.test.ts` files)
   - Run `npm run check`
   - Run `git status` / `git diff --stat electron/` to explicitly verify **no** backend, IPC, preload, database, or Git-service files were modified.
   - Walk through every checkbox in Section 13 of `GITFLOAT_PHASE_2_BIDIRECTIONAL_COMMIT_GRAPH_IMPLEMENTATION.md` and prepare the Section 14 final report.

---

## 4. Acceptance Criteria

- [ ] Graph remains centred and badges remain collision-free across all tested desktop widths.
- [ ] Narrow-viewport fallback activates cleanly without horizontal overflow or broken interactions.
- [ ] `prefers-reduced-motion: reduce` is respected.
- [ ] All frontend unit tests, `npm run build:webview`, `npm test`, and `npm run check` pass.
- [ ] `git diff electron/` is completely empty (strict frontend-only boundary verified).
- [ ] All 25 items in Section 13 of the specification are verified.
