const path = require('node:path');
const { app, BrowserWindow, Menu } = require('electron');
const { registerHandlers } = require('./ipc/handlers.cjs');
const { AppState } = require('./services/app-state.cjs');
const { checkGit, killActiveGitProcesses } = require('./services/git-service.cjs');
const { ProjectSession } = require('./services/project-session.cjs');
const { registerGGIpc } = require('./gg-ipc.cjs');

let mainWindow = null;
let session = null;
let ggInstance = null; // lifted so before-quit can call gg.stop()

function createWindow(loadPage) {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 780,
    minHeight: 560,
    backgroundColor: '#08080a',
    title: 'GitFloat',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    ...(process.platform !== 'darwin'
      ? {
          titleBarOverlay: {
            color: '#0e0e12',
            symbolColor: '#f4f4f6',
            height: 48
          }
        }
      : {}),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  mainWindow.setMenuBarVisibility(false);

  loadPage.then(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'));
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.commandLine.appendSwitch('disable-background-networking');
  app.commandLine.appendSwitch('disable-component-update');
  app.commandLine.appendSwitch('disable-domain-reliability');

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    app.setAppUserModelId('com.gitfloat.app');
    const appState = new AppState(app.getPath('userData'));
    session = new ProjectSession(appState);
    const gg = registerGGIpc({
      getWindow: () => mainWindow,
      userDataDir: app.getPath('userData'),
      appState
    });
    ggInstance = gg;
    createWindow(gg.ready);
    registerHandlers({ window: mainWindow, session, checkGit, gg });
    session.on('state', (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('session:state', state);
    });

    await gg.ready;

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(Promise.resolve());
    });
  });

  app.on('before-quit', () => {
    if (session) session.close();
    // M3: stop the repo watcher on quit
    if (ggInstance && ggInstance.stop) ggInstance.stop();
    killActiveGitProcesses();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
