'use strict';

// Camada de integração desktop do renderer.
// Em modo web (navegador comum) window.devtime é undefined e este módulo
// não faz nada — as abas desktop permanecem ocultas e o app web fica intacto.

(function () {
  const D = window.devtime;
  if (!D || !D.isDesktop) return;

  const $ = sel => document.querySelector(sel);
  const el = (id) => document.getElementById(id);

  // revela a navegação exclusiva do desktop
  document.querySelectorAll('.desktop-only').forEach(n => n.classList.remove('hidden'));

  let paused = false;
  let rulesCache = [];

  // ---------- helpers ----------

  function toast(msg) {
    const t = el('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  const projectsLite = () => Store.state.projects.map(p => ({ id: p.id, name: p.name }));
  const projColor = id => { const p = Store.getProject(id); return p ? p.color : 'var(--muted)'; };
  const projName = id => { const p = Store.getProject(id); return p ? p.name : null; };

  function matchProject(app, title) {
    for (const r of rulesCache) {
      let re;
      try { re = new RegExp(r.pattern, r.flags || 'i'); } catch (_) { continue; }
      const field = r.field || 'either';
      const hitApp = field !== 'title' && re.test(app || '');
      const hitTitle = field !== 'app' && re.test(title || '');
      if (hitApp || hitTitle) return r.projectId || null;
    }
    return null;
  }

  function activeViewId() {
    const v = document.querySelector('.view.active');
    return v ? v.id : '';
  }

  // ---------- Atividade ----------

  async function renderActivity() {
    let totals = [];
    try { totals = await D.appTotalsToday(); } catch (_) {}
    const sum = totals.reduce((a, t) => a + t.ms, 0);
    el('act-total').textContent = Utils.fmtDuration(sum);
    el('act-apps').textContent = totals.length;

    const supported = await D.windowSupported().catch(() => true);
    el('act-state').textContent = paused ? 'Pausado' : (supported ? 'Gravando' : 'Só ocioso');
    el('activity-status').textContent = supported
      ? 'Rastreando a janela ativa automaticamente a cada segundo.'
      : 'Janela ativa indisponível neste ambiente (ex.: Wayland) — rastreando apenas ociosidade.';

    // tempo por app
    const max = Math.max(...totals.map(t => t.ms), 1);
    el('act-byapp').innerHTML = totals.length ? totals.slice(0, 12).map(t => {
      const pct = Math.round((t.ms / max) * 100);
      const pid = matchProject(t.app, '');
      const color = projColor(pid);
      return `<div class="row">
        <span class="dot" style="background:${color}"></span>
        <div class="row-main">
          <div class="row-title">${Utils.escapeHtml(t.app)}</div>
          <div class="pct-bar"><div style="width:${pct}%;background:${color}"></div></div>
        </div>
        <div class="mono row-time">${Utils.fmtDuration(t.ms)}</div>
      </div>`;
    }).join('') : '<div class="empty">Nenhuma atividade capturada ainda. Deixe o app aberto enquanto trabalha.</div>';

    // linha do tempo
    let blocks = [];
    try { blocks = await D.timeline(); } catch (_) {}
    blocks = blocks.filter(b => b.end - b.start >= 20000); // ignora piscadas < 20s
    el('act-timeline').innerHTML = blocks.length ? blocks.slice().reverse().map(b => {
      const pid = matchProject(b.app, b.title);
      const color = projColor(pid);
      const pn = projName(pid);
      return `<div class="tl-block" style="border-left-color:${color}">
        <span class="tl-time">${Utils.fmtTime(b.start)}</span>
        <span class="tl-app">${Utils.escapeHtml(b.app)}${b.title ? ' · ' + Utils.escapeHtml(b.title) : ''}${pn ? ` <span class="tag">${Utils.escapeHtml(pn)}</span>` : ''}</span>
        <span class="tl-dur">${Utils.fmtDuration(b.end - b.start)}</span>
      </div>`;
    }).join('') : '<div class="empty">Sem blocos ainda hoje.</div>';
  }

  async function renderRules() {
    try { rulesCache = (await D.getRules()) || []; } catch (_) { rulesCache = []; }
    // opções de projeto
    el('rule-project').innerHTML = Store.state.projects
      .map(p => `<option value="${p.id}">${Utils.escapeHtml(p.name)}</option>`).join('')
      || '<option value="">— crie um projeto primeiro —</option>';

    el('rule-list').innerHTML = rulesCache.length ? rulesCache.map((r, i) => `
      <div class="row">
        <div class="row-main">
          <div class="row-title mono">/${Utils.escapeHtml(r.pattern)}/ <span class="muted small">(${r.field || 'either'})</span></div>
          <div class="row-sub"><span class="dot" style="background:${projColor(r.projectId)}"></span>${Utils.escapeHtml(projName(r.projectId) || 'projeto removido')}</div>
        </div>
        <button class="icon-btn danger" data-rule-del="${i}" title="Excluir regra">✕</button>
      </div>`).join('') : '<div class="empty">Nenhuma regra ainda.</div>';
  }

  async function saveRules() {
    await D.setRules(rulesCache);
    renderActivity();
  }

  // ---------- Insights (IA) ----------

  async function refreshAiState() {
    const hasKey = await D.aiHasKey().catch(() => false);
    el('ai-key-state').textContent = hasKey ? 'IA habilitada' : 'Defina ANTHROPIC_API_KEY para habilitar';
    el('btn-ai-summary').disabled = !hasKey;
    el('btn-ai-analyze').disabled = !hasKey;
  }

  async function runSummary() {
    const out = el('ai-output');
    out.classList.add('thinking');
    out.textContent = 'Pensando…';
    D.syncProjects(projectsLite());
    const res = await D.aiSummary(projectsLite());
    out.classList.remove('thinking');
    out.textContent = res.text;
  }

  async function runAnalyze() {
    const out = el('ai-output');
    out.classList.add('thinking');
    out.textContent = 'Analisando o último momento…';
    const res = await D.aiAnalyzeLatest();
    out.classList.remove('thinking');
    out.textContent = res.text;
  }

  // ---------- Privacidade / captura ----------

  async function loadPrivacy() {
    const s = await D.getScreenshotSettings();
    if (s) {
      el('sh-enabled').checked = !!s.enabled;
      el('sh-interval').value = s.intervalMin;
      el('sh-width').value = s.maxWidth;
      el('sh-quality').value = s.quality;
      el('sh-blur').checked = !!s.blur;
      el('sh-retention').value = s.retentionDays;
      el('sh-denyapps').value = (s.denyApps || []).join('\n');
      el('sh-denytitle').value = s.denyTitle || '';
    }
    const auto = await D.getAutostart().catch(() => false);
    el('opt-autostart').checked = !!auto;
    refreshShotStatus();
  }

  async function refreshShotStatus() {
    const st = await D.captureStatus().catch(() => null);
    if (!st) return;
    const parts = [];
    parts.push(st.paused ? 'Tudo pausado.' : 'Ativo.');
    if (!st.sharp) parts.push('⚠️ sharp indisponível — screenshots desabilitados nesta instalação.');
    if (st.lastSkip) parts.push('Última: ' + st.lastSkip);
    el('sh-status').textContent = parts.join(' ');
  }

  // ---------- eventos ----------

  el('form-rule').addEventListener('submit', (e) => {
    e.preventDefault();
    const pattern = el('rule-pattern').value.trim();
    const projectId = el('rule-project').value;
    if (!pattern || !projectId) return;
    rulesCache.push({ pattern, field: el('rule-field').value, projectId, flags: 'i' });
    e.target.reset();
    renderRules().then(saveRules);
    toast('Regra adicionada');
  });

  el('rule-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rule-del]');
    if (!btn) return;
    rulesCache.splice(Number(btn.dataset.ruleDel), 1);
    renderRules().then(saveRules);
  });

  el('btn-ai-summary').addEventListener('click', runSummary);
  el('btn-ai-analyze').addEventListener('click', runAnalyze);

  el('form-shots').addEventListener('submit', async (e) => {
    e.preventDefault();
    await D.setScreenshotSettings({
      enabled: el('sh-enabled').checked,
      intervalMin: Number(el('sh-interval').value) || 10,
      maxWidth: Number(el('sh-width').value) || 1280,
      quality: Number(el('sh-quality').value) || 75,
      blur: el('sh-blur').checked,
      retentionDays: Number(el('sh-retention').value) || 7,
    });
    toast('Configurações de captura salvas');
    refreshShotStatus();
  });

  el('btn-save-deny').addEventListener('click', async () => {
    const denyApps = el('sh-denyapps').value.split('\n').map(s => s.trim()).filter(Boolean);
    await D.setScreenshotSettings({ denyApps, denyTitle: el('sh-denytitle').value.trim() });
    toast('Exclusões salvas');
  });

  el('btn-capture-now').addEventListener('click', async () => {
    await D.captureNow();
    toast('Captura solicitada');
    refreshShotStatus();
  });

  el('btn-toggle-pause').addEventListener('click', () => D.togglePause());

  el('opt-autostart').addEventListener('change', async (e) => {
    const now = await D.setAutostart(e.target.checked);
    e.target.checked = now;
    toast(now ? 'Inicialização automática ligada' : 'Inicialização automática desligada');
  });

  // pausa vinda da bandeja / atalho global
  D.onPauseChanged((p) => {
    paused = p;
    el('btn-toggle-pause').textContent = p ? '▶ Retomar tudo' : '⏸ Pausar tudo';
    if (activeViewId() === 'view-activity') renderActivity();
  });

  // retorno de ociosidade
  D.onIdleReturn((info) => {
    const min = Math.max(1, Math.round(info.ms / 60000));
    el('idle-text').textContent = `Você ficou ~${min}min ocioso${info.app ? ' (antes: ' + info.app + ')' : ''}. O que fazer com esse tempo?`;
    el('idle-modal').classList.remove('hidden');
    el('idle-keep').onclick = async () => { await D.resolveIdle('keep', info); el('idle-modal').classList.add('hidden'); renderActivity(); };
    el('idle-discard').onclick = async () => { await D.resolveIdle('discard', info); el('idle-modal').classList.add('hidden'); };
  });

  // re-renderiza ao trocar de aba
  document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => {
    const view = b.dataset.view;
    if (view === 'activity') { renderRules(); renderActivity(); }
    else if (view === 'insights') refreshAiState();
    else if (view === 'privacy') loadPrivacy();
  }));

  // mantém projetos sincronizados com o main e a aba de atividade viva
  Store.subscribe(() => {
    D.syncProjects(projectsLite());
    if (activeViewId() === 'view-activity') renderRules();
  });

  // init
  D.syncProjects(projectsLite());
  setInterval(() => { if (activeViewId() === 'view-activity') renderActivity(); }, 15000);
})();
