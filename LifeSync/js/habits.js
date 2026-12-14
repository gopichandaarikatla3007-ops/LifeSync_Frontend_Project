/**
 * LifeSync Habit Tracker Module
 * Scheduled-occurrence-aware streak engine + encrypted persistence + UI.
 */

import { appState, notifyStateChange } from './state.js';
import { saveEncryptedRecord, deleteEncryptedRecord } from './security.js';
import {
  generateId,
  el,
  icon,
  refreshIcons,
  clearChildren,
  toLocalDateKey,
  parseLocalDate,
  addDaysLocal,
  diffDaysLocal,
  formatDateDisplay,
  formatTimeDisplay,
  sanitizeString,
  isValidDateKey,
  openModal,
  closeModal,
  confirmDialog,
  showToast
} from './utils.js';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function createHabitRecord(input) {
  const title = sanitizeString(input.title, 140);
  if (!title) throw new Error('Habit title is required.');

  const frequency = input.frequency === 'weekdays' ? 'weekdays' : 'daily';
  const weekdays = frequency === 'daily'
    ? [0, 1, 2, 3, 4, 5, 6]
    : Array.isArray(input.weekdays) && input.weekdays.length > 0
      ? [...new Set(input.weekdays.map(Number).filter(n => n >= 0 && n <= 6))].sort((a, b) => a - b)
      : [1, 2, 3, 4, 5];

  if (frequency === 'weekdays' && weekdays.length === 0) {
    throw new Error('Select at least one weekday for this habit.');
  }

  const startDate = input.startDate && isValidDateKey(input.startDate)
    ? input.startDate
    : toLocalDateKey();

  const targetDate = input.targetDate && isValidDateKey(input.targetDate)
    ? input.targetDate
    : '';

  if (targetDate && targetDate < startDate) {
    throw new Error('Target date cannot be earlier than start date.');
  }

  const reminderTime = typeof input.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(input.reminderTime)
    ? input.reminderTime
    : '';

  const now = new Date().toISOString();
  return {
    id: input.id || generateId(),
    title,
    description: sanitizeString(input.description || '', 500),
    category: sanitizeString(input.category || 'Health', 40) || 'Health',
    frequency,
    weekdays,
    startDate,
    targetDate,
    reminderTime,
    archived: Boolean(input.archived),
    createdAt: input.createdAt || now,
    updatedAt: now
  };
}

export function isHabitScheduledOn(habit, dateKey) {
  if (!habit || habit.archived) return false;
  if (dateKey < habit.startDate) return false;
  if (habit.targetDate && dateKey > habit.targetDate) return false;
  if (habit.frequency === 'daily') return true;
  const day = parseLocalDate(dateKey).getDay();
  return Array.isArray(habit.weekdays) && habit.weekdays.includes(day);
}

/**
 * Calculates streaks strictly over scheduled occurrences.
 * Unscheduled days never break a streak; missed past scheduled occurrences do.
 */
export function calculateHabitStats(habit, habitLogs, todayKey = toLocalDateKey()) {
  const completedDates = new Set(
    habitLogs
      .filter(l => l.habitId === habit.id && l.completed !== false)
      .map(l => l.date)
  );

  const endKey = habit.targetDate && habit.targetDate < todayKey ? habit.targetDate : todayKey;
  if (endKey < habit.startDate) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      scheduledCount: 0,
      completedCount: 0,
      missedCount: 0,
      completionRate: 0,
      completedToday: false
    };
  }

  const totalDays = Math.min(3650, diffDaysLocal(endKey, habit.startDate) + 1);
  let runningStreak = 0;
  let longestStreak = 0;
  let scheduledCount = 0;
  let completedCount = 0;
  let missedCount = 0;

  for (let i = 0; i < totalDays; i++) {
    const key = toLocalDateKey(addDaysLocal(habit.startDate, i));
    const scheduled = habit.frequency === 'daily'
      ? true
      : Array.isArray(habit.weekdays) && habit.weekdays.includes(parseLocalDate(key).getDay());

    if (!scheduled) continue;

    scheduledCount++;
    if (completedDates.has(key)) {
      completedCount++;
      runningStreak++;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
    } else if (key < todayKey) {
      missedCount++;
      runningStreak = 0;
    }
  }

  const completionRate = scheduledCount > 0 ? Math.round((completedCount / scheduledCount) * 100) : 0;

  return {
    currentStreak: runningStreak,
    longestStreak,
    scheduledCount,
    completedCount,
    missedCount,
    completionRate,
    completedToday: completedDates.has(todayKey)
  };
}

