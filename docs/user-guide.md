# Git Alpha User Guide

## Requirements
- **Git** must be installed and available on your system `PATH`.
- **Node.js** 18+ (for development runs via `npm start`).

## Getting Started
1. Launch Git Alpha (`npm start`).
2. Click **Choose project folder** (or press `Ctrl+O` / `Cmd+O`).
3. Select any folder inside a Git repository. Git Alpha validates it with `git rev-parse --show-toplevel` and starts watching repository metadata.
4. On subsequent launches, Git Alpha automatically restores your last valid project.

## Refresh Behavior
- Git Alpha does **not** poll Git on a timer.
- File watchers monitor `.git/HEAD`, `.git/index`, `.git/config`, and refs with a 750ms debounce.
- During Git mutations (fetch, checkout, branch create/delete, cherry-pick, revert, reset), watcher events are muted briefly to prevent refresh storms.

## Keyboard Shortcuts
| Shortcut | Action |
|---|---|
| `Ctrl+O` / `Cmd+O` | Choose project folder |
| `Ctrl+R` / `Cmd+R` | Refresh repository |
| `Ctrl+K` / `Cmd+K` | Open command palette |
| `/` | Open commit search |
| `j` / `k` or `ArrowDown` / `ArrowUp` | Move through commit rows |
| `Enter` | Inspect selected commit details |
| `Esc` | Close active menu, dialog, palette, find bar, or mobile details |

## Safe & Destructive Commands
- **Safe actions**: Refresh, Fetch, Find, Copy hash/subject, Open folder, Open terminal, Checkout, Create branch, Cherry-pick, Revert.
- **Destructive actions**:
  - **Delete branch**: Prompts for confirmation and optional force delete (`-D`).
  - **Reset (`soft`, `mixed`, `hard`)**: Prompts with the repository path, target commit, and exact consequence before running.
