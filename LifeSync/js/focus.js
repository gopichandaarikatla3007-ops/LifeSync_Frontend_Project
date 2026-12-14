/**
 * LifeSync Focus Studio (Pomodoro Timer)
 * Uses absolute endTimestamp for drift-free accuracy across tab switches and sleep.
 */

import { appState, notifyStateChange } from './state.js';
import { saveEncryptedRecord, isUnlocked } from './security.js';
import { sendLocalNotification } from './notifications.js';
import {
  generateId,
  el,
  icon,
  refreshIcons,
  clearChildren,
  toLocalDateKey,
  addDaysLocal,
  formatDateDisplay,
  formatMinutes,
  showToast
} from './utils.js';

export const timerState = {
  mode: 'focus', // 'focus' | 'shortBreak' | 'longBreak'
  status: 'idle', // 'idle' | 'running' | 'paused'
  endTimestamp: null,
  remainingMs: 25 * 60 * 1000,
  totalMs: 25 * 60 * 1000,
  completedCycleCount: 0,
  selectedTaskId: '',
  tickInterval: null,
  onUiTick: null
};

export function getModeDurationMs(mode) {
  const s = appState.settings;
  if (mode === 'shortBreak') return (Number(s.shortBreakMinutes) || 5) * 60 * 1000;
  if (mode === 'longBreak') return (Number(s.longBreakMinutes) || 15) * 60 * 1000;
  return (Number(s.defaultFocusMinutes) || 25) * 60 * 1000;
}

export function formatTimerClock(ms) {
  const totalSec = Math.ceil(Math.max(0, ms) / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function syncTimerFromClock() {
  if (timerState.status !== 'running' || !timerState.endTimestamp) return;
  const now = Date.now();
  const rem = Math.max(0, timerState.endTimestamp - now);
  timerState.remainingMs = rem;

  if (rem <= 0) {
    completeCurrentSession(true);
  } else if (typeof timerState.onUiTick === 'function') {
    timerState.onUiTick();
  }
}

export function startTimer() {
  if (timerState.status === 'running') return;
  if (timerState.status === 'idle') {
    timerState.totalMs = getModeDurationMs(timerState.mode);
    timerState.remainingMs = timerState.totalMs;
  }
  timerState.endTimestamp = Date.now() + timerState.remainingMs;
  timerState.status = 'running';

  if (timerState.tickInterval) clearInterval(timerState.tickInterval);
  timerState.tickInterval = setInterval(syncTimerFromClock, 250);
  if (typeof timerState.onUiTick === 'function') timerState.onUiTick();
}

export function pauseTimer() {
  if (timerState.status !== 'running') return;
  syncTimerFromClock();
  timerState.status = 'paused';
  timerState.endTimestamp = null;
  if (timerState.tickInterval) {
    clearInterval(timerState.tickInterval);
    timerState.tickInterval = null;
  }
  if (typeof timerState.onUiTick === 'function') timerState.onUiTick();
}

export function resetTimer() {
  timerState.status = 'idle';
  timerState.endTimestamp = null;
  timerState.totalMs = getModeDurationMs(timerState.mode);
  timerState.remainingMs = timerState.totalMs;
  if (timerState.tickInterval) {
    clearInterval(timerState.tickInterval);
    timerState.tickInterval = null;
  }
  if (typeof timerState.onUiTick === 'function') timerState.onUiTick();
}

export function switchTimerMode(mode) {
  timerState.mode = mode;
  resetTimer();
}

export async function completeCurrentSession(genuinelyCompleted = true) {
  if (timerState.tickInterval) {
    clearInterval(timerState.tickInterval);
    timerState.tickInterval = null;
  }
  const finishedMode = timerState.mode;
  const durationMinutes = Math.round(timerState.totalMs / 60000);
  timerState.status = 'idle';
  timerState.endTimestamp = null;

  if (genuinelyCompleted && finishedMode === 'focus' && isUnlocked()) {
    const session = {
      id: generateId(),
      date: toLocalDateKey(),
      durationMinutes,
      taskId: timerState.selectedTaskId || '',
      completedAt: new Date().toISOString()
    };
    await saveEncryptedRecord('focusSessions', session);
    appState.focusSessions.push(session);
    timerState.completedCycleCount += 1;

    // Also increment actualDuration on linked task if present
    if (session.taskId) {
      const idx = appState.tasks.findIndex(t => t.id === session.taskId);
      if (idx >= 0) {
        const task = {
          ...appState.tasks[idx],
          actualDuration: (Number(appState.tasks[idx].actualDuration) || 0) + durationMinutes,
          updatedAt: new Date().toISOString()
        };
        await saveEncryptedRecord('tasks', task);
        appState.tasks[idx] = task;
      }
    }

    showToast('Focus session complete!', `${durationMinutes} minutes logged.`, 'success');
    sendLocalNotification('LifeSync Focus Complete', `Great work! You completed a ${durationMinutes}-minute focus session.`);
    notifyStateChange();

    const nextMode = timerState.completedCycleCount % 4 === 0 ? 'longBreak' : 'shortBreak';
    switchTimerMode(nextMode);
  } else if (genuinelyCompleted) {
    showToast('Break complete', 'Ready for your next focus session.', 'info');
    sendLocalNotification('LifeSync Break Complete', 'Time to start your next focus session.');
    switchTimerMode('focus');
  } else {
    // Skipped session: do NOT record in focusSessions
    const nextMode = finishedMode === 'focus' ? 'shortBreak' : 'focus';
    showToast('Session skipped', 'Skipped sessions are not counted in statistics.', 'info');
    switchTimerMode(nextMode);
  }
}

export function initFocusVisibilitySync() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncTimerFromClock();
    }
  });
  window.addEventListener('focus', syncTimerFromClock);
  window.addEventListener('pageshow', syncTimerFromClock);
}

