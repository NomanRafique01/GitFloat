const fs = require('node:fs');
const path = require('node:path');

class RepoWatcher {
  constructor(onChange) {
    this.onChange = onChange;
    this.watchers = [];
    this.refreshTimer = null;
    this.mutedUntil = 0;
    this.project = null;
  }

  start(project) {
    this.stop();
    this.project = project;

    const targets = [
      path.join(project.gitDirectory, 'HEAD'),
      path.join(project.gitDirectory, 'index'),
      path.join(project.gitDirectory, 'config'),
      path.join(project.gitDirectory, 'packed-refs'),
      path.join(project.gitDirectory, 'refs', 'heads'),
      path.join(project.gitDirectory, 'refs', 'remotes'),
      path.join(project.gitDirectory, 'refs', 'tags')
    ];
    for (const target of targets) {
      try {
        const watcher = fs.watch(target, { persistent: false }, (eventType, filename) => {
          const name = filename ? String(filename) : null;
          if (name && name.endsWith('.lock')) return;
          this.scheduleChange({ eventType, filename: name });
        });
        this.watchers.push(watcher);
      } catch (_) {
        // A missing or locked Git metadata path is reported by the next validation/refresh.
      }
    }
  }

  stop() {
    for (const watcher of this.watchers) watcher.close();
    this.watchers = [];
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    this.project = null;
  }

  muteFor(milliseconds = 1500) {
    this.mutedUntil = Date.now() + milliseconds;
  }

  scheduleChange(detail = {}) {
    if (!this.project || Date.now() < this.mutedUntil) return;
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      if (this.project && Date.now() >= this.mutedUntil) this.onChange({ projectPath: this.project.root, ...detail });
    }, 1000);
  }
}

module.exports = { RepoWatcher };
