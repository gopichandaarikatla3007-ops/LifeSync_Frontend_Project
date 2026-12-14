/**
 * LifeSync Productivity Score & Analytics Insights (Chart.js)
 * All metrics derived strictly from actual decrypted user records.
 */

import { appState } from './state.js';
import { isHabitScheduledOn } from './habits.js';
import { calculateGoalProgress } from './goals.js';
import {
  el,
  icon,
  refreshIcons,
  clearChildren,
  toLocalDateKey,
  parseLocalDate,
  addDaysLocal,
  formatDateDisplay
} from './utils.js';

/**
 * Daily Life Score Formula:
 * Score = (Task Completion * 0.40) + (Habit Completion * 0.30) + (Focus Progress * 0.20) + (Planning Completion * 0.10)
 * Handles empty categories and division by zero explicitly.
 */
export function calculateDailyLifeScore(state, todayKey = toLocalDateKey()) {
  const tasksTodayOrOverdue = state.tasks.filter(t => t.dueDate && t.dueDate <= todayKey);
  const completedToday = state.tasks.filter(t =>
    t.status === 'Completed' && t.completedAt && toLocalDateKey(new Date(t.completedAt)) === todayKey
  );
  const taskDenom = Math.max(tasksTodayOrOverdue.length, completedToday.length);
  const taskCompletion = taskDenom > 0
    ? Math.min(100, Math.round((completedToday.length / taskDenom) * 100))
    : 0;

  const scheduledHabits = state.habits.filter(h => !h.archived && isHabitScheduledOn(h, todayKey));
  const completedHabitIds = new Set(
    state.habitLogs.filter(l => l.date === todayKey).map(l => l.habitId)
  );
  const completedHabitsToday = scheduledHabits.filter(h => completedHabitIds.has(h.id)).length;
  const habitCompletion = scheduledHabits.length > 0
    ? Math.round((completedHabitsToday / scheduledHabits.length) * 100)
    : 0;

  const focusMinutesToday = state.focusSessions
    .filter(s => s.date === todayKey)
    .reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);
  const focusTargetMinutes = (Number(state.settings?.defaultFocusMinutes) || 25) * 2; // 2 sessions default daily target
  const focusProgress = focusTargetMinutes > 0
    ? Math.min(100, Math.round((focusMinutesToday / focusTargetMinutes) * 100))
    : 0;

  // Planning completion: tasks with estimated durations + journal/events engagement
  const activeTasks = state.tasks.filter(t => t.status !== 'Completed');
  const plannedTasks = activeTasks.filter(t => Number(t.estimatedDuration) > 0 && Boolean(t.dueDate));
  const hasJournalToday = state.journalEntries.some(j => j.date === todayKey);
  let planningCompletion = 0;
  if (activeTasks.length > 0) {
    const ratio = (plannedTasks.length / activeTasks.length) * 80 + (hasJournalToday ? 20 : 0);
    planningCompletion = Math.min(100, Math.round(ratio));
  } else if (hasJournalToday || state.events.some(e => e.date === todayKey)) {
    planningCompletion = 100;
  }

  const totalScore = Math.round(
    (taskCompletion * 0.40) +
    (habitCompletion * 0.30) +
    (focusProgress * 0.20) +
    (planningCompletion * 0.10)
  );

  const hasAnyData = state.tasks.length > 0 || state.habits.length > 0 || state.focusSessions.length > 0 || state.journalEntries.length > 0;

  return {
    totalScore,
    hasAnyData,
    breakdown: {
      taskCompletion,
      habitCompletion,
      focusProgress,
      planningCompletion
    }
  };
}

let activeCharts = [];
let insightsRangeDays = 7;

export function destroyActiveCharts() {
  for (const ch of activeCharts) {
    try { ch.destroy(); } catch { /* ignore */ }
  }
  activeCharts = [];
}

function createChart(canvas, config) {
  if (typeof globalThis.Chart === 'undefined') return null;
  const chart = new globalThis.Chart(canvas.getContext('2d'), config);
  activeCharts.push(chart);
  return chart;
}

