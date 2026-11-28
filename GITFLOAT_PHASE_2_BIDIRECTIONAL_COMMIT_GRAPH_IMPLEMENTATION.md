# GitFloat Phase 2 — Bidirectional Commit Graph, Branch-Side Continuity & Collision-Free Commit Badges

> **Scope:** Frontend-only redesign of the repository commit-history workspace.  
> **Primary goal:** Make the commit graph the visual centre of the workspace, with compact commit-description badges attached to real commit nodes on both sides.  
> **Hard constraint:** Do not change backend implementation, Git logic, commit retrieval, IPC contracts, preload APIs, or repository data structures.

---

## 1. Before making changes

1. Inspect the repository structure and identify the current frontend graph renderer, commit-row/list renderer, SVG path generation, styles, and frontend state used for commit selection.
2. Trace how the frontend currently receives commit metadata, branch relationships, and graph positions. Reuse the existing data and contracts.
3. Identify existing graph interactions that must remain functional.
4. Record the exact frontend files that need modification before editing.
5. Do not start by rewriting the graph or changing backend data. Make the smallest focused frontend changes that achieve this design.

## 2. Replace the conventional history columns

The current interface presents commit information in separate columns such as Description, Graph, Date, Author, and Commit ID.

Replace that table-like presentation with a graph-centred composition:

- The graph becomes the primary visual structure of the commit history.
- Commit descriptions appear as compact badges attached to their corresponding graph nodes.
- Do not retain separate Date, Author, or Commit ID history columns.
- Do not discard this metadata: show it in the commit-details popover/panel when a badge is selected.
- Keep existing repository controls, toolbar, sidebar, status bar, and unrelated UI unchanged.

Do not create an independent history list that merely looks like a graph. Every badge must map to a real commit already present in the frontend data.

## 3. Centre the graph in the available workspace

The graph is currently shifted too far to the right.

- Reposition the graph's main visual axis to the true horizontal centre of the available commit workspace.
- Treat the main branch as the central vertical trunk.
- Reserve meaningful horizontal space on both sides for branch paths and commit badges.
- Calculate the graph position from the available workspace dimensions; do not use a brittle fixed left margin or hard-coded screen coordinate.
- Keep the graph centred as the window is resized.
- Account for the sidebar and any persistent workspace controls when calculating the usable area.

The graph should look balanced, not merely moved a few pixels left.

## 4. Bidirectional branch layout with side continuity

Branches must use both sides of the central main branch, but branch placement must respect branch ancestry and continuity.

### Initial side assignment

- Assign each top-level branch path a side: left or right of the central main branch.
- Use a deterministic, layout-aware rule based on the existing graph topology, available space, and collision constraints.
- Do not randomly change a branch's side between renders.
- Keep the main branch as the central trunk.

### Mandatory parent-to-child side inheritance

**A sub-branch must remain on the same side as the branch from which it originates.**

For example:
- If `feature/A` branches off the main branch on the left, its child branch `feature/A-child` must also extend on the left.
- If another branch is created from `feature/A-child`, that descendant must continue on the left.
- Apply the same rule to right-side branches and their descendants.
- Do not route a child branch across the central main trunk to the opposite side merely to fill empty space or balance the layout.
- Do not independently alternate the side of every branch or commit.
- Treat a branch family as a visually continuous group.

The side of a branch family should be inherited from its parent branch, not recalculated independently for each descendant.

### Merge and exceptional topology

- Preserve the actual parent/child and merge relationships from the existing graph data.
- A merge commit must remain connected to its real parent paths.
- Do not move a branch family to the other side just because it participates in a merge.
- Route merge connectors cleanly while preserving each branch family's established side wherever the existing graph topology permits.
- If a rare graph topology makes strict same-side routing geometrically impossible, preserve the real connections and use the smallest clear local routing adjustment. Never invent a relationship or silently flip an entire branch family.

### Distribution

- Use both sides throughout the graph where the repository topology provides independent branch families.
- Balance top-level branch families across the left and right where possible.
- Do not sacrifice parent-to-child continuity for visual symmetry.
- Keep branch paths separated and avoid unnecessary crossings.

## 5. Attach commit-description badges on BOTH sides

Every displayed commit badge must be anchored to its corresponding real commit node using a thin connector stem. Distribute badges across both sides of the centred graph according to their branch family's assigned side.

### Left-side badges

- Commits belonging to left-side branch families should have their badges extending towards the left.
- Draw a short, clean connector from the actual node towards the left.
- Place the badge at the outer end of that connector.
- Keep the badge associated with its actual commit node.

### Right-side badges

- Commits belonging to right-side branch families should have their badges extending towards the right.
- Draw a matching connector from the actual node towards the right.
- Place the badge at the outer end of that connector.
- Keep the badge associated with its actual commit node.

### Critical positioning rules

