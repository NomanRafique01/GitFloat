const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, Menu, globalShortcut, ipcMain, screen } = require('electron');
const { registerHandlers } = require('./ipc/handlers.cjs');
const { AppState } = require('./services/app-state.cjs');
const { checkGit, killActiveGitProcesses } = require('./services/git-service.cjs');
const { ProjectSession } = require('./services/project-session.cjs');
const { registerGGIpc } = require('./gg-ipc.cjs');

const WINDOW_START_WIDTH_RATIO = 0.78;
const WINDOW_START_HEIGHT_RATIO = 0.96;

let mainWindow = null;
let overlayWindow = null;
let isQuitting = false;
let isClosingOverlay = false;
let session = null;
let ggInstance = null; // lifted so before-quit can call gg.stop()
let appTheme = 'dark';

// ── Overlay topmost watchdog (keeps float mode above all apps without blinking) ──
let overlayTopWatchdog = null;
let overlayBlurTimer = null;
let overlayDisplayHandler = null;
let wheelHookProc = null;
let wheelHookCapture = false;
let wheelHookBuffer = '';

function getInitialWindowBounds(minWidth, minHeight) {
  let display = null;
  try {
    display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  } catch (_) {
    // Use the primary display when the cursor/display APIs are unavailable.
  }
  if (!display) display = screen.getPrimaryDisplay();

  const area = display.workArea;
  const effectiveMinWidth = Math.min(minWidth, area.width);
  const effectiveMinHeight = Math.min(minHeight, area.height);
  
  // Compute size as proportion of work area
  let width = Math.round(area.width * WINDOW_START_WIDTH_RATIO);
  let height = Math.round(area.height * WINDOW_START_HEIGHT_RATIO);

  // Cap width at height * 1.51 to maintain aspect ratio
  const maxWidthForHeight = Math.round(height * 1.51);
  if (width > maxWidthForHeight) {
    width = maxWidthForHeight;
  }

  // Ensure we don't go below minimum size or exceed work area
  width = Math.max(effectiveMinWidth, Math.min(area.width, width));
  height = Math.max(effectiveMinHeight, Math.min(area.height, height));

  // Position at top of screen, horizontally centered
  const x = area.x + Math.round((area.width - width) / 2);
  const y = area.y; // Top of work area

  return {
    x,
    y,
    width,
    height
  };
}

function setWheelHookCapture(enabled) {
  const next = Boolean(enabled);
  if (wheelHookCapture === next) return;
  wheelHookCapture = next;
  if (wheelHookProc && !wheelHookProc.killed && wheelHookProc.stdin && wheelHookProc.stdin.writable) {
    try {
      wheelHookProc.stdin.write(next ? '1\n' : '0\n');
    } catch (_) {
      // ignore pipe write errors
    }
  }
}

function startWheelHook() {
  if (process.platform !== 'win32' || wheelHookProc) return;
  const scriptPath = path.join(__dirname, 'services', 'win-wheel-hook.ps1');
  wheelHookBuffer = '';
  try {
    wheelHookProc = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore']
      }
    );
  } catch (_) {
    wheelHookProc = null;
    return;
  }

  wheelHookProc.stdout.on('data', (chunk) => {
    wheelHookBuffer += chunk.toString('utf8');
    let idx;
    while ((idx = wheelHookBuffer.indexOf('\n')) !== -1) {
      const line = wheelHookBuffer.slice(0, idx).trim();
      wheelHookBuffer = wheelHookBuffer.slice(idx + 1);
      if (line.startsWith('W ')) {
        const delta = parseInt(line.slice(2), 10);
        if (!Number.isNaN(delta) && delta !== 0 && overlayWindow && !overlayWindow.isDestroyed()) {
          overlayWindow.webContents.send('overlay:wheel', delta);
        }
      }
    }
  });

  wheelHookProc.on('exit', () => {
    wheelHookProc = null;
    wheelHookBuffer = '';
  });

  if (wheelHookCapture && wheelHookProc.stdin && wheelHookProc.stdin.writable) {
    try {
      wheelHookProc.stdin.write('1\n');
    } catch (_) {
      // ignore
    }
  }
}

function stopWheelHook() {
  wheelHookCapture = false;
  if (!wheelHookProc) return;
  const proc = wheelHookProc;
  wheelHookProc = null;
  wheelHookBuffer = '';
  try {
    if (proc.stdin && proc.stdin.writable) {
      proc.stdin.write('Q\n');
    }
  } catch (_) {
    // ignore
  }
  try {
    proc.kill();
  } catch (_) {
    // ignore
  }
}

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
  let display = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      const bounds = mainWindow.getBounds();
      display = screen.getDisplayNearestPoint({
        x: bounds.x + Math.round(bounds.width / 2),
        y: bounds.y + Math.round(bounds.height / 2)
      });
    } catch (_) {
      // Use the primary display when the main window/display APIs are unavailable.
    }
  }
  if (!display) display = screen.getPrimaryDisplay();

  const area = display.workArea;
  const bounds = display.bounds;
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

function getAppIconPath() {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  return path.join(__dirname, '..', 'assets', iconFile);
}

function getThemeBackgroundColor(theme) {
  return theme === 'light' ? '#ffffff' : '#0e0e12';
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
    icon: getAppIconPath(),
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
    startWheelHook();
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
    stopWheelHook();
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
  stopWheelHook();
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
  const initialBounds = getInitialWindowBounds(780, 560);
  mainWindow = new BrowserWindow({
    x: initialBounds.x,
    y: initialBounds.y,
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 780,
    minHeight: 560,
    resizable: true,
    backgroundColor: getThemeBackgroundColor(appTheme),
    title: 'GitFloat',
    icon: getAppIconPath(),
    frame: false,
    hasShadow: false,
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

  const sendMaximizedChanged = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', mainWindow.isMaximized());
    }
  };
  mainWindow.on('maximize', sendMaximizedChanged);
  mainWindow.on('unmaximize', sendMaximizedChanged);
  mainWindow.webContents.on('did-finish-load', sendMaximizedChanged);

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
    appTheme = appState.theme;
    session = new ProjectSession(appState);
    const gg = registerGGIpc({
      getWindow: getActiveWindow,
      userDataDir: app.getPath('userData'),
      appState
    });
    ggInstance = gg;
    createWindow(gg.ready);
    registerHandlers({ window: mainWindow, session, checkGit, gg });
    ipcMain.handle('window:minimize', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      mainWindow.minimize();
      return true;
    });
    ipcMain.handle('window:toggle-maximize', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
      return mainWindow.isMaximized();
    });
    ipcMain.handle('window:close', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      mainWindow.close();
      return true;
    });
    ipcMain.on('window:set-theme', (_event, theme) => {
      appTheme = theme === 'light' ? 'light' : 'dark';
      appState.setTheme(appTheme);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setBackgroundColor(getThemeBackgroundColor(appTheme));
      }
    });
    ipcMain.handle('window:toggle-overlay', (_event, enabled) => toggleOverlay(enabled));
    ipcMain.on('overlay:set-ignore-mouse', (_event, ignore) => {
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
      }
    });
    ipcMain.on('overlay:set-wheel-capture', (_event, enabled) => {
      setWheelHookCapture(Boolean(enabled));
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
    stopWheelHook();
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
