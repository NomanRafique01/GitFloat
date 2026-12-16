# Decision — Icon palette anchors the theme (2026-11-23)

`assets/icon.png`: deep forest green rounded square, warm cream paper sheet, sage-green feather quill.

Mapped against `DESIGN_TOKENS.md` — the pinned tokens already match the icon, no palette change needed:

| Icon element | Icon colour (sampled) | Token it anchors |
|---|---|---|
| Cream paper sheet | ~`#F6EFDE` | light `--app-bg #F5F3ED`, `--preview-bg` |
| Deep green ground | ~`#1F3A22` | dark `--app-bg #20231F` (green-undertoned charcoal) |
| Mid green rim | ~`#4E7A4E` | light `--accent #587858` / `--accent-hover #466747` |
| Sage quill | ~`#A9C79E` | dark `--accent #A0BC98`, heading syntax green |
| Dark ink lines on paper | ~`#2C4A2C` | `--text-primary #292D26` |

Rule going forward: any new colour introduced in later phases must be traceable to this icon palette
(paper cream, forest greens, sage) — nothing outside it, which is exactly the anti-slop charter's
"no terracotta / no violet / no gradient" rule expressed positively.

`assets/icon.png` (1024px, ≥512 required) is the master for electron-builder auto-conversion to .ico;
tray icon later derives from it.
