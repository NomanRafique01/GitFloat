# Branch Colour Tokens

GitFloat defines **12 default branch colour tokens** (`0`–`11`), which cycle via modulo (`colourIndex % colours.length`) as branches are allocated.

## Default Branch Colour Palette

Defined in `electron/backend/bootstrap.ts` (`config.graph.colours`) and injected into CSS by `src/webview/bootstrap.js`:

| Index | CSS Custom Property | Row Selector | Hex Value | Name |
| ---: | :--- | :--- | :--- | :--- |
| `0` | `--git-graph-color0` | `[data-color="0"]` | `#D7263D` | Main Crimson Red |
| `1` | `--git-graph-color1` | `[data-color="1"]` | `#B85C83` | Dusty Rose |
| `2` | `--git-graph-color2` | `[data-color="2"]` | `#319B83` | Deep Jade |
| `3` | `--git-graph-color3` | `[data-color="3"]` | `#C18A42` | Antique Amber |
| `4` | `--git-graph-color4` | `[data-color="4"]` | `#8965B5` | Royal Violet |
| `5` | `--git-graph-color5` | `[data-color="5"]` | `#5286B5` | Steel Blue |
| `6` | `--git-graph-color6` | `[data-color="6"]` | `#BB624F` | Burnt Terracotta |
| `7` | `--git-graph-color7` | `[data-color="7"]` | `#77994D` | Olive Green |
| `8` | `--git-graph-color8` | `[data-color="8"]` | `#A45E9B` | Muted Plum |
| `9` | `--git-graph-color9` | `[data-color="9"]` | `#41999B` | Deep Turquoise |
| `10` | `--git-graph-color10` | `[data-color="10"]` | `#A78343` | Bronze Gold |
| `11` | `--git-graph-color11` | `[data-color="11"]` | `#747FC0` | Indigo |

## Derived & Special Tokens

- `--git-graph-color`: Scoped per commit row via `[data-color="<i>"]` in `src/webview/bootstrap.js`, resolving to `var(--git-graph-color<i>)`. Consumed in `src/webview/styles/main.css` for `.commitHeadDot`, `.gitRef.active`, and `.gitRef > svg`.
- `#808080`: Hardcoded uncommitted changes node colour in `src/webview/graph.ts` when `isCommitted` is `false`.
