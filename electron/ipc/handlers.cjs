const { dialog, ipcMain, shell } = require('electron');

function registerHandlers({ window, session, checkGit }) {
  ipcMain.handle('app:get-state', () => session.snapshot());
  ipcMain.handle('app:get-git-status', () => checkGit());
  ipcMain.handle('project:choose', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose a Git project',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Track project'
    });
    if (result.canceled || result.filePaths.length === 0) return session.snapshot();
    return session.open(result.filePaths[0]);
  });
  ipcMain.handle('project:open-last', () => {
    if (!session.appState.lastProjectPath) return session.snapshot();
    return session.open(session.appState.lastProjectPath);
  });
  ipcMain.handle('project:refresh', () => session.refresh('manual'));
  ipcMain.handle('git:get-commits', (_event, options) => session.project ? session.store.snapshot() : { commits: [], moreCommitsAvailable: false });
  ipcMain.handle('git:get-commit-details', (_event, commitHash) => session.loadCommitDetails(commitHash));
  ipcMain.handle('shell:open-path', (_event, targetPath) => {
    if (typeof targetPath !== 'string' || !session.project || targetPath !== session.project.root) return false;
    shell.openPath(targetPath);
    return true;
  });
}

module.exports = { registerHandlers };
