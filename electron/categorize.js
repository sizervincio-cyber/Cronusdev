'use strict';

// Regras de categorização: (app OU título casando um regex) → projectId.
// Aplicadas na LEITURA, de modo que editar uma regra recategoriza todo o
// histórico retroativamente. Módulo puro e testável.
//
// Regra: { id, pattern, field: 'app'|'title'|'either', projectId, flags }

function compile(rule) {
  try {
    return new RegExp(rule.pattern, rule.flags || 'i');
  } catch (_) {
    return null; // regex inválido → regra ignorada, não derruba a leitura
  }
}

// Retorna o projectId da primeira regra que casa, ou null.
function matchProjectId(app, title, rules) {
  for (const rule of rules || []) {
    const re = compile(rule);
    if (!re) continue;
    const field = rule.field || 'either';
    const hitApp = field !== 'title' && re.test(app || '');
    const hitTitle = field !== 'app' && re.test(title || '');
    if (hitApp || hitTitle) return rule.projectId || null;
  }
  return null;
}

// Anota uma lista de blocos { app, title, ... } com projectId derivado.
function categorize(blocks, rules) {
  return (blocks || []).map(b => ({ ...b, projectId: matchProjectId(b.app, b.title, rules) }));
}

module.exports = { matchProjectId, categorize };
