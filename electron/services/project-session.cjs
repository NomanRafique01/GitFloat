/**
 * M3: Slimmed ProjectSession — no longer owns git-service or repo-session-store.
 * Git data is now owned by gg-ipc (DataSource + ViewController + RepoWatcher).
 * This module only persists app-level state (last project path) and exposes
 * the shell-level choose/open-last flow to handlers.cjs via the `gg` object.
 */
const { EventEmitter } = require('node:events');

class ProjectSession extends EventEmitter {
  constructor(appState) {
    super();
    this.appState = appState;
  }

  /**
   * Returns a minimal snapshot used by handlers.cjs `app:get-state`.
   * The real graph state lives in bootstrap.ts (gg-state.json) and the vendored webview.
   */
  snapshot() {
    return {
      lastProjectPath: this.appState.lastProjectPath
    };
  }

  close() {
    this.removeAllListeners();
  }
}

module.exports = { ProjectSession };
