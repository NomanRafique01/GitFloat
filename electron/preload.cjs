const { contextBridge, ipcRenderer } = require('electron');

const allowedEvents = new Set(['session:state']);

contextBridge.exposeInMainWorld('gitfloat', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  getGitStatus: () => ipcRenderer.invoke('app:get-git-status'),
  chooseProject: () => ipcRenderer.invoke('project:choose'),
  openLastProject: () => ipcRenderer.invoke('project:open-last'),
  refreshProject: () => ipcRenderer.invoke('project:refresh'),
  getCommits: (options) => ipcRenderer.invoke('git:get-commits', options),
  getCommitDetails: (commitHash) => ipcRenderer.invoke('git:get-commit-details', commitHash),
  openProjectFolder: (projectPath) => ipcRenderer.invoke('shell:open-path', projectPath),
  on(eventName, callback) {
    if (!allowedEvents.has(eventName) || typeof callback !== 'function') return () => {};
    const listener = (_event, state) => callback(state);
    ipcRenderer.on(eventName, listener);
    return () => ipcRenderer.removeListener(eventName, listener);
  }
});
