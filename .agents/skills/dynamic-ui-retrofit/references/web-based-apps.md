# Web-based desktop shells (Electron, Tauri, NW.js, CEF) — retrofit patterns

## Detection (run before converting anything)

Search the codebase for:
- `width:\s*\d+px` / `height:\s*\d+px` in CSS/SCSS on structural selectors
  (app shell, toolbar, sidebar, tab bar, panels) — not on genuinely
  fixed-size elements like a 16px icon, which may be intentional.
- `new BrowserWindow(\{[^}]*width:\s*\d+` / `height:\s*\d+` (Electron main
  process), or a static `width`/`height` in `tauri.conf.json`.
- Inline style props with literal pixel numbers:
  `style={{ width: 1280 }}` / `style="width: 1280px"`.
- `@media (max-width: \d+px)` where the number matches one specific laptop
  resolution rather than a deliberate content breakpoint.
- `<img src=".*\.png">` or `background-image: url(.*\.png)` used for
  toolbar/menu/UI icons (as opposed to photographic content, which is fine).
- Saved window bounds restored without clamping to
  `screen.getDisplayMatching(...)` first.

## Before → after

| Hardcoded pattern | Dynamic replacement |
|---|---|
| `.toolbar { width: 1280px; }` | `.toolbar { width: 100%; display: flex; }` — let the parent/flex context size it. |
| `.sidebar { width: 280px; }` on a container that should flex | `.sidebar { width: clamp(220px, 20vw, 320px); flex-shrink: 0; }` or a grid column sized `minmax(220px, 320px)`. |
| `new BrowserWindow({ width: 1280, height: 800 })` | `const { width, height } = screen.getPrimaryDisplay().workAreaSize; new BrowserWindow({ width: Math.round(width*0.8), height: Math.round(height*0.8), minWidth: 960, minHeight: 600 })` |
| `@media (max-width: 1280px) { .sidebar { display: none; } }` tied to one laptop | Base the breakpoint on where the sidebar's *own content* starts clipping, or replace with a `ResizeObserver` on the sidebar's container that collapses it at a measured threshold. |
| Saved `{x, y, width, height}` applied directly on restore | Clamp to `screen.getDisplayMatching(savedBounds)` before applying, falling back to the default proportional size if no display matches. |
| `<img src="icon.png" class="toolbar-icon">` | Inline `<svg>` or an SVG sprite `<use>` reference at the same visual size. |

## Do not touch while converting these

IPC handlers, `onClick`/`onChange`/event-handler bodies, Redux/Vuex/Zustand
state logic, data fetching, file read/write logic, menu *action* callbacks
(only their layout/icon, never what they do when invoked).
