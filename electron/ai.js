'use strict';

const fs = require('fs');
const categorizeMod = require('./categorize');

// Camada de IA opcional (API do Claude). O app funciona 100% sem chave:
// se ANTHROPIC_API_KEY não estiver definida, hasKey() é false e os métodos
// retornam um aviso amigável em vez de chamar a rede.
//
// - Resumo diário: envia os eventos AGREGADOS do dia como TEXTO (barato) ao
//   claude-haiku-4-5. Nunca envia screenshots automaticamente.
// - "Analisar este momento": envia UMA imagem (visão) ao claude-sonnet-5,
//   apenas quando o usuário aciona.
// - Resumo noturno pela Batch API (metade do custo).

const MODEL_SUMMARY = 'claude-haiku-4-5';
const MODEL_VISION = 'claude-sonnet-5';

function fmtDur(ms) {
  const min = Math.round(ms / 60000);
  if (min < 1) return '<1min';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}min` : `${m}min`;
}

function firstText(msg) {
  const block = (msg.content || []).find(b => b.type === 'text');
  return block ? block.text : '';
}

function createAi({ db, log = () => {} }) {
  let client = null;
  const hasKey = () => !!process.env.ANTHROPIC_API_KEY;

  function getClient() {
    if (!hasKey()) return null;
    if (!client) {
      const Anthropic = require('@anthropic-ai/sdk');
      client = new Anthropic();
    }
    return client;
  }

  // Monta o texto agregado do dia (tempo por app e por projeto) para o resumo.
  function buildDailyText(dayStart, projects) {
    const nameById = new Map((projects || []).map(p => [p.id, p.name]));
    const rules = db.getMeta('categoryRules') || [];
    const totals = db.appTotalsToday(dayStart);
    const blocks = categorizeMod.categorize(
      db.activityBetween(dayStart, dayStart + 86400000), rules
    );

    const byProject = new Map();
    for (const b of blocks) {
      const key = b.projectId || '__none__';
      byProject.set(key, (byProject.get(key) || 0) + (b.end - b.start));
    }

    const lines = [];
    lines.push('Tempo por aplicativo hoje:');
    for (const t of totals.slice(0, 15)) lines.push(`- ${t.app}: ${fmtDur(t.ms)}`);
    lines.push('');
    lines.push('Tempo por projeto hoje:');
    for (const [pid, ms] of [...byProject.entries()].sort((a, b) => b[1] - a[1])) {
      const label = pid === '__none__' ? 'Sem projeto' : (nameById.get(pid) || 'Projeto removido');
      lines.push(`- ${label}: ${fmtDur(ms)}`);
    }
    return lines.join('\n');
  }

  const SUMMARY_PROMPT = (data) =>
    `Você é um assistente de produtividade. Com base nestes dados de uso do computador de hoje, ` +
    `escreva um resumo curto (3-5 frases), em português, do que a pessoa fez, destacando onde o tempo foi, ` +
    `padrões e uma sugestão prática. Não invente dados além dos fornecidos.\n\n${data}`;

  return {
    hasKey,

    async dailySummary(dayStart, projects) {
      if (!hasKey()) return { ok: false, text: 'Configure ANTHROPIC_API_KEY para gerar resumos com IA.' };
      const data = buildDailyText(dayStart, projects);
      if (!data.includes('- ')) return { ok: true, text: 'Ainda não há atividade registrada hoje.' };
      try {
        const msg = await getClient().messages.create({
          model: MODEL_SUMMARY,
          max_tokens: 1024,
          messages: [{ role: 'user', content: SUMMARY_PROMPT(data) }],
        });
        if (msg.stop_reason === 'refusal') return { ok: false, text: 'A IA recusou este pedido.' };
        return { ok: true, text: firstText(msg) };
      } catch (err) {
        log('erro no resumo IA: ' + err.message);
        return { ok: false, text: 'Falha ao chamar a IA: ' + err.message };
      }
    },

    // Analisa uma imagem WebP já capturada (opt-in, uma por vez).
    async analyzeMoment(filePath) {
      if (!hasKey()) return { ok: false, text: 'Configure ANTHROPIC_API_KEY para analisar screenshots.' };
      let data;
      try { data = fs.readFileSync(filePath).toString('base64'); }
      catch (err) { return { ok: false, text: 'Não foi possível ler a imagem: ' + err.message }; }
      try {
        const msg = await getClient().messages.create({
          model: MODEL_VISION,
          max_tokens: 1024,
          messages: [{
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/webp', data } },
              { type: 'text', text: 'Descreva em português, de forma objetiva, o que a pessoa estava fazendo nesta tela e em qual tipo de atividade/projeto isso se encaixa.' },
            ],
          }],
        });
        if (msg.stop_reason === 'refusal') return { ok: false, text: 'A IA recusou este pedido.' };
        return { ok: true, text: firstText(msg) };
      } catch (err) {
        log('erro na análise de imagem: ' + err.message);
        return { ok: false, text: 'Falha ao chamar a IA: ' + err.message };
      }
    },

    // Submete o resumo do dia via Batch API (50% mais barato) — para o job noturno.
    async submitDailyBatch(dayStart, projects) {
      if (!hasKey()) return { ok: false, id: null };
      const data = buildDailyText(dayStart, projects);
      try {
        const batch = await getClient().messages.batches.create({
          requests: [{
            custom_id: `summary-${dayStart}`,
            params: {
              model: MODEL_SUMMARY,
              max_tokens: 1024,
              messages: [{ role: 'user', content: SUMMARY_PROMPT(data) }],
            },
          }],
        });
        return { ok: true, id: batch.id };
      } catch (err) {
        log('erro ao submeter batch: ' + err.message);
        return { ok: false, id: null };
      }
    },
  };
}

module.exports = { createAi, MODEL_SUMMARY, MODEL_VISION };
