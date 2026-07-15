'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Ponte segura entre o app web (renderer) e o processo main.
// Em modo web (navegador), window.devtime é undefined e o desktop.js degrada.

contextBridge.exposeInMainWorld('devtime', {
  isDesktop: true,

  // --- atividade ---
  appTotalsToday: () => ipcRenderer.invoke('activity:totals-today'),
  timeline: (dayStart) => ipcRenderer.invoke('activity:timeline', dayStart),
  windowSupported: () => ipcRenderer.invoke('activity:window-supported'),

  // --- regras de categorização ---
  getRules: () => ipcRenderer.invoke('rules:get'),
  setRules: (rules) => ipcRenderer.invoke('rules:set', rules),

  // --- sincroniza a lista de projetos (nome+id) para uso do resumo noturno ---
  syncProjects: (projects) => ipcRenderer.invoke('projects:sync', projects),

  // --- ociosidade ---
  onIdleReturn: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('idle:return', handler);
    return () => ipcRenderer.removeListener('idle:return', handler);
  },
  resolveIdle: (action, info) => ipcRenderer.invoke('idle:resolve', action, info),

  // --- captura de tela / privacidade ---
  getScreenshotSettings: () => ipcRenderer.invoke('shots:get-settings'),
  setScreenshotSettings: (patch) => ipcRenderer.invoke('shots:set-settings', patch),
  captureNow: () => ipcRenderer.invoke('shots:capture-now'),
  latestShot: () => ipcRenderer.invoke('shots:latest'),
  captureStatus: () => ipcRenderer.invoke('shots:status'),

  // --- pausa global ---
  togglePause: () => ipcRenderer.invoke('tracker:toggle-pause'),
  onPauseChanged: (cb) => {
    const handler = (_e, paused) => cb(paused);
    ipcRenderer.on('tracker:pause-changed', handler);
    return () => ipcRenderer.removeListener('tracker:pause-changed', handler);
  },

  // --- IA ---
  aiHasKey: () => ipcRenderer.invoke('ai:has-key'),
  aiSummary: (projects) => ipcRenderer.invoke('ai:summary', projects),
  aiAnalyzeLatest: () => ipcRenderer.invoke('ai:analyze-latest'),

  // --- autostart ---
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: (v) => ipcRenderer.invoke('autostart:set', v),
});
