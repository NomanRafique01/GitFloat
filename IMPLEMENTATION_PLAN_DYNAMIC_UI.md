# GitFloat — Dynamic UI Retrofit Implementation Plan

Status: planning only. No source file, branch, or commit is changed by this plan.

## Table of contents

1. [Scope and framework](#scope-and-framework)
2. [How the dynamic-ui-retrofit method applies](#how-the-dynamic-ui-retrofit-method-applies)
3. [Phase 2 audit method](#phase-2-audit-method)
4. [Inventory of hardcoded UI values](#inventory-of-hardcoded-ui-values)
5. [Possibly intentional values — confirmation required](#possibly-intentional-values--confirmation-required)
6. [Out of scope](#out-of-scope)
7. [Conversion plan, ordered by risk](#conversion-plan-ordered-by-risk)
8. [Design rules](#design-rules)
9. [Verification plan](#verification-plan)
10. [Git workflow](#git-workflow)
11. [Rollback plan](#rollback-plan)
12. [Approval gate](#approval-gate)

## Scope and framework

GitFloat is an Electron desktop app with an HTML/CSS/TypeScript renderer and a
Node/Electron main process. The UI is composed of:

- electron/main.cjs for native BrowserWindow creation and Float/overlay mode.
- src/index.html for the app shell, toolbar, graph host, welcome screen, and
  overlay controls.
- App-owned CSS in src/styles/ (tokens.css, chrome.css, shell.css,
  toolbar.css, main.css, base.css, overlay.css, graph-theme.css, and
  welcome.css).
- The ported Git Graph renderer in src/webview/, whose compiled styles are
  copied to dist/webview/styles/ by tools/copy-webview.cjs.

The current repository already has unrelated working-tree changes in
src/styles/graph-theme.css and src/webview/main.ts. This plan does not
overwrite, revert, or include them in any implementation step. The existing
.agents/skills/dynamic-ui-retrofit/ directory was read but not changed.

## How the dynamic-ui-retrofit method applies

### Boundary test

Before changing any line, apply this test:

> If removing or changing the line changes what happens when the user
> interacts with GitFloat — a click handler, save, data calculation, IPC call,
> state transition, or feature outcome — it is logic and must remain untouched.
> If it changes only how large or where something is drawn, it is layout and is
> eligible for this retrofit.

Therefore this work may change CSS sizing, layout constraints, responsive
breakpoints, asset representation, native window sizing, and renderer geometry
used only to draw the graph. It must not change Git commands, commit/branch
calculations, IPC payloads, persistence semantics, event-handler actions,
validation, data models, or feature outcomes.

### Phase 1 — Freeze scope and branch

The skill requires an isolated branch before implementation. The proposed name
is dynamic-ui-retrofit; it has **not** been created because this request is
planning-only. The branch will be created only after approval. The branch and
commit description will repeat the boundary above.

GitFloat mapping: branch creation is repository workflow only; no source folder
is changed in this phase.

### Phase 2 — Audit before converting

The Electron/web-app detection patterns from references/web-based-apps.md were
applied by reading the code:

- literal BrowserWindow dimensions and minimums;
- saved bounds or display/work-area handling;
- fixed structural CSS widths/heights, absolute/fixed positioning, and
  one-resolution breakpoints;
- hard-coded typography and graph/badge geometry;
- raster UI icons and background images;
- Float/overlay viewport and control-position assumptions.

The complete inventory is below. Ambiguous fixed values are separated into a
confirmation list instead of being converted by assumption.

GitFloat mapping: electron/main.cjs; app-owned src/styles/; src/index.html;
renderer layout code in src/webview/main.ts, graph.ts, and badgeLayout.ts; and
the Float glue in src/webview/shell.js. Legacy src/webview/styles/ is inventoried
for awareness but is treated as vendored input: do not edit it or vendor_lib;
prefer app-owned overrides.

### Phase 3 — Convert pattern by pattern

Each approved inventory item gets the smallest before/after change supported by
the web-app reference. No refactor, rename, or cleanup is bundled with a
conversion. CSS tokens are introduced first; then structural CSS; then the
renderer’s layout-only measurements; then native window/overlay sizing; then
assets. Any item that fails the boundary test is left alone.

### Phase 4 — Verify

Every changed line is reviewed as layout/sizing/asset-only. The dimension matrix,
live-resize and multi-monitor checks, icon-fidelity checks, and full feature
smoke test in Verification plan are required. A failure rolls back the
smallest commit rather than changing logic to mask it.

## Phase 2 audit method

The audit searched the app-owned CSS and renderer/native sources for the
reference patterns, then inspected the DOM in src/index.html:

~~~
.app-shell
  .topbar + .workspace
    .sidebar + .main-content
      #gg-root > #view
        #controls
        #graph-scroll
          #scrollShadow
          #content
            #commitGraph
            #commitBadges
            #commitTable
          #footer
      #welcome-overlay
      #overlay-controls
~~~

#view and #graph-scroll are already flex/scroll boundaries from the recent
scrollbar retrofit. src/index.html links app-owned CSS before the copied
dist/webview/styles/*.css and then loads toolbar.css, graph-theme.css,
overlays-theme.css, and overlay.css; this makes app-owned overrides the safe
place to retrofit legacy renderer styling without editing vendored sources.

## Inventory of hardcoded UI values

The table contains 72 structural/layout entries. Individual 13–18px glyphs,
strokes, borders, and hit-target dimensions are counted separately as
possibly-intentional below rather than treated as viewport assumptions.

| # | File / line | Pattern found | Element affected | Proposed dynamic replacement |
|---:|---|---|---|---|
| 1 | electron/main.cjs:317-321 | BrowserWindow width 1380, height 860 | Main window initial size | Use a percentage of the selected display work area, clamped by approved minimums. |
| 2 | electron/main.cjs:320 | minWidth 780 | Main window minimum | Derive from the minimum readable toolbar/sidebar composition; confirm the floor before changing. |
| 3 | electron/main.cjs:321 | minHeight 560 | Main window minimum | Derive from topbar + controls + usable graph + statusbar; keep a sensible accessible floor. |
| 4 | electron/main.cjs:326-327 | frame:false, hasShadow:false | Custom-chrome main window | Preserve custom chrome; verify at DPI scales rather than changing behavior. |
| 5 | electron/main.cjs:122-136 | Overlay uses screen.getPrimaryDisplay() | Float window display selection | Base overlay bounds on the display containing the active/main window, with work-area clamping. |
| 6 | electron/main.cjs:211-224 | Overlay width/height equal the entire work area; resizable:false | Float/overlay window | Keep intentional full-work-area Float semantics, but use the active display’s work area and DPI-safe bounds. |
| 7 | electron/main.cjs:216-219 | transparent:true, backgroundColor:'#00000000' | Float/overlay composition | Flag for confirmation: transparency is a Float feature, not an ordinary responsive-window defect. |
| 8 | electron/main.cjs:149-155 | Display-metrics listener only resizes overlay | Float moved/rescaled between displays | Recompute the active display/work area on relevant metrics changes; do not alter click-through/topmost logic. |
| 9 | electron/main.cjs (no saved-bounds code found) | Main-window bounds are not persisted/restored | Startup and relaunch placement | Decide whether adding bounds persistence is allowed; it crosses into state management unless an existing bounds store is supplied. |
| 10 | src/styles/tokens.css:48 | --topbar-height:36px | Top application header | Replace with a root scale token using clamp()/rem, preserving the current visual target. |
| 11 | src/styles/tokens.css:49 | --sidebar-width:204px | Workspace grid sidebar column | Use a clamped responsive width and a measured content-collapse threshold. |
| 12 | src/styles/shell.css:14-18 | .app-shell full-height grid with fixed topbar token | Whole app shell | Keep 100% sizing; make row sizing derive from the responsive topbar token. |
| 13 | src/styles/shell.css:39-61 | Topbar gaps/padding and hard-coded brand/menu type sizes | .topbar, brand, menu items | Convert spacing/type to shared tokens and flexible gaps; preserve drag/no-drag regions. |
| 14 | src/styles/shell.css:64-89 | Window control width 44px, icon 14px | Minimize/maximize/close controls | Keep accessible hit target as a token; scale icon and hit target together, subject to confirmation. |
| 15 | src/styles/shell.css:178-260 | Theme/button heights 32px, fixed paddings and type sizes | Sidebar/theme/action buttons | Use button control tokens with clamp() and content-driven width. |
| 16 | src/styles/shell.css:291-343 | Sidebar item min-height 40px, padding, icon sizes | Navigation rail | Tokenize row/hit-target spacing; keep a minimum usable target. |
| 17 | src/styles/shell.css:386 | .sidebar-motif height 56px | Sidebar footer decoration | Use a proportional/clamped decorative height or allow intrinsic aspect-ratio sizing. |
| 18 | src/styles/shell.css:454-480 | Absolute full-window welcome overlay and panel max-width 520px, padding 36px | Welcome screen | Keep absolute overlay semantics, but use min(), clamp(), and responsive grid minmax values. |
| 19 | src/styles/shell.css:512-554 | @media (max-width:1100px) collapses sidebar | Sidebar collapse | Replace laptop-sized breakpoint with measured container/content threshold. |
| 20 | src/styles/main.css:10 | @container graphpane (max-width:680px) | Graph/table column hiding | Base the decision on measured content fit; retain as a container query with an approved threshold. |
| 21 | src/styles/main.css:16 | @container workspace (max-width:760px) | Welcome grid collapse | Use content-fit threshold rather than a presumed device width. |
| 22 | src/styles/main.css:21-34 | @media 1024px/768px, rail 54px, details mobile mode | Graph/details responsive behavior | Convert to container queries or measured thresholds; preserve details feature behavior. |
| 23 | src/styles/toolbar.css:50-64 | #controls padding 10px 16px, gap 10px, font .8125rem | Second header toolbar | Tokenize spacing/type and let wrapping be content-driven. |
| 24 | src/styles/toolbar.css:71-84 | Toolbar controls min-height 34px, padding 5px 10px | Repo/branch/show-remote controls | Use shared control tokens and min/max content sizing. |
| 25 | src/styles/toolbar.css:124-158 | Dropdown height 24px, arrow offsets 9px/5px | Branch/repo dropdowns | Tokenize control height and center the arrow with flex/transform rather than fixed offsets. |
| 26 | src/styles/toolbar.css:174-204 | Action buttons 34px × 34px | Find/terminal/settings/fetch/refresh | Use an icon-button token with a clamped accessible hit target. |
| 27 | src/styles/toolbar.css:263-284 | Statusbar height 32px, padding 0 16px, fixed gaps | Footer/status bar | Use a clamped statusbar token and flexible text truncation. |
| 28 | src/styles/overlays-theme.css:208-220 | Overlay media query at 768px | Overlay controls/statusbar spacing | Replace with measured overlay-control fit thresholds. |
| 29 | src/styles/overlay.css:38-52 | Overlay forces 100vw × 100vh and scrolls #view | Float graph viewport | Preserve full-screen Float intent, but align the CSS viewport with native work-area bounds and current scroll container. |
| 30 | src/styles/overlay.css:141-149 | .overlay-controls top:56px; right:16px | Float control pill | Use safe-area/token offsets and viewport clamping; restore saved position after measuring its own bounds. |
| 31 | src/styles/overlay.css:171-176 | Overlay pill font 12px, padding 7px 12px | Float controls | Use shared type/spacing tokens and content-based sizing. |
| 32 | src/styles/graph-theme.css:20-28 | Graph table row height/line-height 30px | Commit rows and graph y alignment | Derive both CSS row height and renderer grid.y from one root metric; preserve the current value as the default. |
| 33 | src/styles/graph-theme.css:50-69 | Badge padding, 12.5px font, 22px line-height | Commit badges | Use root type/row tokens and available-width constraints. |
| 34 | src/styles/graph-theme.css:123-146 | Ref pills height 18px, max widths 195px/170px | Branch/tag/stash pills | Use ch/clamp-based max widths tied to available badge width. |
| 35 | src/styles/graph-theme.css:159-170 | Popover cap min(380px, calc(100% - 16px)) | Commit badge details popover | Retain min() pattern but move cap/gutter to tokens and verify narrow-window flipping. |
| 36 | src/styles/graph-theme.css:182-193 | Docked details height clamp(280px,42vh,380px) | Docked commit details panel | Replace magic limits with viewport-relative tokens while respecting the stored panel preference. |
| 37 | src/styles/graph-theme.css:599-615 | Tooltip offsets/sizes and 12px font | #graphTooltip | Use viewport/content-relative max width, logical offsets, and type tokens. |
| 38 | src/styles/graph-theme.css:519-540 | Anchored dialog cap min(370px, calc(100% - 16px)) | Branch/tag action dialog | Use shared popover width/gutter tokens and collision-aware placement. |
| 39 | src/styles/graph-theme.css:866-925 | Loading frame padding 18px 28px, 1rem, spinner 26px | Main loading state | Keep the deliberate card treatment; scale padding/type from tokens and preserve light-theme shadow policy. |
| 40 | src/styles/welcome.css:2-12 | Welcome grid min columns 260px/300px, max width 1100px, copy 510px | Welcome panel | Use minmax(0,1fr) plus min()/clamp and measured collapse. |
| 41 | src/styles/welcome.css:19-22 | Preview SVG max-height 390px | Welcome topology preview | Use aspect-ratio and viewport/container-relative max-height. |
| 42 | src/webview/styles/main.css:20-30 | Legacy #view fixed to all viewport edges with its own scroll | Vendored graph host | Do not edit this source; override from app-owned CSS so #graph-scroll remains the only graph scroller. |
| 43 | src/webview/styles/main.css:778-843 | Legacy controls padding-right 132px/162px, absolute right offsets 100/70/40/10px | Vendored toolbar action layout | Override with the app-owned flex toolbar already present; do not change vendored files. |
| 44 | src/webview/styles/main.css:264-276 | Column breakpoints 775/850/700px and max widths | Vendored commit table | Replace only via app-owned overrides/container queries if still active; preserve table data/layout semantics. |
| 45 | src/webview/styles/main.css:753-769 | Legacy main loader padding 48px 20px, font 13.5px | Main loading frame | Override with app-owned loading-state rules; leave vendored source untouched. |
| 46 | src/webview/styles/main.css:312-340 | Docked CDV fixed edges and 32px/24px controls | Commit details panel | Override structural sizing from app-owned CSS; preserve docking behavior. |
| 47 | src/webview/styles/dialog.css:1-29 | Dialog fixed positioning and width/max-width 360px | General dialogs | Add app-owned responsive max-width/viewport gutters; do not edit vendored CSS. |
| 48 | src/webview/styles/findWidget.css:1-49 | Fixed top/right, width 201px/159px, height 34px | Find widget | Use min()/max-width and measured toolbar anchoring through app-owned overrides. |
| 49 | src/webview/styles/settingsWidget.css:1-17 | Fixed top/right, width 400px, min-height 146px | Settings widget | Use viewport-relative max-width, intrinsic height, and safe offsets. |
| 50 | src/webview/styles/dropdown.css:1-151 | Dropdown height 26px, fixed arrow offsets and option padding | Dropdown menus | Tokenize control metrics and use flex centering for indicators. |
| 51 | src/webview/styles/contextMenu.css:1-55 | Absolute menu and fixed check/icon offsets | Context menus | Keep event-relative placement; use viewport clamping and logical spacing via app overrides. |
| 52 | electron/backend/config.ts:292, bootstrap.ts:136 | Graph defaults {x:16, y:24, offsetX:16, offsetY:12, expandY:250} | Renderer graph grid | Treat as layout defaults; derive effective values in renderer from root metrics without changing commit/topology logic. |
| 53 | src/webview/main.ts:809-813 | Empty-table fallback grid.y = 30 | Graph row spacing during layout | Read the shared row token/root metric; use 30 only as the fallback default. |
| 54 | src/webview/graph.ts:545-556 | Node height 26, path extents ±6 | Badge/vertex geometry | Derive from the same row/badge metric; keep collision hit padding separately tokenized. |
| 55 | src/webview/main.ts:839-855 | Badge estimates 64..320, ref cap 230, subject 105..215, total 104..460, maxBadgeWidth:460 | Commit badge width | Compute from available content width/root font metrics with sensible min/max limits. |
| 56 | src/webview/badgeLayout.ts:76-82 | Edge/stem/gap defaults, min/max 64/380, workspace floor 240 | Badge collision layout | Derive limits from content width and root tokens; retain deterministic collision order. |
| 57 | src/webview/badgeLayout.ts:119-161 | Node box 12, elbow 6..12, vertical offset list, lane floor 48 | Badge stems/collision lanes | Scale geometry from badge/row tokens, preserving the algorithm and branch-side decisions. |
| 58 | src/webview/graph.ts:376-377, 612-618 | Initial/effective grid x 16, narrow minimum 8 | Horizontal graph lane spacing | Compute an available-width grid scale with tokenized min/max; preserve the existing line-rendering path. |
| 59 | src/webview/graph.ts:1084-1085 | Tooltip width max(180, min(available, 360)) | Graph tooltip card | Use a shared min()/viewport cap and content-relative gutter. |
| 60 | src/webview/graph.ts:350,1021,1129 | Circle radii 4/4.5/5/5.5 | Graph vertex visual/hit radius | Flag as likely intentional SVG geometry; confirm before changing. |
| 61 | src/webview/main.ts:2895-2900 | Details height constrained by window.innerHeight - 40, minimum 100 | Inline/docked commit details | Express the same safety rule with viewport tokens; do not change stored cdvHeight semantics. |
| 62 | src/webview/main.ts:2435-2445 | Popover gaps/margins 12/4/8px | Badge-details placement | Centralize spacing tokens and keep the existing flip/scroll behavior. |
| 63 | src/webview/settingsWidget.ts:583 | Inline table width 360px, font 12px | Settings issue configuration preview | Move presentation sizing to app-owned CSS and use a responsive max-width. |
| 64 | src/webview/shell.js:281-336, 556-565 | Saved overlay position/hook clamped with 8px/24px and window.innerWidth | Float controls and graph horizontal hook | Keep clamping behavior but base limits on the actual overlay/content rect and safe-area token. |
| 65 | src/styles/overlay.css:30-52 plus electron/main.cjs:122-135 | CSS/native overlay both assume full primary work area | Float mode viewport | Make the native and CSS bounds share one active-display/work-area contract. |
| 66 | src/index.html:8,31 and electron/main.cjs:170-176 | assets/icon.png used as favicon/brand and icon.ico/icon.png as native icon | Brand UI and app icon | Replace the in-window brand raster with inline SVG/sprite; retain platform app icon files if required by Electron packaging. |
| 67 | electron/main.cjs:170-176 | Platform app icon selects icon.ico/icon.png | Native taskbar/window icon | Keep platform packaging icon support; do not force an SVG where Electron/Windows requires ICO/PNG without approval. |
| 68 | src/styles/overlay.css:57-61,83-134 | Overlay-wide shadow/filter resets and glass blur | Float badges/tooltips/cards | Preserve visual Float mode, but verify blur/shadow and text remain legible at 100–200% DPI. |
| 69 | src/styles/chrome.css:512-554, src/styles/main.css:21-34, src/styles/overlays-theme.css:208-220 | Multiple independent responsive thresholds | Sidebar, graph/details, and overlay controls | Consolidate thresholds into measured container/ResizeObserver decisions, not one laptop width. |
| 70 | src/styles/*.css and src/webview/styles/*.css | Literal px typography (10–13.5px) and rem values not tied to a complete scale | Labels, badges, dialogs, widgets, status text | Introduce a small root type scale with rem/clamp() and preserve deliberately compact metadata styles. |
| 71 | src/webview/graph.ts:1003-1005,1096-1103 | Tooltip visibility uses fixed 4/5px viewport margins | Graph hover tooltip | Use a shared tooltip safe margin; preserve hover timing and content logic. |
| 72 | src/webview/main.ts:1798-1800,2832-2852 | Scroll-to-commit/details uses fixed 8/12/32px gaps | Graph navigation around commits/details | Tokenize visual gaps only; do not change which commit is selected or when scrolling occurs. |

## Possibly intentional values — confirmation required

These are not automatically defects and must not be changed without approval:

- 13–18px SVG icon and glyph dimensions, 1–2px strokes, 6–12px dots, and
  44px window-control hit targets: likely deliberate visual/accessibility sizes.
- The 30px commit row and 26px badge height: currently coupled to graph
  grid.y; changing one without the other would break alignment.
- Graph node radii and stem offsets in graph.ts/badgeLayout.ts: visual topology
  geometry, not viewport sizing.
- frame:false, hasShadow:false, transparent overlay, alwaysOnTop, and
  non-resizable full-work-area Float mode: product behavior/visual chrome that
  may be intentional.
- icon.ico/icon.png as native application icons: Windows/Electron packaging
  may require raster formats even if in-window UI icons move to SVG.
- Existing content caps such as 380px/370px popovers, 360px dialogs, and 400px
  settings: these may be readability limits; convert the viewport relationship,
  not necessarily the cap itself.
- Compact metadata type sizes and the loading spinner’s 16/18/26px sizes:
  likely deliberate hierarchy and perceived animation size.
- Full-screen overlay 100vw/100vh and display-work-area sizing: likely the
  definition of Float mode; only the display-selection/DPI assumptions are
  candidates for change.

## Out of scope

- electron/backend/*, electron/services/*, Git command construction,
  repository/commit/branch data, IPC handlers and payloads, and persistence
  semantics are logic/data and remain unchanged.
- src/webview/main.ts event-handler bodies, action callbacks, commit/branch
  calculations, state transitions, and feature decisions remain unchanged.
- src/webview/graph.ts topology construction, parent/child relationships,
  branch traversal, line-routing decisions, hover content, and tooltip timing
  remain unchanged; only draw-time dimensions may be made responsive.
- vendor_lib is not read for modification and will not be changed.
- The copied/ported src/webview/styles/*.css is treated as vendored input;
  use app-owned overrides rather than editing it directly.

## Conversion plan, ordered by risk

1. **Token-only CSS pass (lowest risk).** Add a small scale in tokens.css:
   root spacing, control heights, type sizes, row height, sidebar width,
   popover gutters, and icon/control hit targets. Replace only app-owned CSS
   literals whose role is already clear; leave intentional micro-geometry in
   the confirmation list.
2. **Structural flex/grid pass.** Keep .app-shell, .workspace, #view,
   #controls, #graph-scroll, #content, and .statusbar content-driven.
   Replace fixed structural heights/paddings with tokens, minmax(0, 1fr),
   min(), max(), and clamp(). Keep the graph scrollbar boundary intact.
3. **Measured responsive thresholds.** Replace the 1100/1024/768/760/680
   assumptions with container queries where CSS is sufficient. Where a
   decision depends on actual text/control fit, use a ResizeObserver on the
   owning container, not a global laptop breakpoint. Collapse only when the
   measured content no longer fits.
4. **Popover/dialog/widget containment.** Add app-owned responsive caps and
   viewport gutters using min()/max-width; preserve existing collision
   placement, flipping, scrolling, and click behavior. Verify find, settings,
   context menus, dialogs, commit popovers, graph tooltip, and docked CDV at
   minimum sizes.
5. **Graph row and badge metrics (higher risk).** Establish one renderer-visible
   row metric from the root scale/computed style. Use it for CSS rows, grid.y,
   badge height, and graph height. Derive badge estimate/max widths from
   #content/#graph-scroll available width and root font metrics, with min/max
   caps. Preserve computeBadgeLayout ordering, branch side selection, stems,
   and all commit/topology logic.
6. **Resize and DPI re-render.** Extend the existing resize observation in the
   renderer to schedule a layout-only graph render when the content width or
   devicePixelRatio changes. Coalesce events with requestAnimationFrame, close
   or reposition only visual overlays as existing code does, and preserve the
   recent line-rendering/snap fixes. Do not send new IPC or alter data.
7. **Native main-window sizing/clamping.** Use the active display’s work area
   for a proportional initial size and clamp minimums/maxima. If saved bounds
   are approved, clamp them through screen.getDisplayMatching() and the
   selected display work area before applying; otherwise do not introduce a new
   persistence mechanism under this UI-only scope.
8. **Float/overlay sizing.** Keep full-work-area transparent Float semantics,
   but use the active display and shared safe-area metrics. Clamp restored
   control positions after measuring their dimensions; base graph-hook limits
   on the content rect instead of only window.innerWidth. Preserve topmost,
   click-through, wheel capture, keyboard exit, and drag behavior.
9. **Icon fidelity.** Replace only in-window raster UI imagery (brand-icon)
   with inline SVG/sprite at the same accessible size. Keep native Windows/Electron
   package icons unless a platform-compatible SVG asset is explicitly approved.
   Verify sharpness at 200% scaling.
10. **Final override cleanup.** Confirm no app-owned rule is fighting the
    legacy copied styles, remove only obsolete responsive overrides made
    redundant by the new tokens/containers, and review every diff against the
    boundary test.

## Design rules

- All scalable sizes come from a small token set in tokens.css; use rem for
  typography and clamp() for spacing/widths with explicit min/max values.
- Sidebar and toolbar sizing is flexible and content-driven. Collapse at a
  measured content threshold, never because a breakpoint matches this laptop.
- Graph row height and badge widths derive from available width and root font
  size, with sensible lower/upper limits. CSS row height and renderer grid.y
  must share one source of truth.
- The main window opens at a percentage of the active display work area, with
  sensible minimums. Any approved saved bounds are clamped against
  screen.getDisplayMatching() and that display’s work area, including DPI and
  multi-monitor changes.
- Popovers, dialogs, tooltips, find, settings, and context menus use
  min()/max-width and viewport/content gutters; they flip or shift instead of
  overflowing.
- In-window UI icons become SVG. Native Windows/Electron package icons remain
  in their required format unless a compatible replacement is approved.
- A width or devicePixelRatio change schedules a layout-only graph re-render;
  commit/branch/topology data and existing line-rendering fixes are untouched.
- No source edit may change IPC, Git operations, persistence meaning, state
  transitions, event action bodies, or feature behavior.

## Verification plan

### Dimension and display matrix

Test the enforced minimum, approximately 1366×768, 1920×1080, ultrawide
3440×1440, and maximized. Repeat at Windows display scaling **100%, 125%,
150%, and 200%**. Test each of these by:

- dragging every window edge/corner during loading, graph rendering, open
  popovers, dialogs, find, settings, and Float mode;
- moving the window between monitors with different resolutions/scales;
- opening after a monitor/work-area change and restoring any approved saved
  bounds;
- zooming in on brand/UI icons and checking crisp SVG edges and consistent
  hit-targets;
- checking horizontal overflow, graph scrollbar ownership, badge collision,
  tooltip/dialog flipping, and docked details height.

### Functional smoke-test checklist

The following must behave exactly as before; only sizing/placement may differ:

- open project, choose project, recent project, invalid/non-repository error;
- repository dropdown, branch dropdown, show-remote-branches toggle, stashes,
  tags, and branch/tag context menus;
- graph drawing, line routing, current/head nodes, commit badges, badge stems,
  branch/ref pills, graph hover tooltip, and commit badge popover;
- commit details panel, docked/inline modes, resize divider, file tree,
  compare/code-review view, copy-hash/path actions, and scroll restoration;
- search/find widget, match navigation, regex/case options, and open-details;
- fetch, refresh, load-more, automatic loading, and all error/action dialogs;
- theme toggle (dark/light), light-theme contrast and no unintended shadow;
- Float mode, click-through/passthrough, wheel capture, graph horizontal drag,
  saved overlay control position, Esc/Ctrl+Shift+G exit;
- minimize, maximize/restore, close, topbar drag, and double-click maximize;
- all keyboard shortcuts, menus, saves, Git actions, IPC responses, and data
  flows.

## Git workflow

- After approval, create dynamic-ui-retrofit from the current base branch.
- Make small Conventional Commits grouped by one pattern: tokens, structural
  CSS, measured breakpoints, popover/widget containment, graph metrics, native
  window/Float bounds, and icons.
- Before each commit, run the boundary review and keep generated dist/
  output ignored/uncommitted as the repository requires.
- Do not touch vendor_lib, push, rewrite history, or mix unrelated fixes.

## Rollback plan

- Revert the latest pattern commit only; do not reset unrelated user work.
- If a renderer metric causes graph alignment or scrolling regressions, revert
  the graph-metrics commit and retain the lower-risk CSS/token commits.
- If native bounds or Float behavior regresses, revert that isolated main/overlay
  commit and keep renderer/CSS work.
- Restore the pre-retrofit CSS token values and remove only retrofit overrides;
  do not alter Git state, IPC contracts, data, or existing feature commits.
- Stop and ask for direction whenever an item fails the boundary test or a
  proposed bounds persistence change would require new state management.

## Approval gate

Implementation must wait for answers to these questions:

1. May the retrofit add persisted main-window bounds, or must it only improve
   the initial proportional size? No main-window bounds persistence currently
   exists in electron/main.cjs.
2. Should Float mode remain a non-resizable, transparent full-primary-work-area
   overlay, or should it support a resizable/windowed Float mode?
3. May the existing 30px row height, 26px badge height, graph radii, and compact
   metadata/icon sizes change when scaling, or are they deliberate visual
   constants to preserve?
4. Is replacing the in-window assets/icon.png brand image with inline SVG
   approved while retaining icon.ico/icon.png for native packaging?
5. Should the minimum window remain near 780×560, or may it be raised/lowered
   after measuring the toolbar/sidebar/content fit?
6. Is an app-owned override of the copied src/webview/styles/*.css acceptable,
   with the vendored source left untouched, or is the retrofit limited strictly
   to src/styles/ and renderer layout code?

Approval of this document is required before creating the branch or editing
source files.