export function renderInsightsView(container) {
  destroyActiveCharts();
  const todayKey = toLocalDateKey();

  const hasData = appState.tasks.length > 0 || appState.habits.length > 0 || appState.focusSessions.length > 0 || appState.goals.length > 0;

  const toolbar = el('div', { className: 'toolbar' }, [
    el('div', { className: 'tabs' }, [
      el('button', {
        type: 'button',
        className: `tab-btn ${insightsRangeDays === 7 ? 'is-active' : ''}`,
        text: 'Weekly (7 Days)',
        onClick: () => { insightsRangeDays = 7; clearChildren(container); renderInsightsView(container); }
      }),
      el('button', {
        type: 'button',
        className: `tab-btn ${insightsRangeDays === 30 ? 'is-active' : ''}`,
        text: 'Monthly (30 Days)',
        onClick: () => { insightsRangeDays = 30; clearChildren(container); renderInsightsView(container); }
      })
    ])
  ]);

  container.appendChild(toolbar);

  if (!hasData) {
    container.appendChild(el('div', { className: 'card empty-state' }, [
      el('div', { className: 'empty-state-icon' }, [icon('bar-chart-3', 22)]),
      el('h3', { className: 'empty-state-title', text: 'Not enough data for insights yet' }),
      el('p', {
        className: 'empty-state-desc',
        text: 'Complete tasks, track habits, run focus sessions, or set goals. Your real analytics will appear here automatically.'
      })
    ]));
    refreshIcons(container);
    return;
  }

  const dates = [];
  for (let i = insightsRangeDays - 1; i >= 0; i--) {
    dates.push(toLocalDateKey(addDaysLocal(todayKey, -i)));
  }
  const labels = dates.map(d => formatDateDisplay(d, 'MMM d'));

  // 1. Task completion series
  const taskCounts = dates.map(dk =>
    appState.tasks.filter(t => t.status === 'Completed' && t.completedAt && toLocalDateKey(new Date(t.completedAt)) === dk).length
  );

  // 2. Focus minutes series
  const focusSeries = dates.map(dk =>
    appState.focusSessions.filter(s => s.date === dk).reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0)
  );

  // 3. Habit consistency series (%)
  const activeHabits = appState.habits.filter(h => !h.archived);
  const habitRateSeries = dates.map(dk => {
    const sched = activeHabits.filter(h => isHabitScheduledOn(h, dk));
    if (sched.length === 0) return 0;
    const done = sched.filter(h => appState.habitLogs.some(l => l.habitId === h.id && l.date === dk)).length;
    return Math.round((done / sched.length) * 100);
  });

  // 4. Priority distribution
  const prioOrder = ['Urgent', 'High', 'Medium', 'Low'];
  const prioCounts = prioOrder.map(p => appState.tasks.filter(t => t.priority === p).length);

  // 5. Most productive weekdays (completed tasks by day of week)
  const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  for (const t of appState.tasks) {
    if (t.status === 'Completed' && t.completedAt) {
      const dow = parseLocalDate(toLocalDateKey(new Date(t.completedAt))).getDay();
      weekdayCounts[dow]++;
    }
  }

  // 6. Goal progress
  const activeGoals = appState.goals.filter(g => !g.archived);
  const goalLabels = activeGoals.map(g => g.title.slice(0, 22));
  const goalPercents = activeGoals.map(g => calculateGoalProgress(g, appState.milestones, appState.tasks).percent);

  const chartsGrid = el('div', { className: 'charts-grid' });

  const makeChartCard = (title, subtitle) => {
    const canvas = el('canvas');
    const card = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('div', {}, [
          el('h3', { className: 'card-title', text: title }),
          el('p', { className: 'card-subtitle', text: subtitle })
        ])
      ]),
      el('div', { className: 'chart-box' }, [canvas])
    ]);
    chartsGrid.appendChild(card);
    return canvas;
  };

  const c1 = makeChartCard('Task Completion Trend', `Completed tasks over the last ${insightsRangeDays} days`);
  const c2 = makeChartCard('Focus Time Trend', 'Completed focus minutes per day');
  const c3 = makeChartCard('Habit Consistency (%)', 'Percentage of scheduled habits completed');
  const c4 = makeChartCard('Priority Distribution', 'All tasks grouped by priority level');
  const c5 = makeChartCard('Most Productive Weekdays', 'Tasks completed by day of the week');
  const c6 = makeChartCard('Goal Progress (%)', 'Completion percentage of active goals');

  container.appendChild(chartsGrid);

  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } }
  };

  createChart(c1, {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Tasks Completed', data: taskCounts, backgroundColor: '#4F46E5', borderRadius: 6 }] },
    options: { ...commonOptions, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  createChart(c2, {
    type: 'line',
    data: { labels, datasets: [{ label: 'Focus Minutes', data: focusSeries, borderColor: '#16A34A', backgroundColor: 'rgba(22,163,74,0.12)', fill: true, tension: 0.3 }] },
    options: { ...commonOptions, scales: { y: { beginAtZero: true } } }
  });

  createChart(c3, {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Habit %', data: habitRateSeries, backgroundColor: '#F59E0B', borderRadius: 6 }] },
    options: { ...commonOptions, scales: { y: { beginAtZero: true, max: 100 } } }
  });

  createChart(c4, {
    type: 'doughnut',
    data: {
      labels: prioOrder,
      datasets: [{ data: prioCounts, backgroundColor: ['#DC2626', '#F59E0B', '#4F46E5', '#94A3B8'] }]
    },
    options: { responsive: true, maintainAspectRatio: false }
  });

  createChart(c5, {
    type: 'bar',
    data: { labels: weekdayNames, datasets: [{ label: 'Completed Tasks', data: weekdayCounts, backgroundColor: '#6366F1', borderRadius: 6 }] },
    options: { ...commonOptions, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });

  createChart(c6, {
    type: 'bar',
    data: {
      labels: goalLabels.length ? goalLabels : ['No Active Goals'],
      datasets: [{ label: 'Progress %', data: goalPercents.length ? goalPercents : [0], backgroundColor: '#0284C7', borderRadius: 6 }]
    },
    options: { ...commonOptions, indexAxis: 'y', scales: { x: { beginAtZero: true, max: 100 } } }
  });

  refreshIcons(container);
}
