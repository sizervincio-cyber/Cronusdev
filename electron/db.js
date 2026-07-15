'use strict';

const merge = require('./merge');

// Camada de armazenamento local em SQLite (better-sqlite3, síncrono).
// O construtor `Database` é injetado para permitir testes com uma instância
// própria; em produção o main passa require('better-sqlite3').
//
// Blocos de janela são acumulados em memória (merge) e persistidos em lote
// via flush() — a cada ~15s — mantendo o custo por heartbeat desprezível.

function createDb(Database, dbPath, { pulsetime = 2500 } = {}) {
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS window_events (
      id    INTEGER PRIMARY KEY,
      app   TEXT NOT NULL,
      title TEXT,
      start INTEGER NOT NULL,
      end   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_we_start ON window_events(start);

    CREATE TABLE IF NOT EXISTS idle_events (
      id    INTEGER PRIMARY KEY,
      start INTEGER NOT NULL,
      end   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ie_start ON idle_events(start);

    CREATE TABLE IF NOT EXISTS shots (
      id    INTEGER PRIMARY KEY,
      ts    INTEGER NOT NULL,
      path  TEXT NOT NULL,
      app   TEXT,
      title TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_shots_ts ON shots(ts);

    CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  const state = merge.createState();

  const stmt = {
    insertWE: db.prepare('INSERT INTO window_events (app, title, start, end) VALUES (?, ?, ?, ?)'),
    updateWE: db.prepare('UPDATE window_events SET end = ? WHERE id = ?'),
    insertIdle: db.prepare('INSERT INTO idle_events (start, end) VALUES (?, ?)'),
    insertShot: db.prepare('INSERT INTO shots (ts, path, app, title) VALUES (?, ?, ?, ?)'),
    getMeta: db.prepare('SELECT value FROM meta WHERE key = ?'),
    setMeta: db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    totalsToday: db.prepare(
      'SELECT app, SUM(end - start) AS ms FROM window_events WHERE start >= ? AND start < ? GROUP BY app ORDER BY ms DESC'
    ),
    between: db.prepare(
      'SELECT app, title, start, end FROM window_events WHERE start >= ? AND start < ? ORDER BY start'
    ),
    oldShots: db.prepare('SELECT id, path FROM shots WHERE ts < ?'),
    delShots: db.prepare('DELETE FROM shots WHERE ts < ?'),
  };

  // Persiste os blocos acumulados. Blocos já gravados têm o `end` atualizado
  // (dbId != null); os novos são inseridos e recebem seu id.
  const flush = db.transaction(() => {
    for (const b of state.finalized) {
      if (b.dbId) stmt.updateWE.run(b.end, b.dbId);
      else stmt.insertWE.run(b.app, b.title, b.start, b.end);
    }
    state.finalized.length = 0;

    const c = state.current;
    if (c) {
      if (c.dbId) stmt.updateWE.run(c.end, c.dbId);
      else c.dbId = stmt.insertWE.run(c.app, c.title, c.start, c.end).lastInsertRowid;
    }
  });

  return {
    _db: db,
    _state: state,

    heartbeat(app, title, ts) {
      merge.heartbeat(state, app, title, ts, pulsetime);
    },
    closeCurrent() {
      merge.closeCurrent(state);
    },
    flush() {
      flush();
    },

    recordIdle(start, end) {
      stmt.insertIdle.run(start, end);
    },
    // Ao "manter" o tempo ocioso, atribui o intervalo ao app informado.
    attributeIdle(app, title, start, end) {
      stmt.insertWE.run(app, title || '', start, end);
    },

    recordShot(ts, path, app, title) {
      stmt.insertShot.run(ts, path, app || '', title || '');
    },
    // Remove registros de shots mais antigos que `beforeTs` e devolve os
    // caminhos, para o main apagar os arquivos correspondentes.
    pruneShots(beforeTs) {
      const rows = stmt.oldShots.all(beforeTs);
      stmt.delShots.run(beforeTs);
      return rows.map(r => r.path);
    },

    appTotalsToday(dayStart) {
      this.flush();
      const dayEnd = dayStart + 86400000;
      return stmt.totalsToday.all(dayStart, dayEnd).map(r => ({ app: r.app, ms: r.ms }));
    },
    activityBetween(from, to) {
      this.flush();
      return stmt.between.all(from, to);
    },

    getMeta(key, fallback = null) {
      const row = stmt.getMeta.get(key);
      if (!row) return fallback;
      try { return JSON.parse(row.value); } catch (_) { return fallback; }
    },
    setMeta(key, value) {
      stmt.setMeta.run(key, JSON.stringify(value));
    },

    close() {
      this.flush();
      db.close();
    },
  };
}

module.exports = { createDb };
