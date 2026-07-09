'use strict';

const App = (() => {
  const $ = sel => document.querySelector(sel);

  const STATUS_LABEL = {
    todo: ['A fazer', 'status-todo'],
    doing: ['Fazendo', 'status-doing'],
    done: ['Concluída', 'status-done'],
  };
  const SOURCE_LABEL = { timer: 'Timer', pomodoro: 'Pomodoro', manual: 'Manual' };

  const reportFilters = { period: 'week', project: '' };
  let lastReportEntries = [];
  let toastTimeout = null;

  // ---------- helpers ----------

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  const emptyMsg = txt => `<div class="empty">${txt}</div>`;

  // Reconstrói as opções de um <select> preservando a seleção atual.
  function fillSelect(sel, html) {
    const prev = sel.value;
    sel.innerHTML = html;
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
  }

  function taskOptions(includeDone) {
    const tasks = Store.state.tasks.filter(t => includeDone || t.status !== 'done');
    return ['<option value="">— Sem tarefa —</option>']
      .concat(tasks.map(t => {
        const p = Store.getProject(t.projectId);
        const label = Utils.escapeHtml(t.title) + (p ? ` · ${Utils.escapeHtml(p.name)}` : '');
        return `<option value="${t.id}">${label}</option>`;
      }))
      .join('');
  }

  function projectOptions() {
    return ['<option value="">— Sem projeto —</option>']
      .concat(Store.state.projects.map(p =>
        `<option value="${p.id}">${Utils.escapeHtml(p.name)}</option>`))
      .join('');
  }

  function projectFilterOptions() {
    return ['<option value="">Todos os projetos</option>', '<option value="none">Sem projeto</option>']
      .concat(Store.state.projects.map(p =>
        `<option value="${p.id}">${Utils.escapeHtml(p.name)}</option>`))
      .join('');
  }

  // Parcela do timer em andamento que cai dentro do intervalo [from, to).
  function runningOverlap(from, to) {
    const rt = Store.state.runningTimer;
    if (!rt) return 0;
    const start = Math.max(new Date(rt.startedAt).getTime(), from.getTime());
    const end = Math.min(Date.now(), to.getTime());
    return Math.max(0, end - start);
  }

  function fmtPomo(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    if (s >= 3600) return Utils.fmtClock(ms);
    return `${Utils.pad(Math.floor(s / 60))}:${Utils.pad(s % 60)}`;
  }

  // ---------- navegação ----------

  function switchView(name) {
    document.querySelectorAll('.view').forEach(v =>
      v.classList.toggle('active', v.id === `view-${name}`));
    document.querySelectorAll('.nav-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.view === name));
  }

  // ---------- dashboard ----------

  function renderDashboard() {
    const day0 = Utils.startOfDay();
    const day1 = new Date(day0.getTime() + 86400000);
    const week0 = Utils.startOfWeek();
    const week1 = new Date(week0.getTime() + 7 * 86400000);

    const todayMs = Store.totalBetween(day0, day1) + runningOverlap(day0, day1);
    const weekMs = Store.totalBetween(week0, week1) + runningOverlap(week0, week1);

    $('#stat-today').textContent = Utils.fmtDuration(todayMs);
    $('#stat-week').textContent = Utils.fmtDuration(weekMs);

    const goalMs = Store.state.settings.dailyGoalHours * 3600000;
    const pct = goalMs > 0 ? Math.round((todayMs / goalMs) * 100) : 0;
    $('#stat-goal').textContent = `${pct}%`;
    $('#goal-bar').style.width = `${Utils.clamp(pct, 0, 100)}%`;
    $('#goal-bar').style.background = pct >= 100 ? 'var(--green)' : 'var(--accent)';

    $('#stat-pomos').textContent = Store.entriesBetween(day0, day1)
      .filter(e => e.source === 'pomodoro').length;

    renderChart();
    renderDashProjects(week0, week1);
    renderDashRecent();
  }

  function renderChart() {
    const today0 = Utils.startOfDay();
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d0 = new Date(today0.getTime() - i * 86400000);
      const d1 = new Date(d0.getTime() + 86400000);
      days.push({ d0, total: Store.totalBetween(d0, d1) + runningOverlap(d0, d1) });
    }
    const max = Math.max(...days.map(d => d.total), 1);
    $('#chart-week').innerHTML = days.map(({ d0, total }) => {
      const pct = total === 0 ? 0 : Math.max(6, Math.round((total / max) * 100));
      const label = d0.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
      const isToday = Utils.dateKey(d0) === Utils.dateKey(new Date());
      return `<div class="chart-col" title="${Utils.fmtDuration(total)}">
        <div class="chart-value">${total ? Utils.fmtHours(total) : ''}</div>
        <div class="chart-bar-wrap">
          <div class="chart-bar ${total ? 'has-time' : ''} ${isToday ? 'today' : ''}" style="height:${pct}%"></div>
        </div>
        <div class="chart-label">${label}</div>
      </div>`;
    }).join('');
  }

  function renderDashProjects(from, to) {
    const byProject = new Map();
    Store.entriesBetween(from, to).forEach(e => {
      const key = e.projectId || '';
      byProject.set(key, (byProject.get(key) || 0) + Store.entryDuration(e));
    });
    const rows = [...byProject.entries()].sort((a, b) => b[1] - a[1]);
    const total = rows.reduce((acc, [, ms]) => acc + ms, 0);

    if (!rows.length) {
      $('#dash-projects').innerHTML = emptyMsg('Nenhum tempo registrado nesta semana.');
      return;
    }
    $('#dash-projects').innerHTML = rows.map(([id, ms]) => {
      const p = Store.getProject(id);
      const color = p ? p.color : 'var(--muted)';
      const name = p ? Utils.escapeHtml(p.name) : 'Sem projeto';
      const pct = total ? Math.round((ms / total) * 100) : 0;
      return `<div class="row">
        <span class="dot" style="background:${color}"></span>
        <div class="row-main">
          <div class="row-title">${name}</div>
          <div class="pct-bar"><div style="width:${pct}%;background:${color}"></div></div>
        </div>
        <div class="mono row-time">${Utils.fmtDuration(ms)} · ${pct}%</div>
      </div>`;
    }).join('');
  }

  function renderDashRecent() {
    const entries = [...Store.state.entries]
      .sort((a, b) => new Date(b.start) - new Date(a.start))
      .slice(0, 8);
    if (!entries.length) {
      $('#dash-recent').innerHTML = emptyMsg('Nenhum registro ainda. Inicie o timer ou um Pomodoro para começar. 🚀');
      return;
    }
    $('#dash-recent').innerHTML = entries.map(e => {
      const t = Store.getTask(e.taskId);
      const p = Store.getProject(e.projectId);
      return `<div class="row">
        <div class="row-main">
          <div class="row-title">${t ? Utils.escapeHtml(t.title) : '<span class="muted">Sem tarefa</span>'}</div>
          <div class="row-sub">
            ${p ? `<span class="dot" style="background:${p.color}"></span>${Utils.escapeHtml(p.name)}` : ''}
            <span>${Utils.fmtDate(e.start)} · ${Utils.fmtTime(e.start)}–${Utils.fmtTime(e.end)}</span>
            <span class="tag">${SOURCE_LABEL[e.source] || e.source}</span>
          </div>
        </div>
        <div class="mono row-time">${Utils.fmtDuration(Store.entryDuration(e))}</div>
      </div>`;
    }).join('');
  }

  // ---------- timer & tarefas ----------

  function renderTimerCard() {
    const rt = Store.state.runningTimer;
    const btn = $('#btn-timer-toggle');
    const sel = $('#timer-task-select');
    fillSelect(sel, taskOptions(false));

    if (rt) {
      if (rt.taskId && ![...sel.options].some(o => o.value === rt.taskId)) {
        const t = Store.getTask(rt.taskId);
        if (t) sel.insertAdjacentHTML('beforeend',
          `<option value="${t.id}">${Utils.escapeHtml(t.title)}</option>`);
      }
      if (rt.taskId) sel.value = rt.taskId;
      sel.disabled = true;
      btn.textContent = '■ Parar e salvar';
      btn.classList.remove('primary');
      btn.classList.add('danger');
      const t = Store.getTask(rt.taskId);
      $('#timer-running-info').textContent =
        `Rodando desde ${Utils.fmtTime(rt.startedAt)}${t ? ` · ${t.title}` : ''}`;
      $('#timer-display').textContent =
        Utils.fmtClock(Date.now() - new Date(rt.startedAt).getTime());
    } else {
      sel.disabled = false;
      btn.textContent = '▶ Iniciar';
      btn.classList.remove('danger');
      btn.classList.add('primary');
      $('#timer-running-info').textContent = '';
      $('#timer-display').textContent = '00:00:00';
    }
  }

  function renderTasks() {
    const order = { doing: 0, todo: 1, done: 2 };
    const tasks = [...Store.state.tasks].sort((a, b) =>
      order[a.status] - order[b.status] || new Date(b.createdAt) - new Date(a.createdAt));

    if (!tasks.length) {
      $('#task-list').innerHTML = emptyMsg('Nenhuma tarefa ainda. Crie a primeira acima. 👆');
      return;
    }
    const rt = Store.state.runningTimer;
    $('#task-list').innerHTML = tasks.map(t => {
      const p = Store.getProject(t.projectId);
      let total = Store.taskTotal(t.id);
      if (rt && rt.taskId === t.id) total += Date.now() - new Date(rt.startedAt).getTime();
      const est = t.estimateMin ? ` / ${Utils.fmtDuration(t.estimateMin * 60000)}` : '';
      const [label, cls] = STATUS_LABEL[t.status] || STATUS_LABEL.todo;
      return `<div class="row task-row ${t.status === 'done' ? 'row-done' : ''}">
        <button class="pill ${cls}" data-action="task-status" data-id="${t.id}" title="Alterar status">${label}</button>
        <div class="row-main">
          <div class="row-title">${Utils.escapeHtml(t.title)}</div>
          <div class="row-sub">
            ${p ? `<span class="dot" style="background:${p.color}"></span>${Utils.escapeHtml(p.name)}`
                : '<span>Sem projeto</span>'}
            ${(t.tags || []).map(tag => `<span class="tag">${Utils.escapeHtml(tag)}</span>`).join('')}
          </div>
        </div>
        <div class="mono row-time">${Utils.fmtDuration(total)}${est}</div>
        <button class="icon-btn" data-action="task-play" data-id="${t.id}" title="Iniciar timer nesta tarefa">▶</button>
        <button class="icon-btn danger" data-action="task-delete" data-id="${t.id}" title="Excluir tarefa">✕</button>
      </div>`;
    }).join('');
  }

  function renderProjects() {
    const projects = Store.state.projects;
    if (!projects.length) {
      $('#project-list').innerHTML = emptyMsg('Nenhum projeto ainda.');
      return;
    }
    $('#project-list').innerHTML = projects.map(p => {
      const nTasks = Store.state.tasks.filter(t => t.projectId === p.id).length;
      return `<div class="row">
        <span class="dot" style="background:${p.color}"></span>
        <div class="row-main">
          <div class="row-title">${Utils.escapeHtml(p.name)}</div>
          <div class="row-sub">${nTasks} tarefa(s)</div>
        </div>
        <div class="mono row-time">${Utils.fmtDuration(Store.projectTotal(p.id))}</div>
        <button class="icon-btn danger" data-action="project-delete" data-id="${p.id}" title="Excluir projeto">✕</button>
      </div>`;
    }).join('');
  }

  // ---------- pomodoro ----------

  function renderPomodoro() {
    const st = Pomodoro.getState();
    const settings = Store.state.settings;

    const phaseEl = $('#pomo-phase');
    phaseEl.textContent = st.phaseLabel;
    phaseEl.className = `pomo-phase phase-${st.phase}`;

    $('#pomo-time').textContent = fmtPomo(st.remaining);

    const filled = Math.min(st.completedFocus, settings.cyclesUntilLongBreak);
    $('#pomo-cycles').innerHTML = Array.from({ length: settings.cyclesUntilLongBreak }, (_, i) =>
      `<span class="cycle-dot ${i < filled ? 'filled' : ''}"></span>`).join('');

    $('#btn-pomo-toggle').textContent = st.running ? '⏸ Pausar' : '▶ Iniciar';

    const sel = $('#pomo-task-select');
    fillSelect(sel, taskOptions(false));
    if (st.taskId && [...sel.options].some(o => o.value === st.taskId)) {
      sel.value = st.taskId;
    }
  }

  // ---------- relatórios ----------

  function reportRange() {
    const now = new Date();
    switch (reportFilters.period) {
      case 'today': {
        const s = Utils.startOfDay(now);
        return [s, new Date(s.getTime() + 86400000)];
      }
      case 'week': {
        const s = Utils.startOfWeek(now);
        return [s, new Date(s.getTime() + 7 * 86400000)];
      }
      case 'month': {
        const s = Utils.startOfMonth(now);
        const e = new Date(s);
        e.setMonth(e.getMonth() + 1);
        return [s, e];
      }
      default:
        return [new Date(0), new Date(8640000000000000)];
    }
  }

  function renderReports() {
    fillSelect($('#report-project'), projectFilterOptions());
    $('#report-period').value = reportFilters.period;
    $('#report-project').value = reportFilters.project;

    const [from, to] = reportRange();
    let entries = Store.entriesBetween(from, to);
    if (reportFilters.project === 'none') entries = entries.filter(e => !e.projectId);
    else if (reportFilters.project) entries = entries.filter(e => e.projectId === reportFilters.project);
    entries = [...entries].sort((a, b) => new Date(b.start) - new Date(a.start));
    lastReportEntries = entries;

    const total = entries.reduce((acc, e) => acc + Store.entryDuration(e), 0);
    const days = new Set(entries.map(e => Utils.dateKey(e.start))).size;
    $('#report-summary').innerHTML = `
      <div class="summary-item"><span>Total</span><strong class="mono">${Utils.fmtDuration(total)}</strong></div>
      <div class="summary-item"><span>Registros</span><strong class="mono">${entries.length}</strong></div>
      <div class="summary-item"><span>Dias ativos</span><strong class="mono">${days}</strong></div>
      <div class="summary-item"><span>Média / dia ativo</span><strong class="mono">${days ? Utils.fmtDuration(total / days) : '—'}</strong></div>`;

    $('#report-tbody').innerHTML = entries.length
      ? entries.map(e => {
          const t = Store.getTask(e.taskId);
          const p = Store.getProject(e.projectId);
          return `<tr>
            <td>${Utils.fmtDate(e.start)}</td>
            <td class="mono">${Utils.fmtTime(e.start)}–${Utils.fmtTime(e.end)}</td>
            <td class="mono">${Utils.fmtDuration(Store.entryDuration(e))}</td>
            <td>${t ? Utils.escapeHtml(t.title) : '<span class="muted">—</span>'}</td>
            <td>${p ? `<span class="dot" style="background:${p.color}"></span>${Utils.escapeHtml(p.name)}` : '<span class="muted">—</span>'}</td>
            <td><span class="tag">${SOURCE_LABEL[e.source] || Utils.escapeHtml(e.source)}</span></td>
            <td class="note-cell" title="${Utils.escapeHtml(e.note || '')}">${Utils.escapeHtml(e.note || '')}</td>
            <td><button class="icon-btn danger" data-action="entry-delete" data-id="${e.id}" title="Excluir registro">✕</button></td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="8" class="empty">Nenhum registro no período selecionado.</td></tr>';
  }

  function exportCsv() {
    if (!lastReportEntries.length) {
      toast('Nada para exportar no período selecionado.');
      return;
    }
    const rows = [['data', 'inicio', 'fim', 'duracao_min', 'tarefa', 'projeto', 'origem', 'anotacao']];
    [...lastReportEntries].reverse().forEach(e => {
      const t = Store.getTask(e.taskId);
      const p = Store.getProject(e.projectId);
      rows.push([
        Utils.fmtDate(e.start),
        Utils.fmtTime(e.start),
        Utils.fmtTime(e.end),
        Math.round(Store.entryDuration(e) / 60000),
        t ? t.title : '',
        p ? p.name : '',
        SOURCE_LABEL[e.source] || e.source,
        e.note || '',
      ]);
    });
    const csv = '\ufeff' + rows
      .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';'))
      .join('\r\n');
    Utils.download(`devtime-relatorio-${Utils.dateKey(new Date())}.csv`, csv, 'text/csv');
    toast('Relatório CSV exportado!');
  }

  // ---------- configurações ----------

  function fillSettingsForm() {
    const s = Store.state.settings;
    $('#set-focus').value = s.focusMin;
    $('#set-short').value = s.shortBreakMin;
    $('#set-long').value = s.longBreakMin;
    $('#set-cycles').value = s.cyclesUntilLongBreak;
    $('#set-goal').value = s.dailyGoalHours;
    $('#set-sound').checked = s.soundOn;
  }

  function saveSettings(ev) {
    ev.preventDefault();
    Store.updateSettings({
      focusMin: Utils.clamp(parseInt($('#set-focus').value, 10) || 25, 1, 180),
      shortBreakMin: Utils.clamp(parseInt($('#set-short').value, 10) || 5, 1, 60),
      longBreakMin: Utils.clamp(parseInt($('#set-long').value, 10) || 15, 1, 120),
      cyclesUntilLongBreak: Utils.clamp(parseInt($('#set-cycles').value, 10) || 4, 1, 12),
      dailyGoalHours: Utils.clamp(parseFloat($('#set-goal').value) || 6, 0.5, 24),
      soundOn: $('#set-sound').checked,
    });
    fillSettingsForm();
    Pomodoro.onSettingsChanged();
    toast('Configurações salvas!');
  }

  // ---------- barra lateral / título ----------

  function renderChip() {
    const rt = Store.state.runningTimer;
    const chip = $('#sidebar-timer-chip');
    chip.classList.toggle('hidden', !rt);
    if (rt) {
      const t = Store.getTask(rt.taskId);
      $('#chip-task').textContent = t ? t.title : 'Sem tarefa';
      $('#chip-elapsed').textContent = Utils.fmtClock(Date.now() - new Date(rt.startedAt).getTime());
    }
  }

  function updateTitle() {
    const ps = Pomodoro.getState();
    const rt = Store.state.runningTimer;
    if (ps.running) {
      document.title = `${fmtPomo(ps.remaining)} ${ps.phase === 'focus' ? '🍅' : '☕'} · DevTime Manager`;
    } else if (rt) {
      document.title = `⏱ ${Utils.fmtClock(Date.now() - new Date(rt.startedAt).getTime())} · DevTime Manager`;
    } else {
      document.title = 'DevTime Manager';
    }
  }

  // ---------- ações ----------

  function startTimerFor(taskId) {
    if (Store.state.runningTimer) Store.stopTimer('');
    Store.startTimer(taskId);
    toast('Timer iniciado!');
  }

  function onDocClick(ev) {
    const viewBtn = ev.target.closest('[data-view]');
    if (viewBtn) {
      switchView(viewBtn.dataset.view);
      return;
    }
    const actionEl = ev.target.closest('[data-action]');
    if (!actionEl) return;
    const { action, id } = actionEl.dataset;
    switch (action) {
      case 'task-status':
        Store.cycleTaskStatus(id);
        break;
      case 'task-play':
        startTimerFor(id);
        switchView('tracker');
        break;
      case 'task-delete':
        if (confirm('Excluir esta tarefa? Os registros de tempo dela serão mantidos.')) {
          Store.deleteTask(id);
        }
        break;
      case 'project-delete':
        if (confirm('Excluir este projeto? Tarefas e registros serão mantidos, sem projeto.')) {
          Store.deleteProject(id);
        }
        break;
      case 'entry-delete':
        if (confirm('Excluir este registro de tempo?')) {
          Store.deleteEntry(id);
        }
        break;
    }
  }

  function toggleTimer() {
    if (Store.state.runningTimer) {
      const result = Store.stopTimer($('#timer-note').value);
      $('#timer-note').value = '';
      toast(result && result.discarded
        ? 'Medição muito curta (menos de 5s) — descartada.'
        : 'Tempo registrado!');
    } else {
      Store.startTimer($('#timer-task-select').value);
    }
  }

  function submitTask(ev) {
    ev.preventDefault();
    const title = $('#task-title').value.trim();
    if (!title) return;
    const tags = $('#task-tags').value
      .split(',').map(s => s.trim()).filter(Boolean).slice(0, 8);
    Store.addTask({
      title,
      projectId: $('#task-project').value,
      estimateMin: parseInt($('#task-estimate').value, 10) || null,
      tags,
    });
    ev.target.reset();
    toast('Tarefa criada!');
  }

  function submitProject(ev) {
    ev.preventDefault();
    const name = $('#project-name').value.trim();
    if (!name) return;
    Store.addProject(name);
    ev.target.reset();
    toast('Projeto criado!');
  }

  function submitManual(ev) {
    ev.preventDefault();
    const date = $('#manual-date').value;
    const time = $('#manual-start').value;
    const durationMin = parseInt($('#manual-duration').value, 10);
    if (!date || !time || !durationMin || durationMin < 1) return;
    const start = new Date(`${date}T${time}`);
    if (isNaN(start)) return;
    const end = new Date(start.getTime() + durationMin * 60000);
    Store.addEntry({
      taskId: $('#manual-task').value,
      start: start.toISOString(),
      end: end.toISOString(),
      note: $('#manual-note').value,
      source: 'manual',
    });
    ev.target.reset();
    $('#manual-date').value = Utils.dateKey(new Date());
    toast('Registro adicionado!');
  }

  function importBackup(ev) {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    file.text().then(text => {
      try {
        Store.importJson(text);
        fillSettingsForm();
        toast('Backup importado com sucesso!');
      } catch (_) {
        alert('Arquivo de backup inválido.');
      }
    });
  }

  function clearAllData() {
    if (confirm('Isso apagará TODOS os seus projetos, tarefas e registros de tempo. Tem certeza?')) {
      Store.clearAll();
      fillSettingsForm();
      toast('Todos os dados foram apagados.');
    }
  }

  // ---------- ciclo de renderização ----------

  function renderAll() {
    renderChip();
    renderDashboard();
    renderTimerCard();
    renderTasks();
    renderProjects();
    fillSelect($('#task-project'), projectOptions());
    fillSelect($('#manual-task'), taskOptions(true));
    renderPomodoro();
    renderReports();
  }

  function tick() {
    const rt = Store.state.runningTimer;
    if (rt) {
      const elapsed = Date.now() - new Date(rt.startedAt).getTime();
      $('#timer-display').textContent = Utils.fmtClock(elapsed);
      $('#chip-elapsed').textContent = Utils.fmtClock(elapsed);
    }
    Pomodoro.tick();
    $('#pomo-time').textContent = fmtPomo(Pomodoro.getState().remaining);
    updateTitle();
  }

  // ---------- inicialização ----------

  function init() {
    document.addEventListener('click', onDocClick);

    $('#btn-timer-toggle').addEventListener('click', toggleTimer);
    $('#form-task').addEventListener('submit', submitTask);
    $('#form-project').addEventListener('submit', submitProject);
    $('#form-manual').addEventListener('submit', submitManual);
    $('#form-settings').addEventListener('submit', saveSettings);

    $('#btn-pomo-toggle').addEventListener('click', () => Pomodoro.toggle());
    $('#btn-pomo-skip').addEventListener('click', () => Pomodoro.skip());
    $('#btn-pomo-reset').addEventListener('click', () => Pomodoro.resetAll());
    $('#pomo-task-select').addEventListener('change', ev => Pomodoro.setTask(ev.target.value));

    $('#report-period').addEventListener('change', ev => {
      reportFilters.period = ev.target.value;
      renderReports();
    });
    $('#report-project').addEventListener('change', ev => {
      reportFilters.project = ev.target.value;
      renderReports();
    });
    $('#btn-export-csv').addEventListener('click', exportCsv);

    $('#btn-backup').addEventListener('click', () => {
      Utils.download(`devtime-backup-${Utils.dateKey(new Date())}.json`,
        Store.exportJson(), 'application/json');
      toast('Backup baixado!');
    });
    $('#file-import').addEventListener('change', importBackup);
    $('#btn-clear').addEventListener('click', clearAllData);

    $('#manual-date').value = Utils.dateKey(new Date());

    Store.subscribe(renderAll);
    Pomodoro.onChange = renderPomodoro;

    fillSettingsForm();
    renderAll();
    setInterval(tick, 1000);
  }

  return { init };
})();

App.init();
