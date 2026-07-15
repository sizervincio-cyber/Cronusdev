'use strict';

// Lógica pura de mesclagem de "heartbeats" (amostras de 1s da janela ativa)
// em blocos contíguos, no estilo do ActivityWatch. Sem dependências —
// testável isoladamente (ver test/logic.test.js).
//
// Estado: { current, finalized }
//   current   = bloco em andamento { app, title, start, end, dbId } | null
//   finalized = blocos já encerrados aguardando persistência
//
// dbId é preenchido pela camada de dados quando o bloco é gravado; permite
// estender o `end` de um bloco já persistido em vez de duplicá-lo.

function createState() {
  return { current: null, finalized: [] };
}

// Registra uma amostra (app, título) no instante ts (ms epoch).
// Mescla com o bloco atual se for o mesmo par e a lacuna couber no pulsetime;
// caso contrário encerra o atual e inicia um novo.
function heartbeat(state, app, title, ts, pulsetime = 2500) {
  const c = state.current;
  if (c && c.app === app && c.title === title && ts - c.end <= pulsetime) {
    c.end = ts;
    return state;
  }
  if (c) state.finalized.push(c);
  state.current = { app, title, start: ts, end: ts, dbId: null };
  return state;
}

// Encerra o bloco atual (usado ao entrar em ociosidade, suspensão ou pausa).
function closeCurrent(state) {
  if (state.current) {
    state.finalized.push(state.current);
    state.current = null;
  }
  return state;
}

module.exports = { createState, heartbeat, closeCurrent };
