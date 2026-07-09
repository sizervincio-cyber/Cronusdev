'use strict';

// Máquina de estados do Pomodoro: foco → pausa curta (N vezes) → pausa longa.
// Sessões de foco concluídas viram registros de tempo automaticamente.
const Pomodoro = (() => {
  const PHASES = { focus: 'Foco', short: 'Pausa curta', long: 'Pausa longa' };

  let phase = 'focus';
  let running = false;
  let endAt = null;         // timestamp de término quando rodando
  let remainingMs = null;   // tempo restante quando pausado/parado
  let started = false;      // a fase atual já foi iniciada alguma vez?
  let completedFocus = 0;   // focos concluídos no ciclo atual
  let taskId = '';
  let onChange = null;

  function phaseDurationMs(p = phase) {
    const s = Store.state.settings;
    const minutes = { focus: s.focusMin, short: s.shortBreakMin, long: s.longBreakMin }[p];
    return Math.max(1, minutes) * 60000;
  }

  function remaining() {
    if (running) return Math.max(0, endAt - Date.now());
    return remainingMs ?? phaseDurationMs();
  }

  function notify() {
    if (onChange) onChange();
  }

  function startPhase(p, autoRun) {
    phase = p;
    started = !!autoRun;
    running = !!autoRun;
    if (running) {
      endAt = Date.now() + phaseDurationMs(p);
      remainingMs = null;
    } else {
      endAt = null;
      remainingMs = phaseDurationMs(p);
    }
    notify();
  }

  function toggle() {
    if (running) {
      remainingMs = remaining();
      running = false;
      endAt = null;
    } else {
      started = true;
      endAt = Date.now() + (remainingMs ?? phaseDurationMs());
      remainingMs = null;
      running = true;
    }
    notify();
  }

  // completed=true quando a fase terminou naturalmente (não por "pular").
  function advance(completed) {
    const s = Store.state.settings;
    if (phase === 'focus') {
      if (completed) {
        completedFocus += 1;
        const dur = phaseDurationMs('focus');
        const endTs = endAt ?? Date.now();
        // Registra a sessão de foco no histórico (dispara re-render via Store).
        Store.addEntry({
          taskId: taskId || null,
          start: new Date(endTs - dur).toISOString(),
          end: new Date(endTs).toISOString(),
          note: 'Sessão Pomodoro',
          source: 'pomodoro',
        });
        if (s.soundOn) beep();
      }
      const next = completedFocus > 0 && completedFocus % s.cyclesUntilLongBreak === 0 ? 'long' : 'short';
      startPhase(next, completed);
    } else {
      if (completed && s.soundOn) beep();
      if (phase === 'long') completedFocus = 0;
      startPhase('focus', completed);
    }
  }

  function skip() {
    advance(false);
  }

  function resetAll() {
    completedFocus = 0;
    startPhase('focus', false);
  }

  function tick() {
    if (running && remaining() <= 0) advance(true);
  }

  function setTask(id) {
    taskId = id || '';
  }

  // Se a fase atual ainda não começou, reflete novas durações das configurações.
  function onSettingsChanged() {
    if (!running && !started) {
      remainingMs = phaseDurationMs();
      notify();
    }
  }

  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.25].forEach(t => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = 880;
        gain.gain.value = 0.08;
        osc.start(ctx.currentTime + t);
        osc.stop(ctx.currentTime + t + 0.18);
      });
      setTimeout(() => ctx.close(), 1500);
    } catch (_) { /* áudio indisponível — segue sem som */ }
  }

  function getState() {
    return {
      phase,
      phaseLabel: PHASES[phase],
      running,
      remaining: remaining(),
      completedFocus,
      taskId,
    };
  }

  return {
    getState, toggle, skip, resetAll, tick, setTask, onSettingsChanged,
    set onChange(fn) { onChange = fn; },
  };
})();
