'use strict';

// Rastreador de atividade: amostra a janela ativa (get-windows) e a
// ociosidade (powerMonitor) no processo main, gravando na camada de dados.
//
// - get-windows é ESM-only → carregado por import() dinâmico.
// - Em Wayland não há API de janela ativa: degrada para só-ociosidade.
// - Pausa a gravação em suspend / lock-screen e ao ser pausado manualmente.

const POLL_MS = 1000;
const IDLE_THRESHOLD_S = 180;
const FLUSH_MS = 15000;

function isWayland() {
  return String(process.env.XDG_SESSION_TYPE || '').toLowerCase() === 'wayland';
}

function createTracker({ db, powerMonitor, onIdleReturn = () => {}, log = () => {} }) {
  let activeWindow = null;      // função get-windows carregada sob demanda
  let windowSupported = !isWayland();
  let paused = false;          // pausa manual (atalho / bandeja)
  let systemPaused = false;    // suspend / lock-screen
  let idle = false;
  let idleStart = 0;
  let last = { app: null, title: null }; // último app ativo (p/ atribuir ocioso)
  let timers = [];

  async function loadGetWindows() {
    if (activeWindow || !windowSupported) return;
    try {
      const mod = await import('get-windows');
      activeWindow = mod.activeWindow;
    } catch (err) {
      windowSupported = false;
      log('get-windows indisponível — rastreando só ociosidade: ' + err.message);
    }
  }

  const recording = () => !paused && !systemPaused && !idle;

  async function pollWindow() {
    if (!windowSupported || !recording()) return;
    try {
      const w = await activeWindow({ screenRecordingPermission: false });
      if (!w) return;
      const app = (w.owner && w.owner.name) || w.platform || 'desconhecido';
      const title = w.title || '';
      last = { app, title };
      db.heartbeat(app, title, Date.now());
    } catch (err) {
      log('falha ao ler janela ativa: ' + err.message);
    }
  }

  function pollIdle() {
    let secs;
    try {
      secs = powerMonitor.getSystemIdleTime();
    } catch (_) {
      return; // Wayland/algumas sessões podem não expor idle
    }
    const now = Date.now();
    if (!idle && secs >= IDLE_THRESHOLD_S && !systemPaused && !paused) {
      idle = true;
      idleStart = now - secs * 1000;
      db.closeCurrent();
      db.flush();
    } else if (idle && secs < IDLE_THRESHOLD_S) {
      idle = false;
      const info = { start: idleStart, end: now, ms: now - idleStart, app: last.app, title: last.title };
      db.recordIdle(info.start, info.end);
      onIdleReturn(info);
    }
  }

  function onSystemPause() { systemPaused = true; db.closeCurrent(); db.flush(); }
  function onSystemResume() { systemPaused = false; }

  return {
    async start() {
      await loadGetWindows();
      if (powerMonitor && powerMonitor.on) {
        powerMonitor.on('suspend', onSystemPause);
        powerMonitor.on('lock-screen', onSystemPause);
        powerMonitor.on('resume', onSystemResume);
        powerMonitor.on('unlock-screen', onSystemResume);
      }
      timers.push(setInterval(pollWindow, POLL_MS));
      timers.push(setInterval(pollIdle, POLL_MS));
      timers.push(setInterval(() => db.flush(), FLUSH_MS));
      log(`tracker iniciado (janela: ${windowSupported ? 'sim' : 'não/Wayland'})`);
    },
    stop() {
      timers.forEach(clearInterval);
      timers = [];
      db.closeCurrent();
      db.flush();
    },
    setPaused(v) {
      paused = !!v;
      if (paused) { db.closeCurrent(); db.flush(); }
    },
    isPaused() { return paused; },
    isRecording: recording,
    windowSupported: () => windowSupported,
    lastActive: () => ({ ...last }),
  };
}

module.exports = { createTracker, isWayland, IDLE_THRESHOLD_S };