export function getPeriodHabitStats(habit, habitLogs, days = 7, todayKey = toLocalDateKey()) {
  const completedDates = new Set(
    habitLogs.filter(l => l.habitId === habit.id).map(l => l.date)
  );
  let scheduled = 0;
  let completed = 0;
  for (let i = days - 1; i >= 0; i--) {
    const key = toLocalDateKey(addDaysLocal(todayKey, -i));
    if (isHabitScheduledOn(habit, key)) {
      scheduled++;
      if (completedDates.has(key)) completed++;
    }
  }
  return {
    scheduled,
    completed,
    rate: scheduled > 0 ? Math.round((completed / scheduled) * 100) : 0
  };
}

/* ---------------- Persistence Actions ---------------- */

export async function upsertHabit(input, existing = null) {
  const record = createHabitRecord(existing ? { ...existing, ...input, id: existing.id, createdAt: existing.createdAt } : input);
  await saveEncryptedRecord('habits', record);
  const idx = appState.habits.findIndex(h => h.id === record.id);
  if (idx >= 0) appState.habits[idx] = record;
  else appState.habits.push(record);
  notifyStateChange();
  return record;
}

export async function toggleHabitLog(habitId, dateKey = toLocalDateKey()) {
  const existingLog = appState.habitLogs.find(l => l.habitId === habitId && l.date === dateKey);
  if (existingLog) {
    await deleteEncryptedRecord('habitLogs', existingLog.id);
    appState.habitLogs = appState.habitLogs.filter(l => l.id !== existingLog.id);
    showToast('Habit unmarked', `Removed completion for ${formatDateDisplay(dateKey, appState.settings.dateFormat)}`, 'info');
  } else {
    // Duplicate prevention: guaranteed only one log per (habitId, dateKey)
    const logRecord = {
      id: generateId(),
      habitId,
      date: dateKey,
      completed: true,
      completedAt: new Date().toISOString()
    };
    await saveEncryptedRecord('habitLogs', logRecord);
    appState.habitLogs.push(logRecord);
    showToast('Habit completed!', 'Keep up the streak.', 'success');
  }
  notifyStateChange();
}

export async function archiveHabit(habitId) {
  const habit = appState.habits.find(h => h.id === habitId);
  if (!habit) return;
  const updated = { ...habit, archived: !habit.archived, updatedAt: new Date().toISOString() };
  await saveEncryptedRecord('habits', updated);
  const idx = appState.habits.findIndex(h => h.id === habitId);
  appState.habits[idx] = updated;
  showToast(updated.archived ? 'Habit archived' : 'Habit restored', updated.title, 'info');
  notifyStateChange();
}

export async function removeHabit(habitId) {
  const habit = appState.habits.find(h => h.id === habitId);
  if (!habit) return;
  const ok = await confirmDialog({
    title: 'Delete Habit',
    message: `Delete "${habit.title}" and all of its completion history?`,
    confirmText: 'Delete',
    danger: true
  });
  if (!ok) return;
  await deleteEncryptedRecord('habits', habitId);
  const logsToRemove = appState.habitLogs.filter(l => l.habitId === habitId);
  for (const log of logsToRemove) {
    await deleteEncryptedRecord('habitLogs', log.id);
  }
  appState.habits = appState.habits.filter(h => h.id !== habitId);
  appState.habitLogs = appState.habitLogs.filter(l => l.habitId !== habitId);
  showToast('Habit deleted', habit.title, 'info');
  notifyStateChange();
}

/* ---------------- Habit Modal ---------------- */