export function resetFocusTimerOnLock() {
  if (timerState.tickInterval) {
    clearInterval(timerState.tickInterval);
    timerState.tickInterval = null;
  }
  timerState.status = 'idle';
  timerState.endTimestamp = null;
  timerState.selectedTaskId = '';
  timerState.onUiTick = null;
}

/* ---------------- Focus Studio View ---------------- */

export function getFocusStats(todayKey = toLocalDateKey()) {
  const todaySessions = appState.focusSessions.filter(s => s.date === todayKey);
  const todayMinutes = todaySessions.reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);

  const weekStartKey = toLocalDateKey(addDaysLocal(todayKey, -6));
  const weekMinutes = appState.focusSessions
    .filter(s => s.date >= weekStartKey && s.date <= todayKey)
    .reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);

  return {
    todayCount: todaySessions.length,
    todayMinutes,
    weekMinutes,
    totalSessions: appState.focusSessions.length
  };
}

export function renderFocusView(container) {
  const stats = getFocusStats();

  const timerDisplay = el('div', { className: 'timer-display', text: formatTimerClock(timerState.remainingMs) });
  const modeLabel = el('span', { className: 'badge badge-primary' });
  const ringCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const radius = 104;
  const circumference = 2 * Math.PI * radius;

  ringCircle.setAttribute('cx', '120');
  ringCircle.setAttribute('cy', '120');
  ringCircle.setAttribute('r', String(radius));
  ringCircle.setAttribute('class', 'score-ring-fg');
  ringCircle.setAttribute('stroke-dasharray', String(circumference));

  const bgCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  bgCircle.setAttribute('cx', '120');
  bgCircle.setAttribute('cy', '120');
  bgCircle.setAttribute('r', String(radius));
  bgCircle.setAttribute('class', 'score-ring-bg');

  const svgRing = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgRing.setAttribute('viewBox', '0 0 240 240');
  svgRing.setAttribute('class', 'score-ring-svg');
  svgRing.append(bgCircle, ringCircle);

  const primaryBtn = el('button', { type: 'button', className: 'btn btn-primary btn-lg' });
  const resetBtn = el('button', { type: 'button', className: 'btn btn-secondary btn-lg', onClick: resetTimer }, [icon('rotate-ccw', 18), 'Reset']);
  const skipBtn = el('button', { type: 'button', className: 'btn btn-ghost btn-lg', onClick: () => completeCurrentSession(false) }, [icon('skip-forward', 18), 'Skip']);

  function updateTimerUI() {
    timerDisplay.textContent = formatTimerClock(timerState.remainingMs);
    const ratio = timerState.totalMs > 0 ? timerState.remainingMs / timerState.totalMs : 1;
    ringCircle.setAttribute('stroke-dashoffset', String(circumference * (1 - ratio)));

    modeLabel.textContent = timerState.mode === 'focus'
      ? `Focus Session (${(timerState.completedCycleCount % 4) + 1}/4)`
      : timerState.mode === 'shortBreak' ? 'Short Break' : 'Long Break';

    clearChildren(primaryBtn);
    if (timerState.status === 'running') {
      primaryBtn.append(icon('pause', 18), 'Pause');
      primaryBtn.onclick = pauseTimer;
    } else if (timerState.status === 'paused') {
      primaryBtn.append(icon('play', 18), 'Resume');
      primaryBtn.onclick = startTimer;
    } else {
      primaryBtn.append(icon('play', 18), 'Start');
      primaryBtn.onclick = startTimer;
    }
    refreshIcons(primaryBtn);
  }

  timerState.onUiTick = updateTimerUI;

  const modeTabs = el('div', { className: 'tabs' }, [
    el('button', {
      type: 'button',
      className: `tab-btn ${timerState.mode === 'focus' ? 'is-active' : ''}`,
      text: `Focus (${appState.settings.defaultFocusMinutes}m)`,
      onClick: () => { switchTimerMode('focus'); clearChildren(container); renderFocusView(container); }
    }),
    el('button', {
      type: 'button',
      className: `tab-btn ${timerState.mode === 'shortBreak' ? 'is-active' : ''}`,
      text: `Short (${appState.settings.shortBreakMinutes}m)`,
      onClick: () => { switchTimerMode('shortBreak'); clearChildren(container); renderFocusView(container); }
    }),
    el('button', {
      type: 'button',
      className: `tab-btn ${timerState.mode === 'longBreak' ? 'is-active' : ''}`,
      text: `Long (${appState.settings.longBreakMinutes}m)`,
      onClick: () => { switchTimerMode('longBreak'); clearChildren(container); renderFocusView(container); }
    })
  ]);

  const activeTasks = appState.tasks.filter(t => t.status !== 'Completed');
  const taskSelect = el('select', {
    className: 'form-control',
    style: { maxWidth: '340px' },
    onChange: (e) => { timerState.selectedTaskId = e.target.value; }
  }, [
    el('option', { value: '', text: 'No specific task selected' }),
    ...activeTasks.map(t => el('option', {
      value: t.id,
      text: t.title,
      selected: timerState.selectedTaskId === t.id
    }))
  ]);

  const timerCard = el('div', { className: 'card timer-card' }, [
    modeTabs,
    el('div', { className: 'mt-4' }, [modeLabel]),
    el('div', { className: 'timer-ring-wrap' }, [
      svgRing,
      el('div', { className: 'score-ring-center' }, [timerDisplay])
    ]),
    el('div', { className: 'form-group', style: { width: '100%', alignItems: 'center' } }, [
      el('label', { className: 'form-label', text: 'Focus Task' }),
      taskSelect
    ]),
    el('div', { className: 'timer-controls' }, [primaryBtn, resetBtn, skipBtn])
  ]);

  // Right column: stats + duration customization + recent sessions
  const focusMinInput = el('input', { type: 'number', className: 'form-control', min: 1, max: 180, value: appState.settings.defaultFocusMinutes });
  const shortMinInput = el('input', { type: 'number', className: 'form-control', min: 1, max: 60, value: appState.settings.shortBreakMinutes });
  const longMinInput = el('input', { type: 'number', className: 'form-control', min: 1, max: 90, value: appState.settings.longBreakMinutes });

  const saveDurationsBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    text: 'Apply Durations',
    onClick: async () => {
      appState.settings.defaultFocusMinutes = Math.max(1, Math.min(180, Number(focusMinInput.value) || 25));
      appState.settings.shortBreakMinutes = Math.max(1, Math.min(60, Number(shortMinInput.value) || 5));
      appState.settings.longBreakMinutes = Math.max(1, Math.min(90, Number(longMinInput.value) || 15));
      await saveEncryptedRecord('settings', appState.settings);
      if (timerState.status === 'idle') resetTimer();
      showToast('Timer durations updated', 'Saved to your encrypted settings.', 'success');
      notifyStateChange();
    }
  });

  const recentList = el('div', { className: 'item-list' });
  const recentSessions = [...appState.focusSessions]
    .sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''))
    .slice(0, 6);

  if (recentSessions.length === 0) {
    recentList.appendChild(el('p', { className: 'text-muted', text: 'No completed focus sessions yet. Complete a timer cycle to log your first session.' }));
  } else {
    for (const s of recentSessions) {
      const linkedTask = s.taskId ? appState.tasks.find(t => t.id === s.taskId) : null;
      recentList.appendChild(el('div', { className: 'item-row' }, [
        el('div', { className: 'item-body' }, [
          el('div', { className: 'item-title', text: linkedTask ? linkedTask.title : 'Deep Focus Session' }),
          el('div', { className: 'item-meta' }, [
            el('span', { className: 'badge badge-success', text: `${s.durationMinutes} min` }),
            el('span', { text: formatDateDisplay(s.date, appState.settings.dateFormat) })
          ])
        ])
      ]));
    }
  }

  const rightCol = el('div', { className: 'dashboard-col' }, [
    el('div', { className: 'card' }, [
      el('h3', { className: 'card-title mb-4', text: 'Focus Summary' }),
      el('div', { className: 'form-row' }, [
        el('div', { className: 'kpi-card' }, [
          el('span', { className: 'kpi-top', text: 'Today' }),
          el('span', { className: 'kpi-value', text: formatMinutes(stats.todayMinutes) }),
          el('span', { className: 'kpi-meta', text: `${stats.todayCount} completed sessions` })
        ]),
        el('div', { className: 'kpi-card' }, [
          el('span', { className: 'kpi-top', text: 'Last 7 Days' }),
          el('span', { className: 'kpi-value', text: formatMinutes(stats.weekMinutes) }),
          el('span', { className: 'kpi-meta', text: `${stats.totalSessions} total all-time` })
        ])
      ])
    ]),
    el('div', { className: 'card' }, [
      el('h3', { className: 'card-title mb-4', text: 'Timer Durations (Minutes)' }),
      el('div', { className: 'form-row' }, [
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Focus' }), focusMinInput]),
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Short Break' }), shortMinInput])
      ]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Long Break' }), longMinInput]),
      saveDurationsBtn
    ]),
    el('div', { className: 'card' }, [
      el('h3', { className: 'card-title mb-4', text: 'Recent Completed Sessions' }),
      recentList
    ])
  ]);

  container.appendChild(el('div', { className: 'focus-studio-grid' }, [timerCard, rightCol]));
  updateTimerUI();
  refreshIcons(container);
}
