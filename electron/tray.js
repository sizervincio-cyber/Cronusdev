'use strict';

const path = require('path');

// Ícone de bandeja com indicador de estado (gravando / pausado) e menu.
// Todas as ações ficam no menu de contexto — no Linux (StatusNotifierItem) o
// evento de clique não é confiável.

function createTray({ Tray, Menu, nativeImage, buildDir, onTogglePause, onOpen, onQuit, getState }) {
  const icons = {
    rec: nativeImage.createFromPath(path.join(buildDir, 'tray-rec.png')),
    idle: nativeImage.createFromPath(path.join(buildDir, 'tray-idle.png')),
  };
  const tray = new Tray(icons.idle);

  function refresh() {
    const st = getState();
    tray.setImage(st.paused ? icons.idle : icons.rec);
    tray.setToolTip(st.paused ? 'DevTime — pausado' : 'DevTime — gravando atividade');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: st.paused ? '● Pausado' : '● Gravando', enabled: false },
      { type: 'separator' },
      { label: 'Abrir DevTime', click: onOpen },
      { label: st.paused ? 'Retomar rastreamento' : 'Pausar rastreamento', click: onTogglePause },
      { type: 'separator' },
      { label: 'Sair', click: onQuit },
    ]));
  }

  tray.on('click', onOpen); // melhor esforço (ignorado em alguns ambientes Linux)
  refresh();
  return { tray, refresh };
}

module.exports = { createTray };
