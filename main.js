'use strict';

const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, powerMonitor, desktopCapturer, screen, globalShortcut } = require('electron');
const path = require('path');

const { createDb } = require('./electron/db');
const { createTracker } = require('./electron/tracker');
const { createScreenshots } = require('./electron/screenshots');
const { createAi } = require('./electron/ai');
const { createTray } = require('./electron/tray');
const autostart = require('./electron/autostart');

// ---- instância única (no topo) ----
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  main();
}

function main() {
  const BUILD_DIR = path.join(__dirname, 'build');
  const log = (...a) => console.log('[devtime]', ...a);

  let win = null;
  let tray = null;
  let db = null;
  let tracker = null;
  let shots = null;
  let ai = null;
  let isQuitting = false;

  const SHARP_OK = (() => { try { require.resolve('sharp'); return true; } catch (_) { return false; } })();

  function startOfDay(ts = Date.now()) {
    const d = new Date(ts);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 1180,
      height: 820,
      minWidth: 720,
      minHeight: 560,
      backgroundColor: '#0e1116',
      title: 'DevTime Manager',
      icon: path.join(BUILD_DIR, 'icon.png'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.loadFile('index.html');
    win.on('close', (e) => {
      if (!isQuitting) { e.preventDefault(); win.hide(); } // fecha para a bandeja
    });
  }

  function showWindow() {
    if (!win) createWindow();
    else { win.show(); win.focus(); }
  }

  function trackerState() {
    return { paused: tracker ? tracker.isPaused() : false };
  }

  function togglePause() {
    const next = !(tracker && tracker.isPaused());
    if (tracker) tracker.setPaused(next);
    if (shots) shots.setPaused(next);
    if (tray) tray.refresh();
    if (win && !win.isDestroyed()) win.webContents.send('tracker:pause-changed', next);
  }

  app.on('second-instance', showWindow);
  app.on('before-quit', () => { isQuitting = true; });
  app.on('window-all-closed', () => { /* mantém vivo na bandeja */ });
  app.on('activate', showWindow); // macOS: reabrir pelo dock

  app.whenReady().then(() => {
    const userData = app.getPath('userData');

    db = createDb(require('better-sqlite3'), path.join(userData, 'devtime.sqlite'));

    tracker = createTracker({
      db,
      powerMonitor,
      log,
      onIdleReturn: (info) => {
        if (win && !win.isDestroyed()) win.webContents.send('idle:return', info);
      },
    });

    shots = createScreenshots({ db, desktopCapturer, screen, sharp: safeSharp(), baseDir: userData, tracker, log });

    ai = createAi({ db, log });

    createWindow();
    const t = createTray({
      Tray, Menu, nativeImage, buildDir: BUILD_DIR,
      onTogglePause: togglePause,
      onOpen: showWindow,
      onQuit: () => { isQuitting = true; app.quit(); },
      getState: trackerState,
    });
    tray = t;

    tracker.start().catch(err => log('erro ao iniciar tracker: ' + err.message));
    shots.start();

    try {
      globalShortcut.register('CommandOrControl+Shift+P', togglePause);
    } catch (_) {}

    scheduleNightlyBatch();
    registerIpc();
  });

  app.on('will-quit', () => {
    try { globalShortcut.unregisterAll(); } catch (_) {}
    if (tracker) tracker.stop();
    if (shots) shots.stop();
    if (db) db.close();
  });

  // sharp pode não estar recompilado em dev; carrega com tolerância
  function safeSharp() {
    try { return require('sharp'); }
    catch (err) { log('sharp indisponível (screenshots desabilitados): ' + err.message); return null; }
  }

  function registerIpc() {
    ipcMain.handle('activity:totals-today', () => db.appTotalsToday(startOfDay()));
    ipcMain.handle('activity:timeline', (_e, dayStart) => {
      const s = dayStart || startOfDay();
      return db.activityBetween(s, s + 86400000);
    });
    ipcMain.handle('activity:window-supported', () => tracker.windowSupported());

    ipcMain.handle('rules:get', () => db.getMeta('categoryRules') || []);
    ipcMain.handle('rules:set', (_e, rules) => { db.setMeta('categoryRules', rules || []); return true; });

    ipcMain.handle('idle:resolve', (_e, action, info) => {
      if (action === 'keep' && info && info.app) {
        db.attributeIdle(info.app, info.title, info.start, info.end);
      }
      return true;
    });

    ipcMain.handle('shots:get-settings', () => (shots ? shots.getSettings() : null));
    ipcMain.handle('shots:set-settings', (_e, patch) => { if (shots) shots.setSettings(patch); return shots ? shots.getSettings() : null; });
    ipcMain.handle('shots:capture-now', async () => { if (shots) await shots.captureOnce(); return shots ? shots.latestShot() : null; });
    ipcMain.handle('shots:latest', () => (shots ? shots.latestShot() : null));
    ipcMain.handle('shots:status', () => ({
      paused: shots ? shots.isPaused() : false,
      lastSkip: shots ? shots.lastSkipReason() : null,
      sharp: SHARP_OK,
    }));

    ipcMain.handle('tracker:toggle-pause', () => { togglePause(); return trackerState().paused; });

    ipcMain.handle('ai:has-key', () => ai.hasKey());
    ipcMain.handle('ai:summary', (_e, projects) => {
      if (projects) db.setMeta('projects', projects);
      return ai.dailySummary(startOfDay(), projects || db.getMeta('projects') || []);
    });
    ipcMain.handle('ai:analyze-latest', async () => {
      const latest = shots ? shots.latestShot() : null;
      if (!latest) return { ok: false, text: 'Nenhum screenshot capturado ainda.' };
      return ai.analyzeMoment(latest.path);
    });

    ipcMain.handle('projects:sync', (_e, projects) => { db.setMeta('projects', projects || []); return true; });

    ipcMain.handle('autostart:get', () => autostart.isEnabled(app));
    ipcMain.handle('autostart:set', (_e, v) => { autostart.setEnabled(app, v); return autostart.isEnabled(app); });
  }

  // Resumo noturno via Batch API: verifica de hora em hora; após as 3h locais,
  // submete o resumo do dia anterior uma vez por dia.
  function scheduleNightlyBatch() {
    setInterval(async () => {
      if (!ai.hasKey()) return;
      const now = new Date();
      if (now.getHours() !== 3) return;
      const todayKey = startOfDay();
      if (db.getMeta('lastBatchDay') === todayKey) return;
      db.setMeta('lastBatchDay', todayKey);
      const yesterday = todayKey - 86400000;
      const res = await ai.submitDailyBatch(yesterday, db.getMeta('projects') || []);
      log('batch noturno submetido: ' + JSON.stringify(res));
    }, 3600000);
  }
}
