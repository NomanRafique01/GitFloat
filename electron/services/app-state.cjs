const fs = require('node:fs');
const path = require('node:path');

class AppState {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, 'gitfloat-state.json');
    this.state = this.load();
  }

  load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        lastProjectPath: typeof parsed.lastProjectPath === 'string' ? parsed.lastProjectPath : null,
        theme: parsed.theme === 'light' ? 'light' : 'dark'
      };
    } catch (_) {
      return { lastProjectPath: null, theme: 'dark' };
    }
  }

  get lastProjectPath() {
    return this.state.lastProjectPath;
  }

  get theme() {
    return this.state.theme;
  }

  setTheme(theme) {
    const nextTheme = theme === 'light' ? 'light' : 'dark';
    if (this.state.theme === nextTheme) return;
    this.state.theme = nextTheme;
    this.persist();
  }

  setLastProjectPath(projectPath) {
    this.state.lastProjectPath = projectPath;
    this.persist();
  }

  clearLastProjectPath() {
    this.state.lastProjectPath = null;
    this.persist();
  }

  persist() {
    const directory = path.dirname(this.filePath);
    fs.mkdirSync(directory, { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    fs.writeFileSync(temporaryPath, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(temporaryPath, this.filePath);
  }
}

module.exports = { AppState };