- Do not put all badges on the left.
- Do not put all badges on the right.
- Do not randomly alternate badges from the same branch family across opposite sides.
- A badge must follow the side of its branch family.
- Child-branch badges must remain on the inherited side of their parent branch.
- A badge must never be attached to a different commit merely because that location is visually convenient.

The intended visual metaphor is a tree: the central graph is the trunk, branch paths extend outward, and compact commit badges appear like fruit attached to the appropriate branch by thin stems.

## 6. Collision-free badge placement — no overlapping badges

**No commit-description badge may overlap another commit badge.** This is a hard visual requirement, not a best-effort preference.

Implement frontend collision detection and layout adjustment for all visible badges.

### Collision rules

- Detect intersections between badge bounding boxes.
- Include badge padding, borders, and any relevant visual effects in the collision bounds.
- Prevent badges from overlapping vertically or horizontally.
- Prevent badges from covering commit nodes, branch paths, connector stems, or important graph controls.
- Avoid placing a badge over another branch family's path.
- Keep readable gaps between neighbouring badges.

### Placement strategy

Use a deterministic layout algorithm, not arbitrary CSS offsets:

1. Start from the actual commit node coordinate and its branch family's assigned side.
2. Calculate the badge's available width based on the workspace and side.
3. Estimate or measure the badge's rendered dimensions.
4. Check the proposed badge rectangle against already placed badges and protected graph elements.
5. If a collision is detected, move the badge to the nearest suitable vertical lane or adjust its connector routing while keeping it on the correct side.
6. Recheck the new position and repeat until it fits or a responsive fallback is required.
7. Keep the badge visually associated with its original commit node using a clear connector.

### Preserve node association

- Prefer keeping badges vertically aligned with their commit nodes.
- If two nearby commits make exact alignment impossible without overlap, apply a small controlled vertical offset to one badge.
- When a badge is vertically offset, draw a clean elbow/leader connector back to its exact commit node so the association remains unambiguous.
- Do not move the actual commit node or alter graph topology to solve badge collisions.
- Do not solve collisions by hiding badges or allowing them to overlap.

### Dense histories

- For dense commit histories, use multiple orderly badge lanes on the same side.
- Keep lane spacing consistent.
- Use compact badge widths and clean truncation before allowing overlap.
- Preserve the side inherited from the branch family even when a badge moves to another lane.
- Ensure connectors remain readable and do not cross unrelated connectors unnecessarily.

## 7. Connector and badge styling

### Connector stems

- Use thin, restrained lines, approximately 1–2 CSS pixels at normal scale.
- Use the actual associated branch/commit colour for the connector.
- Connect precisely to the corresponding commit node.
- Use clean horizontal stems where possible.
- Use a small elbow/leader only when a badge needs a collision-avoidance offset.
- Avoid unnecessary decorative curves.
- Do not let stems cross unrelated nodes, labels, or branch paths.
- Keep connectors visible against the dark background without overpowering the graph.

### Commit badges

- Use a compact dark surface consistent with GitFloat's existing theme.
- Add a subtle border or accent in the associated branch colour.
- Keep badge height, padding, radius, and typography consistent on both sides.
- Show the commit subject/description in a readable single-line presentation where practical.
- Truncate long descriptions with an ellipsis instead of allowing badges to grow without limit.
- Preserve the full commit description for the details panel.
- Avoid oversized pills, excessive glow, large shadows, or bright filled backgrounds.
- Ensure text remains legible in both dark and light themes if both themes are supported.

The badges should feel attached to the graph, not like floating labels or two unrelated columns.

## 8. Interactive commit-details panel

Clicking any badge, whether it is on the left or right, must open the same style of compact commit-details component for that exact commit.

Display only values already available to the frontend, such as:

- Full commit subject/message
- Full commit hash
- Author name
- Commit date and time
- Branches, tags, or references associated with the commit, where available
- Other relevant commit metadata already supplied to the frontend

### Interaction and presentation

- Use a compact floating popover or details panel with a dark elevated surface.
- Use a subtle accent matching the selected commit's branch colour.
- Provide a clear information hierarchy with readable labels and values.
- Include a close control.
- Close on outside click and Escape.
- Position the panel intelligently so it does not clip outside the application viewport.
- Support keyboard access and visible focus states.
- Ensure selecting another badge updates the panel to the newly selected commit.
- Preserve any existing commit-selection behaviour and context-menu behaviour.

Do not fabricate metadata. If a field is unavailable in the existing frontend data, omit it. Do not add backend endpoints or expand IPC contracts to obtain it.

## 9. Preserve graph correctness and existing behaviour

The redesign is visual only. Preserve:

- Commit ordering and vertical ordering
- Actual commit identities
- Parent/child relationships
- Branch ancestry and branch-family continuity
- Merge relationships and merge nodes
- Branch paths and branch references
- Remote branch visibility
- Branch filtering
- Existing branch colours and colour-token mapping
- Commit selection and navigation
- Existing context menus
- Existing keyboard navigation
- Existing hover/focus behaviour where applicable

