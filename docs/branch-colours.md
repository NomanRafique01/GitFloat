# Branch Colour Tokens

Git Alpha defines **12 default branch colour tokens** (`0`–`11`), which cycle via modulo (`colourIndex % colours.length`) as branches are allocated.

## Default Branch Colour Palette

Defined in `electron/backend/bootstrap.ts` (`config.graph.colours`) and injected into CSS by `src/webview/bootstrap.js`:

| Index | CSS Custom Property | Row Selector | Hex Value | Name |
| ---: | :--- | :--- | :--- | :--- |
| `0` | `--git-graph-color0` | `[data-color="0"]` | `#E51D36` | Main Ruby Red |
| `1` | `--git-graph-color1` | `[data-color="1"]` | `#D04479` | Berry |
| `2` | `--git-graph-color2` | `[data-color="2"]` | `#159B68` | Jade |
| `3` | `--git-graph-color3` | `[data-color="3"]` | `#D58A27` | Tangerine |
| `4` | `--git-graph-color4` | `[data-color="4"]` | `#9454D0` | Purple |
| `5` | `--git-graph-color5` | `[data-color="5"]` | `#397FD0` | Cobalt |
| `6` | `--git-graph-color6` | `[data-color="6"]` | `#C4513E` | Rust |
| `7` | `--git-graph-color7` | `[data-color="7"]` | `#83A936` | Chartreuse |
| `8` | `--git-graph-color8` | `[data-color="8"]` | `#BA438E` | Magenta |
| `9` | `--git-graph-color9` | `[data-color="9"]` | `#159C9C` | Teal |
| `10` | `--git-graph-color10` | `[data-color="10"]` | `#C4A02B` | Mustard |
| `11` | `--git-graph-color11` | `[data-color="11"]` | `#697EDB` | Blue Iris |

## Derived & Special Tokens

- `--git-graph-color`: Scoped per commit row via `[data-color="<i>"]` in `src/webview/bootstrap.js`, resolving to `var(--git-graph-color<i>)`. Consumed in `src/webview/styles/main.css` for `.commitHeadDot`, `.gitRef.active`, and `.gitRef > svg`.
- `#808080`: Hardcoded uncommitted changes node colour in `src/webview/graph.ts` when `isCommitted` is `false`.
