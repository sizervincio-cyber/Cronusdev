'use strict';

const Utils = {
  uid() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  },

  clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  },

  pad(n) {
    return String(n).padStart(2, '0');
  },

  // 00:25:13
  fmtClock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return `${Utils.pad(h)}:${Utils.pad(m)}:${Utils.pad(s % 60)}`;
  },

  // "2h 05min" | "42min" | "<1min"
  fmtDuration(ms) {
    const totalMin = Math.floor(ms / 60000);
    if (totalMin < 1) return ms >= 1000 ? '<1min' : '0min';
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return h === 0 ? `${m}min` : `${h}h ${Utils.pad(m)}min`;
  },

  // "3,5h"
  fmtHours(ms) {
    return (ms / 3600000).toFixed(1).replace('.', ',') + 'h';
  },

  dateKey(d) {
    const x = new Date(d);
    return `${x.getFullYear()}-${Utils.pad(x.getMonth() + 1)}-${Utils.pad(x.getDate())}`;
  },

  startOfDay(d = new Date()) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  },

  // semana começando na segunda-feira
  startOfWeek(d = new Date()) {
    const x = Utils.startOfDay(d);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  },

  startOfMonth(d = new Date()) {
    const x = Utils.startOfDay(d);
    x.setDate(1);
    return x;
  },

  fmtDate(d) {
    return new Date(d).toLocaleDateString('pt-BR');
  },

  fmtTime(d) {
    return new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  },

  escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  },

  download(filename, text, mime = 'text/plain') {
    const blob = new Blob([text], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
