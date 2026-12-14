/**
 * LifeSync Deterministic Smart Day Planner & Workload Overload Detection
 * Rule-based scheduling engine in pure JavaScript (no external AI).
 */

import { appState } from './state.js';
import { upsertTask } from './tasks.js';
import {
  el,
  icon,
  refreshIcons,
  clearChildren,
  toLocalDateKey,
  addDaysLocal,
  formatMinutes,
  formatTimeDisplay,
  openModal,
  closeModal,
  showToast
} from './utils.js';

const PRIORITY_RANK = { Urgent: 4, High: 3, Medium: 2, Low: 1 };

export function parseTimeToMinutes(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return 9 * 60;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToHHMM(totalMinutes) {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function detectWorkloadOverload(tasks, availableMinutes, todayKey = toLocalDateKey()) {
  const relevant = tasks.filter(t =>
    t.status !== 'Completed' && (!t.dueDate || t.dueDate <= todayKey)
  );
  const plannedMinutes = relevant.reduce((sum, t) => sum + (Number(t.estimatedDuration) || 30), 0);
  const availableCapacity = availableMinutes - plannedMinutes;
  const overloadMinutes = availableCapacity < 0 ? Math.abs(availableCapacity) : 0;

  // Suggest lowest priority tasks first to reschedule
  const rescheduleSuggestions = [];
  if (overloadMinutes > 0) {
    const candidates = [...relevant].sort((a, b) => {
      const pDiff = (PRIORITY_RANK[a.priority] || 2) - (PRIORITY_RANK[b.priority] || 2);
      if (pDiff !== 0) return pDiff;
      return (b.estimatedDuration || 30) - (a.estimatedDuration || 30);
    });
    let recovered = 0;
    for (const task of candidates) {
      if (recovered >= overloadMinutes) break;
      rescheduleSuggestions.push(task);
      recovered += Number(task.estimatedDuration) || 30;
    }
  }

  return {
    availableMinutes,
    plannedMinutes,
    availableCapacity,
    overloadMinutes,
    isOverloaded: overloadMinutes > 0,
    rescheduleSuggestions
  };
}

export function generateSmartDayPlan({
  tasks,
  events = [],
  dateKey = toLocalDateKey(),
  startTime = '09:00',
  availableMinutes = 360,
  breakMinutes = 10
}) {
  const incomplete = tasks.filter(t =>
    t.status !== 'Completed' && (!t.dueDate || t.dueDate <= dateKey)
  );

  // Deterministic ranking: overdue -> due today -> priority -> duration
  const ranked = [...incomplete].sort((a, b) => {
    const aOver = a.dueDate && a.dueDate < dateKey ? 2 : a.dueDate === dateKey ? 1 : 0;
    const bOver = b.dueDate && b.dueDate < dateKey ? 2 : b.dueDate === dateKey ? 1 : 0;
    if (aOver !== bOver) return bOver - aOver;

    const pDiff = (PRIORITY_RANK[b.priority] || 2) - (PRIORITY_RANK[a.priority] || 2);
    if (pDiff !== 0) return pDiff;

    return (a.estimatedDuration || 30) - (b.estimatedDuration || 30);
  });

  // Busy intervals from timed calendar events on dateKey
  const busyIntervals = events
    .filter(e => e.date === dateKey && !e.allDay && e.startTime)
    .map(e => ({
      title: e.title,
      start: parseTimeToMinutes(e.startTime),
      end: e.endTime ? parseTimeToMinutes(e.endTime) : parseTimeToMinutes(e.startTime) + 60
    }))
    .sort((a, b) => a.start - b.start);

  const dayStartMin = parseTimeToMinutes(startTime);
  const dayEndMin = dayStartMin + Math.max(30, Number(availableMinutes) || 360);
  let cursor = dayStartMin;

  const schedule = [];
  const conflicts = [];
  const unscheduled = [];

  for (const task of ranked) {
    const duration = Math.max(5, Number(task.estimatedDuration) || 30);

    // Advance cursor past any overlapping calendar event
    let conflictNote = null;
    for (const busy of busyIntervals) {
      if (cursor < busy.end && (cursor + duration) > busy.start) {
        conflictNote = `Adjusted around event "${busy.title}"`;
        cursor = Math.max(cursor, busy.end);
      }
    }

    if (cursor + duration > dayEndMin) {
      unscheduled.push(task);
      continue;
    }

    if (conflictNote) {
      conflicts.push({ taskId: task.id, taskTitle: task.title, note: conflictNote });
    }

    const blockStart = minutesToHHMM(cursor);
    const blockEnd = minutesToHHMM(cursor + duration);

    schedule.push({
      type: 'task',
      task,
      duration,
      startTime: blockStart,
      endTime: blockEnd
    });

    cursor += duration;

    if (breakMinutes > 0 && cursor + breakMinutes <= dayEndMin) {
      schedule.push({
        type: 'break',
        duration: breakMinutes,
        startTime: minutesToHHMM(cursor),
        endTime: minutesToHHMM(cursor + breakMinutes)
      });
      cursor += breakMinutes;
    }
  }

  // Remove trailing break if it's the last item
  if (schedule.length > 0 && schedule[schedule.length - 1].type === 'break') {
    schedule.pop();
  }

  const overload = detectWorkloadOverload(tasks, availableMinutes, dateKey);

  return {
    dateKey,
    schedule,
    conflicts,
    unscheduled,
    overload
  };
}

export function openSmartPlannerModal() {
  const dateKey = toLocalDateKey();
  const startInput = el('input', { type: 'time', className: 'form-control', value: '09:00' });
  const availInput = el('input', { type: 'number', className: 'form-control', min: 30, max: 960, value: appState.settings.dailyAvailableMinutes || 360 });
  const breakInput = el('input', { type: 'number', className: 'form-control', min: 0, max: 60, value: 10 });
  const previewHost = el('div', { className: 'mt-4' });

  let latestPlan = null;

  function computeAndRenderPlan() {
    clearChildren(previewHost);
    latestPlan = generateSmartDayPlan({
      tasks: appState.tasks,
      events: appState.events,
      dateKey,
      startTime: startInput.value || '09:00',
      availableMinutes: Number(availInput.value) || 360,
      breakMinutes: Number(breakInput.value) || 0
    });

    if (latestPlan.overload.isOverloaded) {
      previewHost.appendChild(el('div', { className: 'alert alert-warning mb-4' }, [
        icon('alert-triangle', 18),
        el('div', {}, [
          el('strong', { text: `Workload Overload: ${formatMinutes(latestPlan.overload.overloadMinutes)} over capacity` }),
          el('div', {
            className: 'toast-message',
            text: `Available: ${formatMinutes(latestPlan.overload.availableMinutes)} · Planned: ${formatMinutes(latestPlan.overload.plannedMinutes)}. Consider rescheduling lower-priority tasks.`
          })
        ])
      ]));
    }

    if (latestPlan.conflicts.length > 0) {
      previewHost.appendChild(el('div', { className: 'alert alert-info mb-4' }, [
        icon('calendar', 18),
        el('div', {}, [
          el('strong', { text: `${latestPlan.conflicts.length} calendar conflict(s) avoided` }),
          el('div', { className: 'toast-message', text: latestPlan.conflicts.map(c => `${c.taskTitle}: ${c.note}`).join(' · ') })
        ])
      ]));
    }

    if (latestPlan.schedule.length === 0) {
      previewHost.appendChild(el('p', { className: 'text-muted', text: 'No incomplete tasks due today or earlier to schedule.' }));
    } else {
      const list = el('div', { className: 'item-list' });
      for (const block of latestPlan.schedule) {
        if (block.type === 'break') {
          list.appendChild(el('div', { className: 'item-row', style: { background: 'var(--color-surface-subtle)' } }, [
            el('span', { className: 'text-muted', text: `${formatTimeDisplay(block.startTime, appState.settings.timeFormat)} – ${formatTimeDisplay(block.endTime, appState.settings.timeFormat)} · Break (${block.duration}m)` })
          ]));
        } else {
          list.appendChild(el('div', { className: 'item-row' }, [
            el('div', { className: 'item-body' }, [
              el('div', { className: 'item-title', text: block.task.title }),
              el('div', { className: 'item-meta' }, [
                el('span', { className: 'badge badge-primary', text: `${formatTimeDisplay(block.startTime, appState.settings.timeFormat)} – ${formatTimeDisplay(block.endTime, appState.settings.timeFormat)}` }),
                el('span', { text: `${block.duration} min · ${block.task.priority}` })
              ])
            ])
          ]));
        }
      }
      previewHost.appendChild(list);
    }

    if (latestPlan.unscheduled.length > 0) {
      previewHost.appendChild(el('div', { className: 'mt-4' }, [
        el('strong', { className: 'text-danger', text: `Could not fit today (${latestPlan.unscheduled.length} task(s)):` }),
        el('ul', { style: { margin: '6px 0 0', paddingLeft: '18px' } },
          latestPlan.unscheduled.map(t => el('li', { text: `${t.title} (${t.priority}, ~${t.estimatedDuration || 30}m)` }))
        )
      ]));
    }

    refreshIcons(previewHost);
  }

  const body = el('div', {}, [
    el('p', { className: 'card-subtitle mb-4', text: 'Deterministic rule-based schedule ranked by deadline, priority, and duration. Review before approving.' }),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Start Time' }), startInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Available Minutes' }), availInput])
    ]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Break Between Tasks (min)' }), breakInput]),
      el('div', { className: 'form-group', style: { justifyContent: 'flex-end' } }, [
        el('button', { type: 'button', className: 'btn btn-secondary', text: 'Recalculate Plan', onClick: computeAndRenderPlan })
      ])
    ]),
    previewHost
  ]);

  computeAndRenderPlan();

  openModal({
    title: 'Smart Day Planner',
    body,
    size: 'lg',
    footer: [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Reject / Close', onClick: closeModal }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: 'Approve & Apply Schedule',
        onClick: async () => {
          if (!latestPlan) return;
          const taskBlocks = latestPlan.schedule.filter(b => b.type === 'task');
          for (const block of taskBlocks) {
            await upsertTask({ dueDate: latestPlan.dateKey, dueTime: block.startTime }, block.task);
          }
          closeModal();
          showToast('Schedule approved', `${taskBlocks.length} task(s) scheduled for today.`, 'success');
        }
      })
    ]
  });
}

export async function rescheduleTaskToTomorrow(task) {
  const tomorrowKey = toLocalDateKey(addDaysLocal(toLocalDateKey(), 1));
  await upsertTask({ dueDate: tomorrowKey }, task);
  showToast('Task rescheduled', `"${task.title}" moved to tomorrow.`, 'info');
}
