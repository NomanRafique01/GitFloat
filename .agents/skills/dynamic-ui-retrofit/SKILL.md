---
name: dynamic-ui-retrofit
description: Step-by-step method for converting an existing desktop app's hardcoded, screen-specific UI into one that scales on any screen size, resolution, and DPI setting — as a surgical, minimal-diff UI-layer retrofit that leaves backend logic, business logic, data handling, and existing functionality completely untouched. Covers auditing a codebase for hardcoded layout values (fixed pixel widths/heights, absolute positioning, literal window dimensions, one-laptop breakpoints, raster-only icons) across web-based desktop shells (Electron/Tauri/NW.js), Windows native apps (WPF/WinForms/WinUI), Qt apps, and macOS apps (AppKit/SwiftUI), the precise before/after conversion for each pattern, and a no-regression verification protocol. Use whenever a user says their app's UI is "hardcoded" to one screen/laptop and must become "dynamic"/"responsive" WITHOUT touching backend code or functionality, wants a precise/surgical fix not a rewrite, or asks for a prompt for an engineer or coding agent to do this conversion safely.
---

# Dynamic UI Retrofit

This is a **conversion** skill, not a greenfield design skill: the app
already exists and works. The job is to make its UI scale correctly on any
screen — precisely, with the smallest possible diff — while guaranteeing
that nothing about how the app behaves changes. If the goal were instead to
design a new responsive UI from scratch, use the `responsive-desktop-ui`
skill; this one is specifically for retrofitting existing hardcoded code.

## The non-negotiable boundary

Every change this skill makes must be a **UI-layer-only** change. Use this
test on every line before touching it:

> If removing/changing this line would change *what happens* when the user
> interacts with the app (a click handler's behavior, a save operation, a
> data calculation, an API call, a state transition) — **it's logic. Leave
> it alone.**
> If it only changes *how big or where something is drawn on screen* — it's
> layout. Safe to convert.

Explicitly out of scope, even if touched by the same file: event handler
bodies, business/validation logic, data models, file I/O, network calls,
state management, keyboard-shortcut *actions* (only their visual affordance,
never their behavior), and any existing feature's functional outcome.

## Methodology

### Phase 1 — Freeze scope and branch
- Create an isolated branch for this work before changing anything (ask the
  user for a branch name, or propose a clear one like `dynamic-ui-retrofit`
  if they don't give one).
- State the boundary above explicitly in the PR/commit description so
  reviewers know every change is layout-only.

### Phase 2 — Audit before converting anything
- Identify the framework (ask if unclear from context/files).
- Run the detection patterns from the matching reference file
  (`references/web-based-apps.md`, `references/windows-native.md`,
  `references/qt-apps.md`, or `references/macos-apps.md`) across the
  codebase to produce a full inventory of hardcoded layout values —
  fixed window dimensions, fixed widths/heights on structural containers,
  absolute positioning, one-laptop breakpoints, raster-only icons.
- Show this inventory before converting anything, so the scope of the
  change is visible up front rather than discovered mid-edit.

### Phase 3 — Convert, pattern by pattern, minimal diff
- For each item in the inventory, apply the exact before/after mapping from
  the matching reference file — the smallest change that makes that one
  value dynamic.
- Do not refactor, rename, reorganize, or "clean up" surrounding code while
  converting a layout value. Drive-by changes inflate the diff and are
  exactly where an accidental logic change slips in. One concern per edit.
- If a hardcoded value is ambiguous (might be intentional — e.g. a fixed
  icon size that's a deliberate design choice, not a layout bug), flag it
  and ask rather than guessing.

### Phase 4 — Verify: no regression, confirmed dynamic
- **Diff review:** every changed line should be classifiable as layout/
  sizing/asset, per the boundary test above. If a diff touches a handler
  body, a data path, or anything with functional effect, that's a scope
  violation — back it out of this change.
- **Functional smoke test:** every feature that worked before this change
  (every click, save, menu action, keyboard shortcut, data flow) must
  behave identically. Only appearance/sizing should differ.
- **Dimension test matrix:**
  - Window sizes: enforced minimum, ~1366x768, ~1920x1080, ultrawide
    (~3440x1440), maximized.
  - DPI/display scaling: 100%, 125%, 150%, 200%, at each size above.
  - Live resize by dragging edges/corners — layout recomputes smoothly,
    nothing clips or overlaps.
  - Multi-monitor: moved between displays of different resolution/scaling.
  - Icon fidelity: zoomed in at the highest tested scale, still crisp.

## Reference files

- `references/web-based-apps.md` — detection patterns + before/after
  conversions for Electron/Tauri/NW.js/CEF
- `references/windows-native.md` — detection patterns + before/after
  conversions for WPF/WinForms/WinUI
- `references/qt-apps.md` — detection patterns + before/after conversions
  for Qt Widgets/QML/PySide/PyQt
- `references/macos-apps.md` — detection patterns + before/after
  conversions for AppKit/SwiftUI
- `assets/audit-checklist.md` — copyable pre-conversion audit checklist
  (Phase 2 output format)
- `assets/retrofit-prompt-template.md` — fill-in-the-blank brief for handing
  this specific retrofit (not a new build) to an engineer or coding agent,
  with the no-backend-changes boundary built in
