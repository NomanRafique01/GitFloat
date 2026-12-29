const path = require('node:path');
const { ipcMain, dialog, shell } = require('electron');
const { ViewController } = require('../dist/backend/view-controller');
const { DataSource } = require('../dist/backend/dataSource');
const { findGit } = require('../dist/backend/utils');
const { Logger } = require('../dist/backend/logger');
const bootstrap = require('../dist/backend/bootstrap');
const { sanitizeExternalUrl, openNativeTerminal } = require('./ipc/handlers.cjs');
const { RepoWatcher } = require('./services/repo-watcher.cjs');
// M5: wire Electron dialog to askpass before DataSource is constructed
const { setAskpassPrompt } = require('../dist/backend/askpassManager');

const neverEvent = () => ({ dispose: () => {} });

function registerGGIpc({ getWindow, userDataDir, appState }) {
  let projectRoot = null; // validated repository root (null = none / not a repo)
  let dataSource = null;
  let gitStatus = { available: false, version: null, error: null };

  // M3: repo-watcher that fires {command:'refresh'} into the vendored webview
  const repoWatcher = new RepoWatcher(() => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('gg:response', { command: 'refresh' });
    }
  });

  bootstrap.initStateStore(userDataDir);

  // M5: hook Electron native dialog into the askpass HTTP server
  setAskpassPrompt(async (host, request, isPassword) => {
    const win = getWindow();
    const result = await dialog.showInputBox
      ? dialog.showInputBox({ prompt: `Git: ${host} — ${request}` })
      : dialog.showMessageBox(win, {
          type: 'question',
          title: `Git credential: ${host}`,
          message: request,
          buttons: ['Cancel'],
          cancelId: 0
        }).then(() => '');
    return result || '';
  });

  const logger = new Logger();

  const controller = new ViewController(
    (msg) => {
      if (process.env.GG_DEBUG) console.log('[gg:response]', msg && msg.command);
      const win = getWindow();
      if (win && !win.isDestroyed()) win.webContents.send('gg:response', msg);
    },
    null, // replaced below once git is detected; demo fallback only when no repo is open
    {
      getProjectRoot: () => projectRoot,
      setProjectRoot: (root) => {
        projectRoot = root;
        if (root !== null) appState.setLastProjectPath(root);
      },
      openTerminal: (cwd) => openNativeTerminal(cwd),
      openExternalUrl: async (url) => {
        const safe = sanitizeExternalUrl(url);
        if (!safe) return 'Refusing to open an unsafe URL.';
        shell.openExternal(safe);
        return null;
      },
      showErrorDialog: (message) => {
        const win = getWindow();
        dialog.showMessageBox(win, { type: 'error', title: 'Git Alpha', message, buttons: ['OK'] });
      },
      saveDialog: async (defaultPath) => {
        const win = getWindow();
        const result = await dialog.showSaveDialog(win, {
          title: 'Create Archive',
          defaultPath: defaultPath === null ? undefined : path.basename(defaultPath),
          filters: [
            { name: 'Archives', extensions: ['zip', 'tar'] }
          ]
        });
        if (result.canceled || !result.filePath) return null;
        return result.filePath;
      }
    }
  );

  function attachDataSource(gitExecutable) {
    dataSource = new DataSource(gitExecutable, neverEvent, neverEvent, logger);
    controller.setDataSource(dataSource);
  }

  async function validateProject(root) {
    if (typeof root !== 'string' || root === '' || dataSource === null) return null;
    const resolved = await dataSource.repoRoot(root);
    return resolved === null ? null : resolved;
  }

  async function openProject(root) {
    const resolved = await validateProject(root);
    if (process.env.GG_DEBUG) console.log('[gg] openProject', JSON.stringify(root), '->', JSON.stringify(resolved), '(git:', dataSource !== null ? 'ok' : 'MISSING', ')');
    if (resolved !== null) {
      projectRoot = resolved;
      appState.setLastProjectPath(resolved);
      // M3: start watching the repo — on change push refresh to vendored webview
      repoWatcher.start({ root: resolved, gitDirectory: require('node:path').join(resolved, '.git') });
    } else {
      projectRoot = null;
      repoWatcher.stop();
    }
    return resolved;
  }

  const ready = (async () => {
    let gitExecutable = null;
    try {
      gitExecutable = await findGit(bootstrap.getGitExecutablePath());
    } catch (_) {
      gitExecutable = null;
    }
    if (gitExecutable !== null) {
      gitStatus = { available: true, version: gitExecutable.version, error: null };
      bootstrap.setGitExecutablePath(gitExecutable.path);
      attachDataSource(gitExecutable);
      await openProject(appState.lastProjectPath);
    } else {
      gitStatus = { available: false, version: null, error: 'Git is not installed or not available on PATH.' };
    }
  })();

  ipcMain.on('gg:initial-state', (event) => {
    const initialState = bootstrap.buildInitialState(projectRoot, null);
    if (process.env.GG_DEBUG) console.log('[gg:initial-state] root =', projectRoot);
    event.returnValue = {
      initialState,
      globalState: bootstrap.getGlobalState(),
      workspaceState: bootstrap.getWorkspaceState(),
      webviewState: bootstrap.getWebviewState(),
      lastProjectPath: appState.lastProjectPath,
      gitAvailable: dataSource !== null
    };
  });

  ipcMain.handle('gg:request', async (_event, msg) => {
    if (process.env.GG_DEBUG) console.log('[gg:request]', msg && msg.command);
    if (msg && msg.command === '__setState') {
      bootstrap.setWebviewState(msg.state);
      return;
    }
    await controller.onMessage(msg);
  });

  return {
    controller,
    ready,
    getProjectRoot: () => projectRoot,
    getGitStatus: () => gitStatus,
    openProject,
    stop: () => repoWatcher.stop()
  };
}

module.exports = { registerGGIpc };
