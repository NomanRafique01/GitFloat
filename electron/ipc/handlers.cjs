const { spawn } = require('node:child_process');
const { clipboard, dialog, ipcMain, shell } = require('electron');

function sanitizeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch (_) {
    return null;
  }
}

function openNativeTerminal(cwd) {
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', 'cmd.exe', '/K', `cd /d "${cwd}"`], {
      cwd,
      detached: true,
      windowsHide: false,
      stdio: 'ignore'
    }).unref();
    return true;
  }
  if (process.platform === 'darwin') {
    spawn('open', ['-a', 'Terminal', cwd], { detached: true, stdio: 'ignore' }).unref();
    return true;
  }
  spawn('x-terminal-emulator', ['--working-directory', cwd], { detached: true, stdio: 'ignore' }).unref();
  return true;
}

function registerHandlers({ window, session, checkGit, gg }) {
  ipcMain.handle('app:get-state', () => session.snapshot());
  ipcMain.handle('app:get-git-status', async () => {
    if (gg && gg.ready && typeof gg.getGitStatus === 'function') {
      await gg.ready;
      return gg.getGitStatus();
    }
    return checkGit();
  });
  ipcMain.handle('project:choose', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose a Git project',
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: 'Track project'
    });
    if (result.canceled || result.filePaths.length === 0) return {};
    const root = await gg.openProject(result.filePaths[0]);
    if (root === null) {
      dialog.showMessageBox(window, {
        type: 'error',
        title: 'GitFloat',
        message: 'The selected folder is not a Git repository.',
        buttons: ['OK']
      });
      return {};
    }
    return { root };
  });
  ipcMain.handle('project:open-last', async () => {
    if (!session.appState.lastProjectPath) return {};
    const root = await gg.openProject(session.appState.lastProjectPath);
    return root === null ? {} : { root };
  });
  ipcMain.handle('project:refresh', () => session.refresh('manual'));
  ipcMain.handle('git:get-commits', () => (session.project ? session.store.snapshot() : { commits: [], moreCommitsAvailable: false }));
  ipcMain.handle('git:load-more', () => session.loadMoreCommits());
  ipcMain.handle('git:set-filters', (_event, filters) => session.setFilters(filters));
  ipcMain.handle('git:get-commit-details', (_event, commitHash) => session.loadCommitDetails(commitHash));
  ipcMain.handle('git:get-file-diff', (_event, payload) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid diff request.');
    return session.loadFileDiff(payload.commitHash, payload.filePath, payload.oldPath);
  });
  ipcMain.handle('git:fetch', (_event, prune) => session.fetchRemotes(prune !== false));
  ipcMain.handle('git:checkout', (_event, target) => session.checkoutTarget(target));
  ipcMain.handle('git:create-branch', (_event, payload) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid branch request.');
    return session.createBranch(payload.name, payload.startPoint, Boolean(payload.checkout));
  });
  ipcMain.handle('git:delete-branch', (_event, payload) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid branch request.');
    return session.deleteBranch(payload.name, Boolean(payload.force));
  });
  ipcMain.handle('git:cherry-pick', (_event, commitHash) => session.cherryPickCommit(commitHash));
  ipcMain.handle('git:revert', (_event, commitHash) => session.revertCommit(commitHash));
  ipcMain.handle('git:reset', (_event, payload) => {
    if (!payload || typeof payload !== 'object') throw new Error('Invalid reset request.');
    return session.resetToCommit(payload.commitHash, payload.mode);
  });
  ipcMain.handle('shell:open-path', (_event, targetPath) => {
    if (typeof targetPath !== 'string' || !session.project || targetPath !== session.project.root) return false;
    shell.openPath(targetPath);
    return true;
  });
  ipcMain.handle('shell:open-terminal', () => {
    if (!session.project) return false;
    return openNativeTerminal(session.project.root);
  });
  ipcMain.handle('shell:open-external', (_event, rawUrl) => {
    const safeUrl = sanitizeExternalUrl(rawUrl);
    if (!safeUrl) return false;
    shell.openExternal(safeUrl);
    return true;
  });
  ipcMain.handle('clipboard:write', (_event, text) => {
    if (typeof text !== 'string') return false;
    clipboard.writeText(text);
    return true;
  });
  ipcMain.on('window:set-theme', (_event, theme) => {
    if (!window || window.isDestroyed() || typeof window.setTitleBarOverlay !== 'function') return;
    const isLight = theme === 'light';
    window.setTitleBarOverlay({
      color: isLight ? '#ffffff' : '#0e0e12',
      symbolColor: isLight ? '#111114' : '#f4f4f6',
      height: 48
    });
  });
}

module.exports = { registerHandlers, sanitizeExternalUrl, openNativeTerminal };
