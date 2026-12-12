const { contextBridge, ipcRenderer } = require('electron');

const allowedEvents = new Set(['session:state']);

contextBridge.exposeInMainWorld('gitfloat', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  getGitStatus: () => ipcRenderer.invoke('app:get-git-status'),
  chooseProject: () => ipcRenderer.invoke('project:choose'),
  openLastProject: () => ipcRenderer.invoke('project:open-last'),
  refreshProject: () => ipcRenderer.invoke('project:refresh'),
  getCommits: (options) => ipcRenderer.invoke('git:get-commits', options),
  loadMoreCommits: () => ipcRenderer.invoke('git:load-more'),
  setFilters: (filters) => ipcRenderer.invoke('git:set-filters', filters),
  getCommitDetails: (commitHash) => ipcRenderer.invoke('git:get-commit-details', commitHash),
  getFileDiff: (commitHash, filePath, oldPath) => ipcRenderer.invoke('git:get-file-diff', { commitHash, filePath, oldPath }),
  fetchRemotes: (prune = true) => ipcRenderer.invoke('git:fetch', prune),
  checkoutTarget: (target) => ipcRenderer.invoke('git:checkout', target),
  createBranch: (name, startPoint, checkout = false) => ipcRenderer.invoke('git:create-branch', { name, startPoint, checkout }),
  deleteBranch: (name, force = false) => ipcRenderer.invoke('git:delete-branch', { name, force }),
  cherryPickCommit: (commitHash) => ipcRenderer.invoke('git:cherry-pick', commitHash),
  revertCommit: (commitHash) => ipcRenderer.invoke('git:revert', commitHash),
  resetToCommit: (commitHash, mode = 'mixed') => ipcRenderer.invoke('git:reset', { commitHash, mode }),
  openProjectFolder: (projectPath) => ipcRenderer.invoke('shell:open-path', projectPath),
  openExternalUrl: (url) => ipcRenderer.invoke('shell:open-external', url),
  openTerminal: () => ipcRenderer.invoke('shell:open-terminal'),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  onMaximizedChanged(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, maximized) => callback(Boolean(maximized));
    ipcRenderer.on('window:maximized-changed', listener);
    return () => ipcRenderer.removeListener('window:maximized-changed', listener);
  },
  setWindowTheme: (theme) => ipcRenderer.send('window:set-theme', theme),
  toggleOverlay: (enabled) => ipcRenderer.invoke('window:toggle-overlay', enabled),
  setOverlayClickThrough: (ignore) => ipcRenderer.send('overlay:set-ignore-mouse', ignore),
  setOverlayWheelCapture: (enabled) => ipcRenderer.send('overlay:set-wheel-capture', enabled),
  onOverlayWheel(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, delta) => callback(delta);
    ipcRenderer.on('overlay:wheel', listener);
    return () => ipcRenderer.removeListener('overlay:wheel', listener);
  },
  getGGState: () => ipcRenderer.sendSync('gg:initial-state'),
  sendGGRequest: (msg) => ipcRenderer.invoke('gg:request', msg),
  setWebviewState: (state) => ipcRenderer.invoke('gg:request', { command: '__setState', state }),
  onGGResponse(callback) {
    const listener = (_event, msg) => callback(msg);
    ipcRenderer.on('gg:response', listener);
    return () => ipcRenderer.removeListener('gg:response', listener);
  },
  on(eventName, callback) {
    if (!allowedEvents.has(eventName) || typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on(eventName, listener);
    return () => ipcRenderer.removeListener(eventName, listener);
  }
});