export function openHabitModal(existing = null) {
  const isEdit = Boolean(existing);
  const form = el('form');
  const errorBox = el('div', { className: 'form-error mb-2', hidden: true });

  const titleInput = el('input', {
    type: 'text',
    className: 'form-control',
    required: true,
    placeholder: 'e.g., Morning 20-minute walk',
    value: existing?.title || ''
  });

  const descInput = el('input', {
    type: 'text',
    className: 'form-control',
    placeholder: 'Why this habit matters...',
    value: existing?.description || ''
  });

  const freqSelect = el('select', { className: 'form-control' }, [
    el('option', { value: 'daily', text: 'Every day', selected: (existing?.frequency || 'daily') === 'daily' }),
    el('option', { value: 'weekdays', text: 'Specific weekdays', selected: existing?.frequency === 'weekdays' })
  ]);

  const selectedWeekdays = new Set(existing?.weekdays || [1, 2, 3, 4, 5]);
  const weekdayWrap = el('div', { className: 'form-group', hidden: freqSelect.value === 'daily' });
  const pillsWrap = el('div', { className: 'weekday-pills' });

  WEEKDAY_LABELS.forEach((lbl, idx) => {
    const btn = el('button', {
      type: 'button',
      className: `weekday-pill ${selectedWeekdays.has(idx) ? 'is-selected' : ''}`,
      text: lbl,
      onClick: () => {
        if (selectedWeekdays.has(idx)) {
          selectedWeekdays.delete(idx);
          btn.classList.remove('is-selected');
        } else {
          selectedWeekdays.add(idx);
          btn.classList.add('is-selected');
        }
      }
    });
    pillsWrap.appendChild(btn);
  });
  weekdayWrap.append(el('label', { className: 'form-label', text: 'Scheduled Weekdays' }), pillsWrap);

  freqSelect.addEventListener('change', () => {
    weekdayWrap.hidden = freqSelect.value === 'daily';
  });

  const startDateInput = el('input', {
    type: 'date',
    className: 'form-control',
    value: existing?.startDate || toLocalDateKey()
  });

  const targetDateInput = el('input', {
    type: 'date',
    className: 'form-control',
    value: existing?.targetDate || ''
  });

  const reminderInput = el('input', {
    type: 'time',
    className: 'form-control',
    value: existing?.reminderTime || ''
  });

  form.append(
    errorBox,
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Habit Name *' }), titleInput]),
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Description' }), descInput]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Frequency' }), freqSelect]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Reminder Time' }), reminderInput])
    ]),
    weekdayWrap,
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Start Date' }), startDateInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Target Date (Optional)' }), targetDateInput])
    ])
  );

  openModal({
    title: isEdit ? 'Edit Habit' : 'New Habit',
    body: form,
    footer: [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: closeModal }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: isEdit ? 'Save Habit' : 'Create Habit',
        onClick: async () => {
          try {
            errorBox.hidden = true;
            await upsertHabit({
              title: titleInput.value,
              description: descInput.value,
              frequency: freqSelect.value,
              weekdays: Array.from(selectedWeekdays),
              startDate: startDateInput.value,
              targetDate: targetDateInput.value,
              reminderTime: reminderInput.value
            }, existing);
            closeModal();
            showToast(isEdit ? 'Habit updated' : 'Habit created', titleInput.value.trim(), 'success');
          } catch (err) {
            errorBox.textContent = err.message;
            errorBox.hidden = false;
          }
        }
      })
    ]
  });
}

/* ---------------- Habits View ---------------- */

let showArchivedHabits = false;

