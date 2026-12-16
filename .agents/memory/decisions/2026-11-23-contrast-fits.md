# Decision — light/dark text tokens fitted for WCAG AA (2026-11-23)

Phase 02 contrast audit measured the pinned `DESIGN_TOKENS.md` greys against their real surfaces:

| Token | Brief value | Worst ratio found | Verdict |
|---|---|---|---|
| light `--text-secondary` | `#73766B` | 4.18:1 on `--app-bg` | WARN (<4.5 for body-size text) |
| light `--text-muted` | `#A0A195` | 2.25:1 on `--sidebar-bg` | FAIL |
| dark `--text-muted` | `#858A7D` | 4.23:1 on `--sidebar-bg` | WARN |

Secondary/muted are *readable text* in this app (status bar meta, hints, outline rows) — WCAG AA applies.
Fix keeps the brief's warm grey-green hue identical and only moves the value:

- light `--text-secondary`: `#73766B` → **`#5D5F59`** (5.8:1)
- light `--text-muted`: `#A0A195` → **`#6C6D62`** (4.7:1) — fitted one step lighter than secondary to preserve hierarchy
- dark `--text-muted`: `#858A7D` → **`#8B9085`** (4.6:1)

Everything else from §1 passes ≥4.5 (light) / ≥4.5 (dark) on its main surfaces.
§3 interface tokens (`--toolbar-icon` etc.) are non-text components — 3:1 bar, brief values kept.
§2 syntax colours re-checked in phase 04 against editor-bg with the same script.

`DESIGN_TOKENS.md` (the brief) is left untouched; `renderer/tokens.css` is the build's source of truth
with fitted values + inline comments. If the user prefers the exact brief hexes, revert these three lines
and accept muted meta as decorative-only.
