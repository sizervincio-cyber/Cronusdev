'use strict';

const path = require('path');
const fs = require('fs');

// Serviço de captura de tela — OPT-IN, desligado por padrão.
//
// Antes de cada captura verifica o app ativo contra uma denylist; se casar,
// PULA (nunca grava). Salva WebP (via sharp) em userData/screenshots/AAAA-MM-DD/,
// gravando apenas o caminho no banco. Poda diária remove arquivos antigos.

const DEFAULT_SETTINGS = {
  enabled: false,
  intervalMin: 10,
  maxWidth: 1280,
  quality: 75,
  blur: false,
  blurSigma: 12,
  retentionDays: 7,
  denyApps: ['1password', 'bitwarden', 'keepass', 'lastpass', 'dashlane'],
  denyTitle: 'bank|banco|senha|password|conta corrente',
};

function dayKey(ts) {
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Decide se o app/título ativo deve ser suprimido da captura.
function isDenied(app, title, settings) {
  const a = (app || '').toLowerCase();
  if ((settings.denyApps || []).some(d => a.includes(String(d).toLowerCase()))) return true;
  if (settings.denyTitle) {
    try {
      if (new RegExp(settings.denyTitle, 'i').test(title || '')) return true;
    } catch (_) { /* regex inválido → ignora */ }
  }
  return false;
}

function createScreenshots({ db, desktopCapturer, screen, sharp, baseDir, tracker, log = () => {} }) {
  const dir = path.join(baseDir, 'screenshots');
  let timer = null;
  let settings = { ...DEFAULT_SETTINGS, ...(db.getMeta('screenshotSettings') || {}) };
  let manualPaused = false;
  let lastSkipReason = null;

  function persistSettings() { db.setMeta('screenshotSettings', settings); }

  async function captureOnce() {
    if (!settings.enabled || manualPaused) return;
    const { app, title } = tracker.lastActive();
    if (isDenied(app, title, settings)) {
      lastSkipReason = `app sensível (${app || 'desconhecido'}) — captura pulada`;
      log(lastSkipReason);
      return; // regra de ouro: checar ANTES de capturar
    }
    try {
      const displays = screen.getPrimaryDisplay();
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: settings.maxWidth, height: Math.round(settings.maxWidth * 0.625) },
        fetchWindowIcons: false,
      });
      if (!sources.length) return;
      const src = sources[0];
      const png = src.thumbnail.toPNG();

      let pipe = sharp(png);
      if (settings.blur) pipe = pipe.blur(settings.blurSigma); // blur irreversível, antes de gravar
      const webp = await pipe.webp({ quality: settings.quality }).toBuffer();

      const ts = Date.now();
      const subdir = path.join(dir, dayKey(ts));
      fs.mkdirSync(subdir, { recursive: true });
      const file = path.join(subdir, `${ts}.webp`);
      fs.writeFileSync(file, webp);
      db.recordShot(ts, file, app, title);
      lastSkipReason = null;
    } catch (err) {
      log('falha ao capturar tela: ' + err.message);
    }
  }

  function prune() {
    const cutoff = Date.now() - (settings.retentionDays || 7) * 86400000;
    const paths = db.pruneShots(cutoff);
    for (const p of paths) { try { fs.unlinkSync(p); } catch (_) {} }
    // limpa subpastas de dias vazias
    try {
      for (const d of fs.readdirSync(dir)) {
        const full = path.join(dir, d);
        try { if (!fs.readdirSync(full).length) fs.rmdirSync(full); } catch (_) {}
      }
    } catch (_) {}
  }

  function reschedule() {
    if (timer) clearInterval(timer);
    timer = null;
    if (settings.enabled) {
      timer = setInterval(captureOnce, Math.max(1, settings.intervalMin) * 60000);
    }
  }

  return {
    start() {
      fs.mkdirSync(dir, { recursive: true });
      reschedule();
      // poda diária
      setInterval(prune, 86400000);
      prune();
    },
    stop() { if (timer) clearInterval(timer); },
    getSettings() { return { ...settings }; },
    setSettings(patch) {
      settings = { ...settings, ...patch };
      persistSettings();
      reschedule();
    },
    setPaused(v) { manualPaused = !!v; },
    isPaused() { return manualPaused; },
    lastSkipReason: () => lastSkipReason,
    latestShot() {
      const row = db._db.prepare('SELECT ts, path, app, title FROM shots ORDER BY ts DESC LIMIT 1').get();
      return row || null;
    },
    captureOnce, // exposto para "capturar agora"
    _isDenied: isDenied, // exportado p/ teste
  };
}

module.exports = { createScreenshots, isDenied, DEFAULT_SETTINGS };