Do not create, remove, reorder, or relink commits. Do not infer or invent branch relationships.

## 10. Responsive layout and collision handling

- Keep the graph centred at different window sizes.
- Keep badges on both sides whenever the available width allows it.
- Preserve branch-family side inheritance at every supported desktop width.
- Reduce badge maximum width or adjust connector lengths before allowing overlap.
- Use additional badge lanes when the history is dense.
- Prevent badges from covering commit nodes or important branch paths.
- Prevent horizontal overflow and clipping.
- Recalculate layout when the workspace size changes.
- Avoid layout flicker and unnecessary re-rendering.
- Respect reduced-motion preferences; any transitions should be subtle and non-essential.

If the viewport becomes too narrow to show the full two-sided composition comfortably, use a deliberate responsive fallback that preserves the graph and keeps commit details accessible. Do not silently force every badge onto one side or flip child branches to the opposite side in the normal desktop layout.

## 11. Strict frontend-only boundary

### Allowed changes

Only make focused changes to frontend code, such as:

- Frontend graph/workspace components
- Frontend layout and positioning calculations
- SVG rendering and path/connector placement
- Frontend CSS/design tokens as needed
- Frontend interaction state for the selected commit and details panel
- Frontend tests for the changed rendering and interactions

### Forbidden changes

Do **not** modify:

- Backend Git service or repository logic
- Backend graph calculations or graph data generation
- Commit retrieval or history traversal
- Backend data structures or schemas
- IPC channel names, payloads, or handlers
- Preload APIs or exposed bridge contracts
- Database logic
- Branch allocation or branch-colour allocation logic
- Git commands or repository operations
- Any unrelated application feature

Use the commit and graph data already supplied to the frontend. If a requested metadata field is not already available, omit it rather than changing backend or IPC code.

## 12. Implementation approach

Work incrementally:

1. Map the existing frontend graph and commit-row rendering flow.
2. Identify existing node coordinates, branch ancestry, parent relationships, and branch colour values already available to the frontend.
3. Centre the graph using responsive frontend layout calculations.
4. Implement deterministic side assignment for top-level branch families.
5. Ensure every child/sub-branch inherits its parent branch family's side.
6. Add a deterministic two-sided badge-placement calculation based on real commit nodes and inherited branch sides.
7. Implement collision detection and multiple badge lanes so no badges overlap.
8. Render branch-coloured connector stems between each node and its badge, using elbow connectors only when a badge is offset.
9. Render compact badges on both sides.
10. Add the interactive commit-details panel using existing frontend metadata.
11. Add responsive behaviour and verify branch-family continuity at different window sizes.
12. Verify that all existing graph and repository interactions still work.
13. Run the relevant frontend lint, type-check, unit tests, and build commands available in the project.

Do not broaden the scope or refactor unrelated components.

## 13. Verification checklist

Before finishing, verify all of the following:

- [ ] The graph is visually centred in the available workspace.
- [ ] The main branch remains the central vertical trunk.
- [ ] Independent branch families use both left and right sides where topology allows.
- [ ] A branch assigned to the left remains on the left.
- [ ] Every child/sub-branch inherits the side of its parent branch.
- [ ] Descendants do not unexpectedly cross the central trunk to the opposite side.
- [ ] Merge relationships remain accurate.
- [ ] Commit-description badges appear on both sides.
- [ ] Every badge is connected to its exact commit node by a thin stem.
- [ ] Badges follow their branch family's side.
- [ ] No two badge bounding boxes overlap.
- [ ] Badges do not cover graph nodes or important branch paths.
- [ ] Dense histories use orderly lanes and remain readable.
- [ ] Each badge displays the correct commit description.
- [ ] Long descriptions are truncated cleanly.
- [ ] Clicking a left-side badge opens the correct commit details.
- [ ] Clicking a right-side badge opens the correct commit details.
- [ ] The details panel displays only real, available metadata.
- [ ] Outside click and Escape close the details panel.
- [ ] Commit order, branch paths, and merge relationships remain unchanged.
- [ ] Branch filters and remote-branch visibility still work.
- [ ] Existing context menus and keyboard interactions still work.
- [ ] The layout responds correctly to window resizing.
- [ ] No backend, IPC, preload, database, or Git-service files were changed.
- [ ] Relevant frontend checks pass.

## 14. Final report

When implementation is complete, report:

1. The frontend files changed.
2. How graph centring and two-sided badge placement work.
3. How branch-side inheritance keeps child branches on their parent's side.
4. How collision detection and badge lanes prevent overlap.
5. How badge-to-node associations are preserved.
6. How the commit-details panel obtains its information.
7. Tests, lint, type-check, and build commands run, with their actual results.
8. Explicit confirmation that no backend, IPC, preload, database, or Git logic was changed.

If any requirement cannot be completed without crossing the frontend-only boundary, stop at that point, explain the limitation, and do not make a backend change.
