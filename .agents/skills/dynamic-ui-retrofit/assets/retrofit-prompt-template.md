# How to use this template

Fill in every `[BRACKETED]` placeholder. Pull the concrete detection
patterns and before/after conversions from the matching reference file
(`references/web-based-apps.md`, `references/windows-native.md`,
`references/qt-apps.md`, or `references/macos-apps.md`) into sections 2 and
3. Delete anything that doesn't apply rather than leaving placeholders.

---

```
[APP NAME] — Hardcoded-to-Dynamic UI Retrofit

CONTEXT
[APP NAME] (built with [FRAMEWORK]) currently has UI hardcoded to
[describe the hardcoded assumption, e.g. "a 1920x1080 laptop display, with
fixed pixel widths on the sidebar and toolbar and a literal window size set
at launch"]. This needs to become fully dynamic — scaling correctly to any
screen size, resolution, and DPI setting — WITHOUT changing any backend
logic, business logic, data handling, or existing functionality.

THE BOUNDARY (read first, applies to every change below)
   Only convert code that affects *how big or where something is drawn*.
   Do not touch: event handler bodies, business/validation logic, data
   models, file or network I/O, state management, or the functional
   outcome of any existing feature or keyboard shortcut. If a change would
   alter what happens when the user interacts with the app, it is out of
   scope for this task.

GIT WORKFLOW
   - Branch off [BASE BRANCH, e.g. "main"] as `[BRANCH NAME]`. Do all of
     this work there; do not touch [BASE BRANCH] until reviewed.

PHASE 1 — AUDIT FIRST
   Before changing any code, produce a full inventory of hardcoded layout
   values in the codebase (fixed window dimensions, fixed widths/heights on
   structural containers, absolute positioning, one-resolution breakpoints,
   raster-only icons). Present this inventory before converting anything.

PHASE 2 — CONVERT (minimal diff, pattern by pattern)
   For each item in the inventory, apply the smallest change that makes it
   dynamic. Do not refactor, rename, or "clean up" surrounding code while
   converting a layout value — one concern per edit.

   [Paste the specific before/after conversion table from the matching
   reference file here.]

PHASE 3 — VERIFY
   - Diff review: every changed line must be layout/sizing/asset, never a
     logic path. Flag anything in doubt rather than guessing.
   - Functional smoke test: every feature, click, save action, menu item,
     and keyboard shortcut that worked before must behave identically —
     only appearance/sizing should differ.
   - Dimension tests: minimum enforced window size, ~1366x768, ~1920x1080,
     ultrawide (~3440x1440); 100%/125%/150%/200% display scaling at each
     size; live resize by dragging edges; multi-monitor if available;
     icon crispness at the highest tested scale.

DELIVERABLES
   - All changes committed to `[BRANCH NAME]` only.
   - The Phase 1 audit inventory, as produced.
   - Screenshots at a few representative size/scale combinations.
   - Written confirmation that no backend logic, business logic, or
     existing feature behavior was changed — with the diff reviewed
     line-by-line against the boundary above.
```
