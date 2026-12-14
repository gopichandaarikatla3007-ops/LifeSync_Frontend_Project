/**
 * LifeSync Dashboard View
 * Real-time summary of tasks, habits, focus, goals, events, overload detection, and Daily Life Score.
 */

import { appState } from './state.js';
import { isTaskOverdue, openTaskModal, renderTaskRow } from './tasks.js';
import { isHabitScheduledOn, openHabitModal, toggleHabitLog } from './habits.js';
import { openEventModal } from './calendar.js';
import { getFocusStats } from './focus.js';
import { calculateGoalProgress } from './goals.js';
import { openJournalModal } from './journal.js';
import { detectWorkloadOverload, openSmartPlannerModal, rescheduleTaskToTomorrow } from './planner.js';
import { calculateDailyLifeScore } from './analytics.js';
import { router } from './router.js';
import {
  el,
  icon,
  refreshIcons,
  toLocalDateKey,
  addDaysLocal,
  formatDateDisplay,
  formatTimeDisplay,
  formatMinutes,
  getGreeting
} from './utils.js';

let dashboardChart = null;

export function destroyDashboardChart() {
  if (dashboardChart) {
    try { dashboardChart.destroy(); } catch { /* ignore */ }
    dashboardChart = null;
  }
}

export function renderDashboardView(container) {
  destroyDashboardChart();
  const todayKey = toLocalDateKey();
  const now = new Date();
  const name = appState.settings.profileName || 'Friend';

  // Compute real stats
  const completedTodayCount = appState.tasks.filter(t =>
    t.status === 'Completed' && t.completedAt && toLocalDateKey(new Date(t.completedAt)) === todayKey
  ).length;
  const pendingTasks = appState.tasks.filter(t => t.status !== 'Completed');
  const overdueTasks = pendingTasks.filter(t => isTaskOverdue(t, todayKey));

  const activeHabits = appState.habits.filter(h => !h.archived);
  const scheduledTodayHabits = activeHabits.filter(h => isHabitScheduledOn(h, todayKey));
  const completedHabitIds = new Set(appState.habitLogs.filter(l => l.date === todayKey).map(l => l.habitId));
  const completedHabitsToday = scheduledTodayHabits.filter(h => completedHabitIds.has(h.id)).length;
  const habitPct = scheduledTodayHabits.length > 0
    ? Math.round((completedHabitsToday / scheduledTodayHabits.length) * 100)
    : 0;

  const focusStats = getFocusStats(todayKey);
  const activeGoals = appState.goals.filter(g => !g.archived);
  const avgGoalPct = activeGoals.length > 0
    ? Math.round(activeGoals.reduce((s, g) => s + calculateGoalProgress(g, appState.milestones, appState.tasks).percent, 0) / activeGoals.length)
    : 0;

  const lifeScore = calculateDailyLifeScore(appState, todayKey);
  const overload = detectWorkloadOverload(appState.tasks, appState.settings.dailyAvailableMinutes || 360, todayKey);

  // Hero & Quick Actions
  container.appendChild(el('div', { className: 'dashboard-hero' }, [
    el('div', {}, [
      el('h2', { className: 'hero-greeting', text: `${getGreeting(now)}, ${name}` }),
      el('p', {
        className: 'hero-date',
        text: now.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
      })
    ]),
    el('div', { className: 'quick-actions' }, [
      el('button', { type: 'button', className: 'btn btn-primary btn-sm', onClick: () => openTaskModal() }, [icon('plus', 15), 'New Task']),
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => openSmartPlannerModal() }, [icon('sparkles', 15), 'Smart Day Planner']),
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => router.navigate('focus') }, [icon('timer', 15), 'Focus Studio']),
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => openJournalModal() }, [icon('book-open', 15), 'Journal'])
    ])
  ]));

  // Workload Overload Warning Banner
  if (overload.isOverloaded) {
    const firstSuggestion = overload.rescheduleSuggestions[0];
    container.appendChild(el('div', { className: 'alert alert-warning mb-6' }, [
      icon('alert-triangle', 20),
      el('div', { style: { flex: '1' } }, [
        el('strong', { text: `Workload Overload Detected: ${formatMinutes(overload.overloadMinutes)} over daily capacity` }),
        el('div', {
          className: 'toast-message',
          text: `You have ${formatMinutes(overload.plannedMinutes)} of planned tasks vs ${formatMinutes(overload.availableMinutes)} available.`
        })
      ]),
      firstSuggestion ? el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: `Move "${firstSuggestion.title.slice(0, 20)}" to Tomorrow`,
        onClick: () => rescheduleTaskToTomorrow(firstSuggestion)
      }) : null
    ]));
  }

  // KPI Cards
  container.appendChild(el('div', { className: 'kpi-grid' }, [
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [
        el('span', { text: 'Tasks Completed Today' }),
        el('div', { className: 'kpi-icon' }, [icon('check-circle-2', 18)])
      ]),
      el('div', { className: 'kpi-value', text: String(completedTodayCount) }),
      el('div', { className: 'kpi-meta', text: `${pendingTasks.length} pending · ${overdueTasks.length} overdue` })
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [
        el('span', { text: 'Habit Completion' }),
        el('div', { className: 'kpi-icon', style: { background: 'var(--color-warning-soft)', color: 'var(--color-warning)' } }, [icon('flame', 18)])
      ]),
      el('div', { className: 'kpi-value', text: `${habitPct}%` }),
      el('div', { className: 'kpi-meta', text: `${completedHabitsToday}/${scheduledTodayHabits.length} due today · ${activeHabits.length} active` })
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [
        el('span', { text: 'Focus Time Today' }),
        el('div', { className: 'kpi-icon', style: { background: 'var(--color-success-soft)', color: 'var(--color-success)' } }, [icon('timer', 18)])
      ]),
      el('div', { className: 'kpi-value', text: formatMinutes(focusStats.todayMinutes) }),
      el('div', { className: 'kpi-meta', text: `${focusStats.todayCount} session(s) today` })
    ]),
    el('div', { className: 'kpi-card' }, [
      el('div', { className: 'kpi-top' }, [
        el('span', { text: 'Active Goals' }),
        el('div', { className: 'kpi-icon', style: { background: 'var(--color-info-soft)', color: 'var(--color-info)' } }, [icon('target', 18)])
      ]),
      el('div', { className: 'kpi-value', text: String(activeGoals.length) }),
      el('div', { className: 'kpi-meta', text: activeGoals.length > 0 ? `${avgGoalPct}% average progress` : 'No active goals yet' })
    ])
  ]));

  // Left Column: Daily Life Score + Priority Tasks + Weekly Chart
  const leftCol = el('div', { className: 'dashboard-col' });

  // Daily Life Score Card
  const r = 52;
  const circ = 2 * Math.PI * r;
  const fgCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  fgCircle.setAttribute('cx', '62');
  fgCircle.setAttribute('cy', '62');
  fgCircle.setAttribute('r', String(r));
  fgCircle.setAttribute('class', 'score-ring-fg');
  fgCircle.setAttribute('stroke-dasharray', String(circ));
  fgCircle.setAttribute('stroke-dashoffset', String(circ * (1 - lifeScore.totalScore / 100)));

  const bgCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  bgCircle.setAttribute('cx', '62');
  bgCircle.setAttribute('cy', '62');
  bgCircle.setAttribute('r', String(r));
  bgCircle.setAttribute('class', 'score-ring-bg');

  const scoreSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  scoreSvg.setAttribute('viewBox', '0 0 124 124');
  scoreSvg.setAttribute('class', 'score-ring-svg');
  scoreSvg.append(bgCircle, fgCircle);

  const makeFactor = (label, weight, pct) => el('div', { className: 'score-factor' }, [
    el('div', { className: 'score-factor-head' }, [
      el('span', { text: `${label} (${weight})` }),
      el('span', { text: `${pct}%` })
    ]),
    el('div', { className: 'progress-track' }, [
      el('div', { className: 'progress-fill', style: { width: `${pct}%` } })
    ])
  ]);

  leftCol.appendChild(el('div', { className: 'card' }, [
    el('div', { className: 'card-header' }, [
      el('div', {}, [
        el('h3', { className: 'card-title', text: 'Daily Life Score' }),
        el('p', { className: 'card-subtitle', text: lifeScore.hasAnyData ? 'Calculated from your real tasks, habits, focus, and planning.' : 'Start completing tasks or habits to build your score.' })
      ])
    ]),
    el('div', { className: 'score-layout' }, [
      el('div', { className: 'score-ring-wrap' }, [
        scoreSvg,
        el('div', { className: 'score-ring-center' }, [
          el('span', { className: 'score-number', text: String(lifeScore.totalScore) }),
          el('span', { className: 'score-label', text: 'Score' })
        ])
      ]),
      el('div', { className: 'score-breakdown' }, [
        makeFactor('Task Completion', '40%', lifeScore.breakdown.taskCompletion),
        makeFactor('Habit Completion', '30%', lifeScore.breakdown.habitCompletion),
        makeFactor('Focus Progress', '20%', lifeScore.breakdown.focusProgress),
        makeFactor('Planning Completion', '10%', lifeScore.breakdown.planningCompletion)
      ])
    ])
  ]));

  // Today's Priority Tasks
  const priorityTasks = [...pendingTasks]
    .filter(t => !t.dueDate || t.dueDate <= todayKey || t.priority === 'Urgent' || t.priority === 'High')
    .slice(0, 5);

  leftCol.appendChild(el('div', { className: 'card' }, [
    el('div', { className: 'card-header' }, [
      el('h3', { className: 'card-title', text: 'Today’s Priority Tasks' }),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'View All', onClick: () => router.navigate('tasks') })
    ]),
    priorityTasks.length === 0
      ? el('div', { className: 'empty-state' }, [
          el('p', { className: 'empty-state-desc', text: 'No pending priority tasks. Enjoy the clarity or add a new task.' }),
          el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => openTaskModal() }, [icon('plus', 14), 'Add Task'])
        ])
      : el('div', { className: 'item-list' }, priorityTasks.map(renderTaskRow))
  ]));

  // Weekly Activity Chart
  const chartCanvas = el('canvas');
  leftCol.appendChild(el('div', { className: 'card' }, [
    el('div', { className: 'card-header' }, [
      el('h3', { className: 'card-title', text: 'Weekly Activity' }),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Full Insights', onClick: () => router.navigate('insights') })
    ]),
    el('div', { className: 'chart-box' }, [chartCanvas])
  ]));

  // Right Column: Today's Habits + Upcoming Events
  const rightCol = el('div', { className: 'dashboard-col' });

  rightCol.appendChild(el('div', { className: 'card' }, [
    el('div', { className: 'card-header' }, [
      el('h3', { className: 'card-title', text: 'Habits Due Today' }),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Manage', onClick: () => router.navigate('habits') })
    ]),
    scheduledTodayHabits.length === 0
      ? el('div', { className: 'empty-state' }, [
          el('p', { className: 'empty-state-desc', text: 'No habits scheduled for today.' }),
          el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => openHabitModal() }, [icon('plus', 14), 'Add Habit'])
        ])
      : el('div', { className: 'item-list' }, scheduledTodayHabits.map(h => {
          const done = completedHabitIds.has(h.id);
          return el('div', { className: `item-row ${done ? 'is-completed' : ''}` }, [
            el('div', { className: 'item-main' }, [
              el('button', {
                type: 'button',
                className: `task-check-btn ${done ? 'is-checked' : ''}`,
                'aria-label': `Toggle ${h.title}`,
                onClick: () => toggleHabitLog(h.id, todayKey)
              }, done ? [icon('check', 14)] : []),
              el('div', { className: 'item-body' }, [
                el('div', { className: 'item-title', text: h.title }),
                h.reminderTime ? el('div', { className: 'item-meta', text: `Reminder: ${formatTimeDisplay(h.reminderTime, appState.settings.timeFormat)}` }) : null
              ])
            ])
          ]);
        }))
  ]));

  const nextWeekKey = toLocalDateKey(addDaysLocal(todayKey, 7));
  const upcomingEvents = appState.events
    .filter(e => e.date >= todayKey && e.date <= nextWeekKey)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime || '').localeCompare(b.startTime || ''))
    .slice(0, 5);

  rightCol.appendChild(el('div', { className: 'card' }, [
    el('div', { className: 'card-header' }, [
      el('h3', { className: 'card-title', text: 'Upcoming Events' }),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm', text: 'Calendar', onClick: () => router.navigate('calendar') })
    ]),
    upcomingEvents.length === 0
      ? el('div', { className: 'empty-state' }, [
          el('p', { className: 'empty-state-desc', text: 'No upcoming events in the next 7 days.' }),
          el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => openEventModal() }, [icon('plus', 14), 'Add Event'])
        ])
      : el('div', { className: 'item-list' }, upcomingEvents.map(e =>
          el('div', { className: 'item-row' }, [
            el('div', { className: 'item-body' }, [
              el('div', { className: 'item-title', text: e.title }),
              el('div', { className: 'item-meta' }, [
                el('span', { text: formatDateDisplay(e.date, appState.settings.dateFormat) }),
                el('span', { text: e.allDay ? 'All day' : formatTimeDisplay(e.startTime, appState.settings.timeFormat) })
              ])
            ])
          ])
        ))
  ]));

  container.appendChild(el('div', { className: 'dashboard-grid' }, [leftCol, rightCol]));

  // Render weekly activity chart
  if (typeof globalThis.Chart !== 'undefined') {
    const labels = [];
    const tasksSeries = [];
    const focusSeries = [];
    for (let i = 6; i >= 0; i--) {
      const dk = toLocalDateKey(addDaysLocal(todayKey, -i));
      labels.push(formatDateDisplay(dk, 'EEE'));
      tasksSeries.push(appState.tasks.filter(t => t.status === 'Completed' && t.completedAt && toLocalDateKey(new Date(t.completedAt)) === dk).length);
      focusSeries.push(appState.focusSessions.filter(s => s.date === dk).length);
    }
    dashboardChart = new globalThis.Chart(chartCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          { label: 'Tasks Completed', data: tasksSeries, backgroundColor: '#4F46E5', borderRadius: 6 },
          { label: 'Focus Sessions', data: focusSeries, backgroundColor: '#16A34A', borderRadius: 6 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
      }
    });
  }

  refreshIcons(container);
}
