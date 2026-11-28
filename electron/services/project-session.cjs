const { EventEmitter } = require('node:events');
const { getCommitDetails, getCommits, getRepoInfo, validateProject } = require('./git-service.cjs');
const { RepoWatcher } = require('./repo-watcher.cjs');
const { RepoSessionStore } = require('./repo-session-store.cjs');

class ProjectSession extends EventEmitter {
  constructor(appState) {
    super();
    this.appState = appState;
    this.project = null;
    this.status = 'idle';
    this.error = null;
    this.store = new RepoSessionStore();
    this.watcher = new RepoWatcher((event) => {
      this.refresh('watcher', event).catch(() => {});
    });
  }

  snapshot(overrides = {}) {
    return {
      status: this.status,
      error: this.error,
      project: this.project ? { ...this.project } : null,
      lastProjectPath: this.appState.lastProjectPath,
      tracking: Boolean(this.project),
      ...this.store.snapshot(),
      ...overrides
    };
  }

  emitState(overrides = {}) {
    if (overrides.status) this.status = overrides.status;
    if (Object.prototype.hasOwnProperty.call(overrides, 'error')) this.error = overrides.error;
    this.emit('state', this.snapshot(overrides));
  }

  async open(projectPath) {
    const previousProject = this.project;
    let validatedProject = null;
    this.emitState({ status: 'validating', error: null, message: 'Checking the project folder.' });
    try {
      const project = await validateProject(projectPath);
      validatedProject = project;
      this.project = project;
      this.store.reset();
      this.watcher.start(project);
      this.appState.setLastProjectPath(project.root);
      return await this.refresh('open', null, 'Project connected. Loading Git history.');
    } catch (error) {
      if (!validatedProject && previousProject) {
        this.project = previousProject;
      } else {
        this.watcher.stop();
        this.project = null;
        this.store.reset();
      }
      this.emitState({ status: 'error', error: error.message, message: error.message });
      throw error;
    }
  }

  async restoreLastProject() {
    if (!this.appState.lastProjectPath) {
      this.emitState({ status: 'idle', error: null });
      return this.snapshot();
    }
    try {
      return await this.open(this.appState.lastProjectPath);
    } catch (_) {
      this.appState.clearLastProjectPath();
      this.emitState({ status: 'idle', error: null, message: 'Choose a project folder to start tracking.' });
      return this.snapshot({ message: 'Choose a project folder to start tracking.' });
    }
  }

  async refresh(reason = 'manual', event = null, initialMessage = null) {
    if (!this.project) return this.snapshot();
    const requestId = this.store.beginRequest();
    this.emitState({ status: 'refreshing', error: null, message: initialMessage || (reason === 'watcher' ? 'Git changed. Refreshing project state.' : 'Checking Git metadata.'), lastEvent: event });
    try {
      const [repoInfo, commitPage] = await Promise.all([
        getRepoInfo(this.project),
        getCommits(this.project, { maxCommits: 100 })
      ]);
      if (!this.store.isCurrent(requestId) || !this.project) return this.snapshot();
      this.store.setRepositoryData(repoInfo, commitPage);
      this.emitState({ status: 'tracking', error: null, message: reason === 'watcher' ? 'Project updated.' : 'Project is up to date.', lastEvent: event });
      return this.snapshot();
    } catch (error) {
      if (!this.store.isCurrent(requestId)) return this.snapshot();
      this.emitState({ status: 'error', error: error.message, message: error.message });
      throw error;
    }
  }

  async loadCommitDetails(commitHash) {
    if (!this.project) throw new Error('Choose a project first.');
    const requestId = this.store.beginRequest();
    const details = await getCommitDetails(this.project, commitHash);
    if (this.store.isCurrent(requestId)) this.store.setCommitDetails(commitHash, details);
    this.emitState({ status: 'tracking', message: 'Commit details loaded.' });
    return details;
  }

  close() {
    this.watcher.stop();
    this.removeAllListeners();
  }
}

module.exports = { ProjectSession };
