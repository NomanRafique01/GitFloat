# Phase 3: Two-Sided Commit Badges, Connector Stems & Collision-Free Lanes

> **Master Plan:** [GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md](../plan/GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md)  
> **Covers Spec Sections:** §2 (commit badges), §5 (both-sided badges), §6 (collision-free placement & lanes), §7 (connector & badge styling)  
> **Dependencies:** Phase 1, Phase 2

---

## 1. Objective

Attach compact commit-description badges to every real commit node on both sides of the centred graph using thin branch-coloured connector stems, backed by a deterministic collision-detection and multi-lane placement engine that guarantees zero overlapping badges and zero obscured nodes/paths.

---

## 2. Affected Frontend Components

- **New module:** `src/webview/badgeLayout.ts` (pure, deterministic bounding-box collision detection, lane assignment, and stem geometry calculation — easily unit-testable)
- `src/webview/graph.ts` (expose node pixel coordinates, branch side, branch colour, and protected graph-element bounding boxes / lane extents; render SVG connector stems)
- `src/webview/main.ts` (render badge layer inside `#content`, wire badge DOM elements with `data-id`, ref pills / HEAD dot, and truncated commit subject)
- `src/styles/graph-theme.css` & `src/webview/styles/main.css` (compact badge surface, branch-colour border/accent, ellipsis truncation, dark/light theme legibility, connector stem styling)

---

## 3. Implementation Steps

1. **Expose node geometry & branch-family side from `Graph` (`src/webview/graph.ts`):**
   - Add a read-only layout descriptor method (e.g., `getCommitNodeLayouts()`) returning for each commit index `i`:
     - `index`: commit index `i`
     - `x`, `y`: exact SVG/canvas pixel coordinate of the commit circle
     - `side`: inherited branch-family side (`-1` left, `1` right, or deterministic trunk side for `x === 0` commits without breaking family continuity)
     - `colour`: resolved branch colour string from `config.colours` (or `#808080` for uncommitted)
     - `minLaneX`, `maxLaneX`: horizontal bounds of graph paths at row `i` (so badges never cover branch paths or nodes)

2. **Implement deterministic collision-free badge layout engine (`src/webview/badgeLayout.ts`):**
   - Inputs: workspace width, `centerX`, node layouts, commit text lengths / ref counts, padding/gap constants, and protected graph-path exclusion zone (`[graphLeftBound, graphRightBound]` around `centerX`).
   - For each commit node `i` (in deterministic commit order):
     1. Use the node's assigned `side` (`-1` = left of graph, `1` = right of graph). Never flip a branch family's side.
     2. Compute available horizontal width on that side between the outer graph boundary + stem clearance and the workspace edge margin.
     3. Compute badge dimensions (`width` clamped to responsive `maxBadgeWidth`, `height` including padding + border + gap).
     4. Test candidate placement in **Lane 0** (closest to the graph, vertically aligned with node `y`).
     5. Check AABB intersection against all already-placed badges on that side, protected commit nodes, branch paths, and existing connector stems.
     6. On collision:
        - Try additional orderly horizontal **lanes** on the same side (consistent lane gap), OR
        - Apply a small controlled vertical offset (`dy`) on the nearest available lane, keeping the badge on the same side.
     7. Record final badge rect `{ x, y, width, height, lane, side }` and stem waypoints (`horizontal` when `badgeCenterY === nodeY`, or clean `elbow/leader` polyline when vertically offset).
   - Never hide badges or move commit nodes to resolve collisions.

3. **Render SVG connector stems (`src/webview/graph.ts`):**
   - Draw a `<path>` (or `<line>` / `<polyline>`) in a dedicated SVG group behind/beside nodes:
     - `stroke`: commit's branch colour (`1px`–`1.5px` stroke width, restrained opacity so it doesn't overpower branch paths).
     - Connects precisely from `(node.x, node.y)` to the inner edge of its badge (`left` edge for right-side badges, `right` edge for left-side badges).
     - Straight horizontal stem when aligned; crisp orthogonal/chamfered elbow only when collision avoidance offset `dy !== 0`.

4. **Render compact commit-description badges (`src/webview/main.ts`, `src/styles/graph-theme.css`):**
   - Render each badge as an interactive button/element (`class="commitBadge"`, `data-id`, `data-side="left|right"`, `tabindex="0"`) positioned at its computed `(x, y)` with `max-width` and `text-overflow: ellipsis; white-space: nowrap; overflow: hidden`.
   - Include: commit head dot (if `commit.hash === this.commitHead`), compact ref/tag indicator where present, and formatted commit subject (`TextFormatter`).
   - Style with GitFloat's surface tokens (`--color-surface`, `--color-border`, `--color-ink`), subtle left/right accent or border in the branch colour, and clean dark + light theme contrast. Avoid oversized pills, heavy shadows, or bright filled backgrounds.

---

## 4. Acceptance Criteria

- [ ] Commit-description badges appear on both left and right sides of the centred graph, matching each commit's branch-family side.
- [ ] Every badge is anchored to its exact commit node by a thin (1–2px) branch-coloured connector stem.
- [ ] Vertically offset badges use clean elbow/leader connectors back to their exact node.
- [ ] Zero badge bounding boxes overlap vertically or horizontally (verified programmatically and visually, including dense histories).
- [ ] Badges never cover commit nodes, branch paths, or unrelated connector stems.
- [ ] Long commit descriptions truncate cleanly with an ellipsis (`...`) without overflowing.
- [ ] Dark and light themes both render legible badges and stems.
- [ ] `npm run build:webview` succeeds with zero TypeScript errors.
