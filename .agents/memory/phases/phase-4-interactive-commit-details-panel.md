# Phase 4: Interactive Commit-Details Panel & Selection Continuity

> **Master Plan:** [GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md](../plan/GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md)  
> **Covers Spec Sections:** §2 (metadata in details panel), §8 (Interactive commit-details panel), §9 (selection, context menus, keyboard navigation)  
> **Dependencies:** Phase 1, Phase 3

---

## 1. Objective

Make every left-side and right-side commit badge interactive so clicking (or activating via keyboard) opens a compact, viewport-aware commit-details popover/panel displaying real frontend commit metadata, while preserving existing selection, context-menu, and keyboard-navigation behaviours.

---

## 2. Affected Frontend Components

- `src/webview/main.ts` (badge click/keyboard/contextmenu event delegation, compact commit-details popover/panel rendering & positioning, `Escape` and outside-click dismissal, state sync with `expandedCommit` / `#cdv` where applicable)
- `src/styles/graph-theme.css` & `src/styles/overlays-theme.css` (elevated popover/panel surface, branch-colour accent, readable label/value hierarchy, focus rings, dark & light theme styling)

---

## 3. Implementation Steps

1. **Build compact floating commit-details popover/panel (`src/webview/main.ts`, `src/styles/graph-theme.css`):**
   - Create a dedicated popover/panel component (e.g., `#commitBadgeDetails`) rendered inside `#view` / `#gg-root` on badge selection.
   - Populate **only** from real metadata already available in `this.commits[i]` (and `expandedCommit.commitDetails` if already loaded — never fabricate fields or add IPC calls):
     - Full commit subject / message (untruncated)
     - Full commit hash (`commit.hash`, omitted if `UNCOMMITTED`)
     - Author name (`commit.author`, and email if present)
     - Commit date and time (`formatShortDate(commit.date)` / full timestamp title)
     - Associated branches (`heads`), `remotes`, `tags`, and `stash` where present (omit section if empty)
     - Action/link to open full file-change details (`#cdv`) if the user wants to inspect diffs, preserving existing commit-details capabilities without cluttering the compact popover.
   - Style with elevated surface (`--color-surface-raised` / `--color-surface`), subtle accent border/bar in the selected commit's branch colour, clear label/value hierarchy, and a visible close (`×`) button.

2. **Smart viewport-safe positioning (`src/webview/main.ts`):**
   - Anchor the popover near the selected badge/node.
   - Measure the popover's `getBoundingClientRect()` and clamp its `left` and `top` within `#view` / viewport bounds so it never clips off the top, bottom, left, or right edges (flipping side or shifting vertically if near an edge).

3. **Interaction, dismissal & keyboard accessibility (`src/webview/main.ts`):**
   - Clicking a left-side or right-side badge opens/updates the popover for that exact commit (`data-id`).
   - Clicking another badge immediately updates the popover to the newly selected commit and updates the active badge highlight.
   - Close on:
     - Clicking the close button
     - Clicking outside the popover (and outside a commit badge)
     - Pressing `Escape`
   - Support keyboard navigation (`Tab` / `Enter` / `Space` on badges, arrow-key commit navigation, visible `:focus-visible` outline).
   - Preserve right-click context menus (`contextMenu`) on commit badges/nodes and existing `findWidget` highlighting.

---

## 4. Acceptance Criteria

- [ ] Clicking any left-side or right-side badge opens the commit-details panel for that exact commit.
- [ ] Clicking a different badge updates the panel to the newly selected commit.
- [ ] The panel displays only real metadata already available to the frontend (full subject, full hash, author, date/time, refs when available); no fabricated data or new IPC calls.
- [ ] The panel has a subtle accent matching the commit's branch colour, a close button, and never clips outside the viewport.
- [ ] Outside click and `Escape` close the panel cleanly.
- [ ] Keyboard focus states, arrow/enter navigation, and existing right-click context menus work on badges.
- [ ] `npm run build:webview` succeeds with zero TypeScript errors.
