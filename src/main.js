'use strict';

const fs = require('fs');
const path = require('path');
const {
  app, BrowserWindow, screen, Tray, Menu, ipcMain,
  globalShortcut, nativeImage, shell,
} = require('electron');

const store = require('./store');
const { computeLayers, clampSettings, PRESETS, LIMITS } = require('./color');
const { scheduleFactor } = require('./schedule');

const ASSETS = path.join(__dirname, '..', 'assets');
const IS_MAC = process.platform === 'darwin';

/** @type {Map<number, BrowserWindow>} */
const overlays = new Map();
/** @type {BrowserWindow|null} */
let panel = null;
/** @type {Tray|null} */
let tray = null;

let isQuitting = false;
let tickTimer = null;
let rebuildTimer = null;
let currentLayers = { tint: { r: 0, g: 0, b: 0, a: 0 }, dim: { a: 0 } };

// スケジュール有効時、手動操作を次の境界まで優先させるためのフラグ
let manualOverride = false;
let lastScheduleTarget = null;

// ---------------------------------------------------------------- overlay

function overlayBoundsFor(display) {
  return store.load().coverFullScreen ? display.bounds : display.workArea;
}

function sendLayers(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('overlay:apply', currentLayers);
}

function createOverlay(display) {
  const bounds = overlayBoundsFor(display);
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    show: false,
    enableLargerThanScreen: true,
    acceptFirstMouse: false,
    thickFrame: false,
    paintWhenInitiallyHidden: true,
    type: IS_MAC ? 'panel' : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload-overlay.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  // クリックもスクロールも、すべて下のウィンドウへ素通しさせる
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  win.setSkipTaskbar(true);
  if (IS_MAC) {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  win.loadFile(path.join(__dirname, 'overlay.html'));
  win.webContents.on('did-finish-load', () => sendLayers(win));

  overlays.set(display.id, win);
  return win;
}

function destroyOverlays() {
  for (const win of overlays.values()) {
    if (!win.isDestroyed()) win.destroy();
  }
  overlays.clear();
}

function rebuildOverlays() {
  destroyOverlays();
  for (const display of screen.getAllDisplays()) createOverlay(display);
  apply();
}

function scheduleRebuild() {
  clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(rebuildOverlays, 500);
}

// ---------------------------------------------------------------- state

function effectiveFactor() {
  const s = store.load();
  if (!s.enabled) return 0;
  if (!s.schedule.enabled || manualOverride) return 1;
  return scheduleFactor(s.schedule, new Date());
}

function apply() {
  const s = store.load();
  const factor = effectiveFactor();
  currentLayers = computeLayers(s, factor);

  const visible = currentLayers.tint.a > 0.001 || currentLayers.dim.a > 0.001;
  const displays = screen.getAllDisplays();

  for (const [displayId, win] of overlays) {
    if (win.isDestroyed()) {
      overlays.delete(displayId);
      continue;
    }

    const display = displays.find((d) => d.id === displayId);
    if (display) {
      const b = overlayBoundsFor(display);
      const cur = win.getBounds();
      if (cur.x !== b.x || cur.y !== b.y || cur.width !== b.width || cur.height !== b.height) {
        win.setBounds(b);
      }
    }

    sendLayers(win);

    if (visible) {
      if (!win.isVisible()) win.showInactive();
      // 他アプリに前面を奪われた場合に備えて最前面を維持する
      if (!win.isAlwaysOnTop()) win.setAlwaysOnTop(true, 'screen-saver', 1);
    } else if (win.isVisible()) {
      win.hide();
    }
  }

  updateTray();
  broadcastState();
}

function stateSnapshot() {
  return {
    settings: store.load(),
    layers: currentLayers,
    // オフでも設定を追い込めるように、フェードを無視した「本来の効き」も渡す
    previewLayers: computeLayers(store.load(), 1),
    factor: effectiveFactor(),
    limits: LIMITS,
    presets: Object.entries(PRESETS).map(([id, p]) => ({ id, ...p })),
    displayCount: overlays.size,
    platform: process.platform,
    version: app.getVersion(),
    settingsPath: store.file(),
  };
}

function broadcastState() {
  if (panel && !panel.isDestroyed()) {
    panel.webContents.send('state:changed', stateSnapshot());
  }
}

function update(patch, { fromUser = true } = {}) {
  const s = store.load();
  if (fromUser && s.schedule.enabled && 'enabled' in patch && patch.enabled !== s.enabled) {
    manualOverride = true;
  }
  store.save(patch);
  apply();
}

function setEnabled(value) {
  update({ enabled: Boolean(value) });
}

function toggle() {
  setEnabled(!store.load().enabled);
}

function nudgeBrightness(delta) {
  const s = store.load();
  const next = clampSettings({ ...s, brightness: s.brightness + delta }).brightness;
  update({ enabled: true, brightness: next });
}

function applyPreset(id) {
  const preset = PRESETS[id];
  if (!preset) return;
  const { label, ...values } = preset;
  update({ ...values, enabled: id !== 'off' });
}

// ---------------------------------------------------------------- schedule tick

function tick() {
  const s = store.load();
  if (s.schedule.enabled) {
    const target = scheduleFactor(s.schedule, new Date()) > 0;
    if (lastScheduleTarget === null) lastScheduleTarget = target;
    if (target !== lastScheduleTarget) {
      manualOverride = false;
      lastScheduleTarget = target;
    }
    if (!manualOverride && s.enabled !== target) {
      store.save({ enabled: target });
    }
  } else {
    manualOverride = false;
    lastScheduleTarget = null;
  }
  apply();
}

// ---------------------------------------------------------------- tray

function trayImage() {
  const file = IS_MAC ? 'trayTemplate.png' : 'icon.png';
  const img = nativeImage.createFromPath(path.join(ASSETS, file));
  if (IS_MAC) {
    const resized = img.resize({ width: 18, height: 18 });
    resized.setTemplateImage(true);
    return resized;
  }
  return img.resize({ width: 16, height: 16 });
}

function updateTray() {
  if (!tray || tray.isDestroyed()) return;
  const s = store.load();
  const factor = effectiveFactor();

  const menu = Menu.buildFromTemplate([
    {
      label: s.enabled ? 'ナイトモード: オン' : 'ナイトモード: オフ',
      type: 'checkbox',
      checked: s.enabled,
      click: () => toggle(),
    },
    { type: 'separator' },
    {
      label: 'プリセット',
      submenu: Object.entries(PRESETS).map(([id, p]) => ({
        label: `${p.label}  (${p.temperature}K / ${p.brightness}%)`,
        click: () => applyPreset(id),
      })),
    },
    {
      label: '明るさ',
      submenu: [100, 80, 65, 50, 35, 20, 10].map((v) => ({
        label: `${v}%`,
        type: 'radio',
        checked: s.brightness === v,
        click: () => update({ enabled: true, brightness: v }),
      })),
    },
    { type: 'separator' },
    {
      label: `スケジュール ${s.schedule.start} - ${s.schedule.end}`,
      type: 'checkbox',
      checked: s.schedule.enabled,
      click: () => update({ schedule: { enabled: !s.schedule.enabled } }, { fromUser: false }),
    },
    {
      label: 'ログイン時に起動',
      type: 'checkbox',
      checked: s.openAtLogin,
      click: () => setOpenAtLogin(!s.openAtLogin),
    },
    { type: 'separator' },
    { label: '設定を開く…', click: () => showPanel() },
    { label: '終了', click: () => quit() },
  ]);

  tray.setContextMenu(menu);
  tray.setToolTip(
    s.enabled
      ? `NightDim — ${s.temperature}K / 明るさ ${s.brightness}%` +
        (factor < 1 ? ` (フェード ${Math.round(factor * 100)}%)` : '')
      : 'NightDim — オフ'
  );
}

function createTray() {
  tray = new Tray(trayImage());
  tray.on('click', () => (IS_MAC ? tray.popUpContextMenu() : togglePanel()));
  tray.on('double-click', () => showPanel());
  updateTray();
}

// ---------------------------------------------------------------- panel

function createPanel() {
  panel = new BrowserWindow({
    width: 470,
    height: 780,
    minWidth: 430,
    minHeight: 560,
    show: false,
    frame: false,
    backgroundColor: '#12141c',
    icon: path.join(ASSETS, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload-panel.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  panel.loadFile(path.join(__dirname, 'panel.html'));
  panel.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    panel.hide();
  });
  panel.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function showPanel() {
  if (!panel || panel.isDestroyed()) createPanel();
  panel.show();
  panel.focus();
}

function togglePanel() {
  if (panel && !panel.isDestroyed() && panel.isVisible()) panel.hide();
  else showPanel();
}

// ---------------------------------------------------------------- misc

function setOpenAtLogin(value) {
  store.save({ openAtLogin: Boolean(value) });
  try {
    app.setLoginItemSettings({ openAtLogin: Boolean(value), openAsHidden: true });
  } catch (err) {
    console.error('[nightdim] ログイン項目の設定に失敗:', err.message);
  }
  apply();
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const { shortcuts } = store.load();
  const failed = [];
  const bind = (accel, fn) => {
    if (!accel) return;
    let ok = false;
    try {
      ok = globalShortcut.register(accel, fn);
    } catch {
      ok = false;
    }
    if (!ok) failed.push(accel);
  };

  bind(shortcuts.toggle, toggle);
  bind(shortcuts.brighter, () => nudgeBrightness(+5));
  bind(shortcuts.darker, () => nudgeBrightness(-5));

  if (failed.length) {
    console.warn('[nightdim] 登録できなかったショートカット:', failed.join(', '));
  }
  return failed;
}

function quit() {
  isQuitting = true;
  store.flush();
  globalShortcut.unregisterAll();
  clearInterval(tickTimer);
  destroyOverlays();
  app.quit();
}

// ---------------------------------------------------------------- ipc

ipcMain.handle('state:get', () => stateSnapshot());
ipcMain.handle('state:set', (_e, patch) => {
  update(patch || {});
  return stateSnapshot();
});
ipcMain.handle('preset:apply', (_e, id) => {
  applyPreset(id);
  return stateSnapshot();
});
ipcMain.handle('login:set', (_e, value) => {
  setOpenAtLogin(value);
  return stateSnapshot();
});
ipcMain.handle('shortcuts:reload', () => registerShortcuts());
ipcMain.on('panel:hide', () => panel && !panel.isDestroyed() && panel.hide());
ipcMain.on('panel:minimize', () => panel && !panel.isDestroyed() && panel.minimize());
ipcMain.on('app:quit', () => quit());
ipcMain.on('settings:reveal', () => shell.showItemInFolder(store.file()));

// ---------------------------------------------------------------- lifecycle

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showPanel());

  app.whenReady().then(() => {
    const firstRun = !fs.existsSync(store.file());

    if (IS_MAC) app.dock?.hide();

    createTray();
    createPanel();
    rebuildOverlays();
    registerShortcuts();

    screen.on('display-added', scheduleRebuild);
    screen.on('display-removed', scheduleRebuild);
    screen.on('display-metrics-changed', scheduleRebuild);

    tickTimer = setInterval(tick, 20000);
    tick();

    if (firstRun) {
      store.flush();
      showPanel();
    }
  });

  // トレイ常駐アプリなので、ウィンドウを閉じても終了しない
  app.on('window-all-closed', () => {});
  app.on('activate', () => showPanel());
  app.on('before-quit', () => {
    isQuitting = true;
    store.flush();
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