export function renderHabitsView(container) {
  const todayKey = toLocalDateKey();
  const visibleHabits = appState.habits.filter(h => showArchivedHabits ? h.archived : !h.archived);

  const toolbar = el('div', { className: 'toolbar' }, [
    el('div', { className: 'tabs' }, [
      el('button', {
        type: 'button',
        className: `tab-btn ${!showArchivedHabits ? 'is-active' : ''}`,
        text: `Active (${appState.habits.filter(h => !h.archived).length})`,
        onClick: () => { showArchivedHabits = false; clearChildren(container); renderHabitsView(container); }
      }),
      el('button', {
        type: 'button',
        className: `tab-btn ${showArchivedHabits ? 'is-active' : ''}`,
        text: `Archived (${appState.habits.filter(h => h.archived).length})`,
        onClick: () => { showArchivedHabits = true; clearChildren(container); renderHabitsView(container); }
      })
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: () => openHabitModal()
    }, [icon('plus', 16), 'Add Habit'])
  ]);

  container.appendChild(toolbar);

  if (visibleHabits.length === 0) {
    container.appendChild(el('div', { className: 'card empty-state' }, [
      el('div', { className: 'empty-state-icon' }, [icon('flame', 22)]),
      el('h3', { className: 'empty-state-title', text: showArchivedHabits ? 'No archived habits' : 'No habits tracked yet' }),
      el('p', {
        className: 'empty-state-desc',
        text: 'Build lasting routines with scheduled-day streaks that never punish you for rest days.'
      }),
      !showArchivedHabits ? el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: () => openHabitModal()
      }, [icon('plus', 16), 'Create First Habit']) : null
    ]));
    refreshIcons(container);
    return;
  }

  const list = el('div', { className: 'item-list' });
  for (const habit of visibleHabits) {
    const stats = calculateHabitStats(habit, appState.habitLogs, todayKey);
    const weekly = getPeriodHabitStats(habit, appState.habitLogs, 7, todayKey);
    const monthly = getPeriodHabitStats(habit, appState.habitLogs, 30, todayKey);
    const scheduledToday = isHabitScheduledOn(habit, todayKey);

    const scheduleLabel = habit.frequency === 'daily'
      ? 'Daily'
      : habit.weekdays.map(d => WEEKDAY_LABELS[d]).join(', ');

    // Last 7 days mini-history
    const historyDots = el('div', { className: 'flex items-center gap-2 mt-2 flex-wrap' });
    for (let i = 6; i >= 0; i--) {
      const dk = toLocalDateKey(addDaysLocal(todayKey, -i));
      const sched = isHabitScheduledOn(habit, dk);
      const done = appState.habitLogs.some(l => l.habitId === habit.id && l.date === dk);
      const dayLbl = WEEKDAY_LABELS[parseLocalDate(dk).getDay()].slice(0, 2);

      const dotBtn = el('button', {
        type: 'button',
        className: `weekday-pill ${done ? 'is-selected' : ''}`,
        style: {
          width: '32px',
          height: '30px',
          opacity: sched ? '1' : '0.45',
          borderStyle: sched ? 'solid' : 'dashed'
        },
        title: `${formatDateDisplay(dk, appState.settings.dateFormat)}${sched ? '' : ' (Rest day)'}`,
        text: dayLbl,
        onClick: () => toggleHabitLog(habit.id, dk)
      });
      historyDots.appendChild(dotBtn);
    }

    const row = el('div', { className: 'item-row' }, [
      el('div', { className: 'item-main' }, [
        el('button', {
          type: 'button',
          className: `task-check-btn ${stats.completedToday ? 'is-checked' : ''}`,
          disabled: habit.archived,
          'aria-label': `Mark ${habit.title} complete for today`,
          onClick: () => toggleHabitLog(habit.id, todayKey)
        }, stats.completedToday ? [icon('check', 14)] : []),
        el('div', { className: 'item-body' }, [
          el('div', { className: 'flex items-center gap-2 flex-wrap' }, [
            el('h3', { className: 'item-title', text: habit.title }),
            scheduledToday ? el('span', { className: 'badge badge-primary', text: 'Due Today' }) : el('span', { className: 'badge badge-neutral', text: 'Rest Day' })
          ]),
          habit.description ? el('p', { className: 'item-desc', text: habit.description }) : null,
          el('div', { className: 'item-meta' }, [
            el('span', { className: 'badge badge-warning', text: `Streak: ${stats.currentStreak}` }),
            el('span', { className: 'badge badge-success', text: `Best: ${stats.longestStreak}` }),
            el('span', { text: `Schedule: ${scheduleLabel}` }),
            habit.reminderTime ? el('span', { text: `Reminder: ${formatTimeDisplay(habit.reminderTime, appState.settings.timeFormat)}` }) : null,
            el('span', { text: `7d: ${weekly.rate}% · 30d: ${monthly.rate}% · Missed: ${stats.missedCount}` })
          ]),
          historyDots
        ])
      ]),
      el('div', { className: 'item-actions' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-icon btn-sm',
          'aria-label': `Edit ${habit.title}`,
          onClick: () => openHabitModal(habit)
        }, [icon('pencil', 15)]),
        el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-icon btn-sm',
          'aria-label': habit.archived ? `Restore ${habit.title}` : `Archive ${habit.title}`,
          onClick: () => archiveHabit(habit.id)
        }, [icon(habit.archived ? 'archive-restore' : 'archive', 15)]),
        el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-icon btn-sm',
          'aria-label': `Delete ${habit.title}`,
          onClick: () => removeHabit(habit.id)
        }, [icon('trash-2', 15)])
      ])
    ]);
    list.appendChild(row);
  }

  container.appendChild(list);
  refreshIcons(container);
}
