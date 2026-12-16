# Phase 2: Bidirectional Branch Layout & Side Continuity

> **Master Plan:** [GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md](../plan/GITFLOAT_PHASE_2_MASTER_IMPLEMENTATION_PLAN.md)  
> **Covers Spec Sections:** §4 (Initial side assignment, Mandatory parent-to-child side inheritance, Merge & exceptional topology, Distribution), §9 (Graph correctness)  
> **Dependencies:** Phase 1

---

## 1. Objective

Implement deterministic bidirectional branch placement around the central main-branch trunk (`x = 0`) such that top-level branch families are balanced across left and right sides, while **every child/sub-branch strictly inherits and remains on its parent branch family's side**.

---

## 2. Affected Frontend Components

- `src/webview/graph.ts` (`Branch` class, `Vertex` class, `Graph.determinePath`, `Graph.loadCommits`)

---

## 3. Implementation Steps

1. **Add explicit side ownership to `Branch` (`src/webview/graph.ts`):**
   - Introduce `BranchSide = -1 | 0 | 1` (`-1` = left, `0` = central main trunk, `1` = right) on `Branch` (e.g., `side: BranchSide`, `getSide()`, `setSide()`).
   - Ensure the primary trunk branch (`this.branches.length === 0`, `x = 0`) has `side = 0`.

2. **Deterministic top-level branch side assignment (`src/webview/graph.ts`):**
   - When a new branch originates directly from the central trunk (`side === 0`) or is a disconnected top-level root, assign it deterministically to `-1` (left) or `+1` (right) using `nextBranchSide` (or topology-aware left/right load balancing) so independent branch families use both sides of the trunk.
   - Ensure the assignment is 100% deterministic for a given commit/branch dataset (no randomness between renders).

3. **Enforce mandatory parent-to-child side inheritance (`src/webview/graph.ts`):**
   - When `determinePath(startAt)` starts a branch from a vertex that already belongs to a branch (`parentBranch = vertex.getBranch()`), or connects to an existing non-trunk parent branch (`parentVertex.getBranch()`):
     - If that originating/family branch has `side !== 0` (`-1` or `+1`), the child/sub-branch **must inherit that exact `side`** (`-1` stays `-1`, `+1` stays `+1`).
     - Pass the inherited `side` to `Vertex.getNextPoint(preferredSide)` so all lane allocations for that child branch stay strictly on the inherited side of `x = 0` (`x < 0` for left, `x > 0` for right).
   - Do **not** toggle `nextBranchSide` when spawning a sub-branch that inherited its side from a non-trunk parent branch.
   - Never route a child branch across `x = 0` to the opposite side merely to fill empty space.

4. **Handle merges and exceptional topologies cleanly (`src/webview/graph.ts`):**
   - In the merge branch path (`vertex.isMerge() && !vertex.isNotOnBranch() && !parentVertex.isNotOnBranch()`):
     - Preserve real parent/child and merge connections.
     - Keep both participating branch families on their established sides; never flip an entire branch family because it participates in a merge.
     - Choose `mergeSide` from the originating vertex/branch side first, falling back to `parentVertex`'s branch side if the merge originates on the central trunk (`x === 0`).
     - Only if a rare topology makes strict same-side lane allocation geometrically impossible, use the smallest local routing adjustment while keeping the branch family's `side` intact.

5. **Preserve existing graph queries & colours (`src/webview/graph.ts`):**
   - Keep `getVertexColours()`, `getMutedCommits()`, `dropCommitPossible()`, `getFirstParentIndex()`, `getAlternativeParentIndex()`, `getFirstChildIndex()`, `getAlternativeChildIndex()`, and `config.colours` allocation unchanged.

---

## 4. Acceptance Criteria

- [ ] The main branch remains the central vertical trunk (`x = 0`, `side = 0`).
- [ ] Independent top-level branch families are distributed deterministically across both left (`x < 0`) and right (`x > 0`) sides when topology allows.
- [ ] Every child/sub-branch (and its descendants) inherits the side of its parent branch and stays on that side.
- [ ] No child branch crosses the central trunk to the opposite side just to balance space.
- [ ] Merge commits connect accurately to all real parent commits without flipping branch families.
- [ ] `Graph` query methods and branch colour mappings produce identical topological results.
- [ ] `npm run build:webview` succeeds with zero TypeScript errors.
