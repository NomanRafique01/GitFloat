const { EventEmitter } = require('node:events');
const {
  checkoutTarget,
  cherryPickCommit,
  createBranch,
  deleteBranch,
  fetchRemotes,
  getCommitDetails,
  getCommits,
  getFileDiff,
  getRepoInfo,
  resetToCommit,
  revertCommit,
  validateProject
} = require('./git-service.cjs');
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
    this.emitState({
      status: 'refreshing',
      error: null,
      message: initialMessage || (reason === 'watcher' ? 'Git changed. Refreshing project state.' : 'Checking Git metadata.'),
      lastEvent: event
    });
    try {
      const filters = this.store.filters;
      const count = Math.max(150, this.store.commits.length || 150);
      const [repoInfo, commitPage] = await Promise.all([
        getRepoInfo(this.project),
        getCommits(this.project, {
          maxCommits: count,
          branches: filters.branches,
          showRemoteBranches: filters.showRemoteBranches,
          firstParentOnly: filters.firstParentOnly
        })
      ]);
      if (!this.store.isCurrent(requestId) || !this.project) return this.snapshot();
      this.store.setRepositoryData(repoInfo, commitPage);
      this.emitState({
        status: 'tracking',
        error: null,
        message: reason === 'watcher' ? 'Project updated.' : 'Project is up to date.',
        lastEvent: event
      });
      return this.snapshot();
    } catch (error) {
      if (!this.store.isCurrent(requestId)) return this.snapshot();
      this.emitState({ status: 'error', error: error.message, message: error.message });
      throw error;
    }
  }

  async loadMoreCommits() {
    if (!this.project) throw new Error('Choose a project first.');
    const requestId = this.store.beginRequest();
    const filters = this.store.filters;
    const commitPage = await getCommits(this.project, {
      maxCommits: 150,
      skip: this.store.commits.length,
      branches: filters.branches,
      showRemoteBranches: filters.showRemoteBranches,
      firstParentOnly: filters.firstParentOnly
    });
    if (!this.store.isCurrent(requestId) || !this.project) return this.snapshot();
    this.store.appendCommits(commitPage);
    this.emitState({ status: 'tracking', error: null, message: 'Loaded more history.' });
    return this.snapshot();
  }

  async setFilters(nextFilters) {
    this.store.setFilters(nextFilters);
    if (!this.project) return this.snapshot();
    this.store.commits = [];
    return this.refresh('filter', null, 'Applying branch filters.');
  }

  async loadCommitDetails(commitHash) {
    if (!this.project) throw new Error('Choose a project first.');
    const requestId = this.store.beginRequest();
    const details = await getCommitDetails(this.project, commitHash);
    if (this.store.isCurrent(requestId)) this.store.setCommitDetails(commitHash, details);
    this.emitState({ status: 'tracking', message: 'Commit details loaded.' });
    return details;
  }

  async loadFileDiff(commitHash, filePath, oldPath) {
    if (!this.project) throw new Error('Choose a project first.');
    return getFileDiff(this.project, commitHash, filePath, oldPath);
  }

  async runMutation(pendingMessage, successMessage, action) {
    if (!this.project) throw new Error('Choose a project first.');
    if (this.mutationInFlight) {
      throw new Error('Another Git operation is already running. Wait for it to finish.');
    }
    this.mutationInFlight = true;
    this.watcher.muteFor(1500);
    this.emitState({ status: 'refreshing', error: null, message: pendingMessage });
    try {
      await action(this.project);
      return await this.refresh('mutation', null, successMessage);
    } catch (error) {
      this.emitState({ status: 'tracking', error: error.message, message: error.message });
      throw error;
    } finally {
      this.mutationInFlight = false;
    }
  }

  fetchRemotes(prune = true) {
    return this.runMutation('Fetching from remotes…', 'Fetch complete.', (project) => fetchRemotes(project, prune));
  }

  checkoutTarget(target) {
    return this.runMutation(`Checking out ${target}…`, `Checked out ${target}.`, (project) => checkoutTarget(project, target));
  }

  createBranch(name, startPoint, checkout = false) {
    return this.runMutation(`Creating branch ${name}…`, `Created branch ${name}.`, (project) => createBranch(project, name, startPoint, checkout));
  }

  deleteBranch(name, force = false) {
    return this.runMutation(`Deleting branch ${name}…`, `Deleted branch ${name}.`, (project) => deleteBranch(project, name, force));
  }

  cherryPickCommit(commitHash) {
    return this.runMutation('Cherry-picking commit…', 'Cherry-pick applied.', (project) => cherryPickCommit(project, commitHash));
  }

  revertCommit(commitHash) {
    return this.runMutation('Reverting commit…', 'Commit reverted.', (project) => revertCommit(project, commitHash));
  }

  resetToCommit(commitHash, mode = 'mixed') {
    return this.runMutation(`Resetting (${mode})…`, `Reset (${mode}) complete.`, (project) => resetToCommit(project, commitHash, mode));
  }

  close() {
    this.watcher.stop();
    this.removeAllListeners();
  }
}

module.exports = { ProjectSession };
