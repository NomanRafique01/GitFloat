# macOS apps (AppKit, SwiftUI) — retrofit patterns

## Detection (run before converting anything)

Search the codebase for:
- `NSRect(x:.*width:\s*\d+.*height:\s*\d+)` used for a window or structural
  view's initial frame.
- `.frame(width: \d+, height: \d+)` in SwiftUI on a root or structural view
  (not on a genuinely fixed small element like a 16pt icon).
- Manual `frame` assignment on `NSView`/`NSWindow` subclasses instead of
  Auto Layout constraints.
- Absence of `window.minSize` / `contentMinSize`.
- Single-resolution PNG assets used for toolbar/menu icons instead of PDF
  template images or SF Symbols.
- No handling of `NSApplication.didChangeScreenParametersNotification`.

## Before → after

| Hardcoded pattern | Dynamic replacement |
|---|---|
| `window.setFrame(NSRect(x: 0, y: 0, width: 1280, height: 800), display: true)` | `let avail = NSScreen.main?.visibleFrame ?? .zero; let w = avail.width*0.8, h = avail.height*0.8; window.setFrame(NSRect(x: avail.midX-w/2, y: avail.midY-h/2, width: w, height: h), display: true); window.minSize = NSSize(width: 960, height: 600)` |
| `sidebarView.frame = NSRect(x:0, y:0, width: 280, height: 600)` | Replace with Auto Layout constraints: pin leading/top/bottom to superview, set a width constraint with min/max (`widthAnchor.constraint(greaterThanOrEqualToConstant: 220)` and a max counterpart) instead of a fixed frame. |
| SwiftUI `.frame(width: 1280, height: 800)` on root view | `.frame(minWidth: 960, idealWidth: 1280, minHeight: 600, idealHeight: 800)` so it can flex. |
| `Image("icon.png")` toolbar icon | `Image(systemName: "...")` (SF Symbol) or a PDF template image asset. |
| No response to screen-parameter changes | Observe `NSApplication.didChangeScreenParametersNotification` and re-clamp window bounds to the (possibly new) screen. |

## Do not touch while converting these

Action methods (`@IBAction`, button/menu handlers' bodies), model logic,
Combine/async data pipelines, file/network access — only the layout/sizing
and asset code around them.
