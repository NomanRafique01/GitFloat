const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const { registerHandlers } = require('./ipc/handlers.cjs');
const { AppState } = require('./services/app-state.cjs');
const { checkGit, killActiveGitProcesses } = require('./services/git-service.cjs');
const { ProjectSession } = require('./services/project-session.cjs');

let mainWindow = null;
let session = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 780,
    minHeight: 560,
    backgroundColor: '#0b0d10',
    title: 'GitFloat',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.gitfloat.app');
    const appState = new AppState(app.getPath('userData'));
    session = new ProjectSession(appState);
    createWindow();
    registerHandlers({ window: mainWindow, session, checkGit });
    session.on('state', (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('session:state', state);
    });

    await session.restoreLastProject();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', () => {
    if (session) session.close();
    killActiveGitProcesses();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
