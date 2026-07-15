'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');

// Inicialização automática no login.
// - macOS / Windows: API nativa do Electron (setLoginItemSettings).
// - Linux: não há API nativa → grava um .desktop em ~/.config/autostart.

const LINUX_DESKTOP = path.join(os.homedir(), '.config', 'autostart', 'devtime-manager.desktop');

function linuxExecPath() {
  // Em AppImage o caminho muda a cada versão baixada; use APPIMAGE quando houver.
  return process.env.APPIMAGE || process.execPath;
}

function isEnabled(app) {
  if (process.platform === 'linux') return fs.existsSync(LINUX_DESKTOP);
  try { return app.getLoginItemSettings().openAtLogin; } catch (_) { return false; }
}

function setEnabled(app, enabled) {
  if (process.platform === 'linux') {
    if (enabled) {
      const content = [
        '[Desktop Entry]',
        'Type=Application',
        'Name=DevTime Manager',
        `Exec="${linuxExecPath()}"`,
        'X-GNOME-Autostart-enabled=true',
        'Terminal=false',
        '',
      ].join('\n');
      fs.mkdirSync(path.dirname(LINUX_DESKTOP), { recursive: true });
      fs.writeFileSync(LINUX_DESKTOP, content);
    } else {
      try { fs.unlinkSync(LINUX_DESKTOP); } catch (_) {}
    }
    return;
  }
  try {
    app.setLoginItemSettings({ openAtLogin: enabled });
  } catch (_) { /* plataforma sem suporte */ }
}

module.exports = { isEnabled, setEnabled };
