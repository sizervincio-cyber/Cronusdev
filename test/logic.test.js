'use strict';

// Testa a lógica de dados sem Electron: mesclagem de heartbeats,
// categorização por regex, denylist de captura e o schema SQLite real.
// Rode com: npm test

const assert = require('assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

const merge = require('../electron/merge');
const { matchProjectId } = require('../electron/categorize');
const { isDenied } = require('../electron/screenshots');
const { createDb } = require('../electron/db');
const Database = require('better-sqlite3');

let pass = 0;
function ok(name, cond) { assert.ok(cond, name); console.log('  ✓', name); pass++; }

// ---- merge ----
(() => {
  const s = merge.createState();
  const t0 = 1_000_000_000_000;
  merge.heartbeat(s, 'code', 'a.js', t0);
  merge.heartbeat(s, 'code', 'a.js', t0 + 1000);
  ok('merge: mesmo (app,título) estende o bloco', s.current.start === t0 && s.current.end === t0 + 1000 && s.finalized.length === 0);
  merge.heartbeat(s, 'chrome', 'x', t0 + 2000);
  ok('merge: troca de app finaliza o anterior', s.finalized.length === 1 && s.current.app === 'chrome');
  merge.heartbeat(s, 'chrome', 'x', t0 + 9000); // lacuna > pulsetime
  ok('merge: lacuna grande abre novo bloco', s.finalized.length === 2);
  merge.closeCurrent(s);
  ok('merge: closeCurrent move o atual', s.current === null && s.finalized.length === 3);
})();

// ---- categorize ----
(() => {
  const rules = [
    { pattern: 'code|vscode', field: 'either', projectId: 'p1' },
    { pattern: 'bank', field: 'title', projectId: 'p2' },
  ];
  ok('cat: casa pelo app', matchProjectId('VSCode', 'main.js', rules) === 'p1');
  ok('cat: casa pelo título', matchProjectId('Chrome', 'my bank', rules) === 'p2');
  ok('cat: título não conta em field=app inverso', matchProjectId('Chrome', 'my bank', [{ pattern: 'bank', field: 'app', projectId: 'p2' }]) === null);
  ok('cat: sem match retorna null', matchProjectId('Spotify', 'song', rules) === null);
  ok('cat: regex inválido é ignorado', matchProjectId('x', 'y', [{ pattern: '(', projectId: 'p' }]) === null);
})();

// ---- denylist de captura ----
(() => {
  const s = { denyApps: ['1password', 'keepass'], denyTitle: 'bank|senha' };
  ok('deny: app sensível é bloqueado', isDenied('1Password 7', 'vault', s) === true);
  ok('deny: título sensível é bloqueado', isDenied('Chrome', 'Meu banco - senha', s) === true);
  ok('deny: app comum passa', isDenied('Code', 'main.js', s) === false);
})();

// ---- SQLite (schema real) ----
(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devtime-'));
  const db = createDb(Database, path.join(dir, 't.sqlite'), { pulsetime: 2500 });

  const at10 = new Date(); at10.setHours(10, 0, 0, 0);
  const base = at10.getTime();
  const dayStart = new Date(base); dayStart.setHours(0, 0, 0, 0);

  db.heartbeat('code', 'a.js', base);
  db.heartbeat('code', 'a.js', base + 1000);
  db.heartbeat('code', 'a.js', base + 2000);
  db.flush();
  db.heartbeat('chrome', 'x', base + 5000); // lacuna 3s > pulsetime → novo bloco
  db.heartbeat('chrome', 'x', base + 6000);
  db.flush();

  const totals = db.appTotalsToday(dayStart.getTime());
  const codeMs = (totals.find(x => x.app === 'code') || {}).ms;
  ok('db: soma de tempo do code = 2s (mesclado através do flush)', codeMs === 2000);
  ok('db: dois apps distintos hoje', totals.length === 2);

  const rows = db.activityBetween(dayStart.getTime(), dayStart.getTime() + 86400000);
  ok('db: dois blocos persistidos (sem duplicar o mesclado)', rows.length === 2);

  db.setMeta('categoryRules', [{ pattern: 'code', projectId: 'p1' }]);
  ok('db: meta JSON ida e volta', JSON.stringify(db.getMeta('categoryRules')) === JSON.stringify([{ pattern: 'code', projectId: 'p1' }]));

  db.recordShot(base - 10 * 86400000, '/tmp/old.webp', 'a', 't');
  db.recordShot(base, '/tmp/new.webp', 'a', 't');
  const pruned = db.pruneShots(base - 86400000);
  ok('db: poda devolve só o arquivo antigo', pruned.length === 1 && pruned[0] === '/tmp/old.webp');

  db.attributeIdle('code', 'a.js', base + 7000, base + 8000);
  const after = db.appTotalsToday(dayStart.getTime());
  ok('db: attributeIdle soma tempo ocioso mantido ao app', (after.find(x => x.app === 'code') || {}).ms === 3000);

  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
})();

console.log(`\n${pass} verificações passaram.`);
