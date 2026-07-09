'use strict';

// Estado da aplicação + persistência em localStorage.
const Store = (() => {
  const KEY = 'devtime-manager:v1';

  const PROJECT_COLORS = [
    '#4f8cff', '#34d399', '#f0b429', '#f472b6',
    '#a78bfa', '#f87171', '#22d3ee', '#facc15',
  ];

  function defaults() {
    return {
      projects: [],   // { id, name, color, createdAt }
      tasks: [],      // { id, title, projectId, estimateMin, tags, status, createdAt, doneAt }
      entries: [],    // { id, taskId, projectId, start, end, note, source }
      settings: {
        focusMin: 25,
        shortBreakMin: 5,
        longBreakMin: 15,
        cyclesUntilLongBreak: 4,
        dailyGoalHours: 6,
        soundOn: true,
      },
      runningTimer: null, // { taskId, startedAt }
    };
  }

  function normalize(data) {
    const base = defaults();
    return {
      ...base,
      ...data,
      projects: Array.isArray(data.projects) ? data.projects : [],
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
      entries: Array.isArray(data.entries) ? data.entries : [],
      settings: { ...base.settings, ...(data.settings || {}) },
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? normalize(JSON.parse(raw)) : defaults();
    } catch (e) {
      console.warn('DevTime: dados locais inválidos, iniciando do zero.', e);
      return defaults();
    }
  }

  let state = load();
  const listeners = new Set();

  function save() {
    localStorage.setItem(KEY, JSON.stringify(state));
    listeners.forEach(fn => fn(state));
  }

  function subscribe(fn) {
    listeners.add(fn);
  }

  // ---------- consultas ----------

  const getProject = id => state.projects.find(p => p.id === id) || null;
  const getTask = id => state.tasks.find(t => t.id === id) || null;

  const entryDuration = e => new Date(e.end) - new Date(e.start);

  function entriesBetween(from, to) {
    return state.entries.filter(e => {
      const s = new Date(e.start);
      return s >= from && s < to;
    });
  }

  function totalBetween(from, to) {
    return entriesBetween(from, to).reduce((acc, e) => acc + entryDuration(e), 0);
  }

  function taskTotal(taskId) {
    return state.entries
      .filter(e => e.taskId === taskId)
      .reduce((acc, e) => acc + entryDuration(e), 0);
  }

  function projectTotal(projectId) {
    return state.entries
      .filter(e => e.projectId === projectId)
      .reduce((acc, e) => acc + entryDuration(e), 0);
  }

  // ---------- projetos ----------

  function addProject(name) {
    const p = {
      id: Utils.uid(),
      name: name.trim(),
      color: PROJECT_COLORS[state.projects.length % PROJECT_COLORS.length],
      createdAt: new Date().toISOString(),
    };
    state.projects.push(p);
    save();
    return p;
  }

  function deleteProject(id) {
    state.projects = state.projects.filter(p => p.id !== id);
    state.tasks.forEach(t => { if (t.projectId === id) t.projectId = null; });
    state.entries.forEach(e => { if (e.projectId === id) e.projectId = null; });
    save();
  }

  // ---------- tarefas ----------

  function addTask({ title, projectId, estimateMin, tags }) {
    const t = {
      id: Utils.uid(),
      title: title.trim(),
      projectId: projectId || null,
      estimateMin: estimateMin || null,
      tags: tags || [],
      status: 'todo',
      createdAt: new Date().toISOString(),
      doneAt: null,
    };
    state.tasks.push(t);
    save();
    return t;
  }

  function cycleTaskStatus(id) {
    const t = getTask(id);
    if (!t) return;
    const order = ['todo', 'doing', 'done'];
    t.status = order[(order.indexOf(t.status) + 1) % order.length];
    t.doneAt = t.status === 'done' ? new Date().toISOString() : null;
    save();
  }

  function deleteTask(id) {
    state.tasks = state.tasks.filter(t => t.id !== id);
    state.entries.forEach(e => { if (e.taskId === id) e.taskId = null; });
    if (state.runningTimer && state.runningTimer.taskId === id) {
      state.runningTimer.taskId = null;
    }
    save();
  }

  // ---------- registros de tempo ----------

  function addEntry({ taskId, start, end, note, source }) {
    const task = getTask(taskId);
    const e = {
      id: Utils.uid(),
      taskId: taskId || null,
      projectId: task ? task.projectId : null,
      start,
      end,
      note: (note || '').trim(),
      source: source || 'manual',
    };
    state.entries.push(e);
    state.entries.sort((a, b) => new Date(a.start) - new Date(b.start));
    save();
    return e;
  }

  function deleteEntry(id) {
    state.entries = state.entries.filter(e => e.id !== id);
    save();
  }

  // ---------- timer ----------

  function startTimer(taskId) {
    state.runningTimer = { taskId: taskId || null, startedAt: new Date().toISOString() };
    save();
  }

  // Descarta medições com menos de 5 segundos.
  function stopTimer(note) {
    const rt = state.runningTimer;
    if (!rt) return null;
    state.runningTimer = null;
    const elapsed = Date.now() - new Date(rt.startedAt).getTime();
    if (elapsed < 5000) {
      save();
      return { discarded: true };
    }
    return {
      entry: addEntry({
        taskId: rt.taskId,
        start: rt.startedAt,
        end: new Date().toISOString(),
        note,
        source: 'timer',
      }),
    };
  }

  // ---------- configurações e dados ----------

  function updateSettings(patch) {
    Object.assign(state.settings, patch);
    save();
  }

  function exportJson() {
    return JSON.stringify(state, null, 2);
  }

  function importJson(text) {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' ||
        !Array.isArray(data.projects) || !Array.isArray(data.tasks) || !Array.isArray(data.entries)) {
      throw new Error('Formato de backup inválido');
    }
    state = normalize(data);
    save();
  }

  function clearAll() {
    state = defaults();
    save();
  }

  return {
    get state() { return state; },
    subscribe,
    getProject, getTask,
    entryDuration, entriesBetween, totalBetween, taskTotal, projectTotal,
    addProject, deleteProject,
    addTask, cycleTaskStatus, deleteTask,
    addEntry, deleteEntry,
    startTimer, stopTimer,
    updateSettings, exportJson, importJson, clearAll,
  };
})();
