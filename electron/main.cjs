const path = require('node:path');
const { app, BrowserWindow, Menu, globalShortcut, ipcMain, screen } = require('electron');
const { registerHandlers } = require('./ipc/handlers.cjs');
const { AppState } = require('./services/app-state.cjs');
const { checkGit, killActiveGitProcesses } = require('./services/git-service.cjs');
const { ProjectSession } = require('./services/project-session.cjs');
const { registerGGIpc } = require('./gg-ipc.cjs');

let mainWindow = null;
let overlayWindow = null;
let isQuitting = false;
let isClosingOverlay = false;
let session = null;
let ggInstance = null; // lifted so before-quit can call gg.stop()

// ── Overlay topmost watchdog (keeps float mode above all apps without blinking) ──
let overlayTopWatchdog = null;
let overlayBlurTimer = null;
let overlayDisplayHandler = null;

function ensureOverlayOnTop(win = overlayWindow) {
  if (!win || win.isDestroyed() || isQuitting || isClosingOverlay) return;
  if (win.isMinimized()) {
    win.restore();
  }
  if (!win.isVisible()) {
    win.showInactive();
  }
  if (!win.isAlwaysOnTop()) {
    win.setAlwaysOnTop(true, 'screen-saver', 1);
  }
  if (typeof win.moveTop === 'function') {
    win.moveTop();
  }
}

function getOverlayBounds() {
  const primary = screen.getPrimaryDisplay();
  const area = primary.workArea;
  const bounds = primary.bounds;
  // When the Windows taskbar is auto-hidden, workArea equals bounds.
  // Leaving a 2px gap at the bottom prevents Windows from classifying the
  // frameless overlay as fullscreen (which would suppress the auto-hide taskbar).
  const isTaskbarAutoHidden = (bounds.y + bounds.height) === (area.y + area.height);
  const overlayHeight = isTaskbarAutoHidden ? Math.max(100, area.height - 2) : area.height;
  return {
    x: area.x,
    y: area.y,
    width: area.width,
    height: overlayHeight
  };
}

function startOverlayTopWatchdog() {
  if (overlayTopWatchdog) return;
  overlayTopWatchdog = setInterval(() => {
    if (!overlayWindow || overlayWindow.isDestroyed()) {
      stopOverlayTopWatchdog();
      return;
    }
    ensureOverlayOnTop(overlayWindow);
  }, 1000);

  if (!overlayDisplayHandler) {
    overlayDisplayHandler = () => {
      if (!overlayWindow || overlayWindow.isDestroyed()) return;
      overlayWindow.setBounds(getOverlayBounds());
      ensureOverlayOnTop(overlayWindow);
    };
    screen.on('display-metrics-changed', overlayDisplayHandler);
  }
}

function stopOverlayTopWatchdog() {
  clearInterval(overlayTopWatchdog);
  overlayTopWatchdog = null;
  clearTimeout(overlayBlurTimer);
  overlayBlurTimer = null;
  if (overlayDisplayHandler) {
    screen.removeListener('display-metrics-changed', overlayDisplayHandler);
    overlayDisplayHandler = null;
  }
}

function getActiveWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow;
  return mainWindow;
}

function unregisterOverlayShortcut() {
  try {
    globalShortcut.unregister('CommandOrControl+Shift+G');
  } catch (_) {
    // ignore if app is quitting or shortcut was not registered
  }
}

function restoreMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

function openOverlayWindow() {
  isClosingOverlay = false;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.show();
    ensureOverlayOnTop(overlayWindow);
    overlayWindow.focus();
    return true;
  }

  const overlayBounds = getOverlayBounds();

  overlayWindow = new BrowserWindow({
    x: overlayBounds.x,
    y: overlayBounds.y,
    width: overlayBounds.width,
    height: overlayBounds.height,
    transparent: true,
    frame: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    title: 'GitFloat Overlay',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  overlayWindow.setMenuBarVisibility(false);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);

  overlayWindow.loadFile(path.join(__dirname, '..', 'src', 'index.html'), {
    query: { mode: 'overlay' }
  });

  overlayWindow.once('ready-to-show', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    overlayWindow.show();
    overlayWindow.setAlwaysOnTop(true, 'screen-saver', 1);
    ensureOverlayOnTop(overlayWindow);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
    startOverlayTopWatchdog();
    try {
      globalShortcut.register('CommandOrControl+Shift+G', () => toggleOverlay(false));
    } catch (_) {
      // ignore shortcut registration failure
    }
  });

  overlayWindow.on('blur', () => {
    ensureOverlayOnTop(overlayWindow);
    clearTimeout(overlayBlurTimer);
    overlayBlurTimer = setTimeout(() => {
      ensureOverlayOnTop(overlayWindow);
    }, 120);
  });

  overlayWindow.on('minimize', (event) => {
    if (isQuitting || isClosingOverlay) return;
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    ensureOverlayOnTop(overlayWindow);
  });

  overlayWindow.on('hide', () => {
    if (isQuitting || isClosingOverlay) return;
    ensureOverlayOnTop(overlayWindow);
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    isClosingOverlay = false;
    stopOverlayTopWatchdog();
    unregisterOverlayShortcut();
    if (!isQuitting) {
      restoreMainWindow();
    }
  });

  return true;
}

function closeOverlayWindow() {
  isClosingOverlay = true;
  stopOverlayTopWatchdog();
  unregisterOverlayShortcut();
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
    return false;
  }
  isClosingOverlay = false;
  restoreMainWindow();
  return false;
}

function toggleOverlay(enabled) {
  const shouldEnable = typeof enabled === 'boolean'
    ? enabled
    : !(overlayWindow && !overlayWindow.isDestroyed());
  return shouldEnable ? openOverlayWindow() : closeOverlayWindow();
}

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
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      ensureOverlayOnTop(overlayWindow);
      overlayWindow.focus();
      return;
    }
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
      getWindow: getActiveWindow,
      userDataDir: app.getPath('userData'),
      appState
    });
    ggInstance = gg;
    createWindow(gg.ready);
    registerHandlers({ window: mainWindow, session, checkGit, gg });
    ipcMain.handle('window:toggle-overlay', (_event, enabled) => toggleOverlay(enabled));
    ipcMain.on('overlay:set-ignore-mouse', (_event, ignore) => {
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
      }
    });
    session.on('state', (state) => {
      const target = getActiveWindow();
      if (target && !target.isDestroyed()) target.webContents.send('session:state', state);
    });

    await gg.ready;

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(Promise.resolve());
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    stopOverlayTopWatchdog();
    unregisterOverlayShortcut();
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.destroy();
    if (session) session.close();
    // M3: stop the repo watcher on quit
    if (ggInstance && ggInstance.stop) ggInstance.stop();
    killActiveGitProcesses();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
