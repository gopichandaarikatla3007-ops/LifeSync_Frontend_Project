/**
 * LifeSync Smart Calendar Module
 * Month, Week, Day, and Agenda views with UTC-safe local date handling.
 */

import { appState, notifyStateChange } from './state.js';
import { saveEncryptedRecord, deleteEncryptedRecord } from './security.js';
import { CATEGORIES, openTaskModal, upsertTask } from './tasks.js';
import {
  generateId,
  el,
  icon,
  refreshIcons,
  clearChildren,
  toLocalDateKey,
  parseLocalDate,
  addDaysLocal,
  startOfWeekLocal,
  formatDateDisplay,
  formatTimeDisplay,
  sanitizeString,
  isValidDateKey,
  openModal,
  closeModal,
  confirmDialog,
  showToast
} from './utils.js';

export function createEventRecord(input) {
  const title = sanitizeString(input.title, 160);
  if (!title) throw new Error('Event title is required.');

  const date = input.date && isValidDateKey(input.date) ? input.date : '';
  if (!date) throw new Error('Valid event date is required.');

  const allDay = Boolean(input.allDay);
  const startTime = !allDay && /^\d{2}:\d{2}$/.test(input.startTime || '') ? input.startTime : '';
  const endTime = !allDay && /^\d{2}:\d{2}$/.test(input.endTime || '') ? input.endTime : '';

  if (!allDay && startTime && endTime && endTime < startTime) {
    throw new Error('End time cannot be earlier than start time.');
  }

  const now = new Date().toISOString();
  return {
    id: input.id || generateId(),
    title,
    description: sanitizeString(input.description || '', 1000),
    category: sanitizeString(input.category || 'Personal', 40) || 'Personal',
    date,
    allDay,
    startTime,
    endTime,
    createdAt: input.createdAt || now,
    updatedAt: now
  };
}

export async function upsertEvent(input, existing = null) {
  const record = createEventRecord(existing ? { ...existing, ...input, id: existing.id, createdAt: existing.createdAt } : input);
  await saveEncryptedRecord('events', record);
  const idx = appState.events.findIndex(e => e.id === record.id);
  if (idx >= 0) appState.events[idx] = record;
  else appState.events.push(record);
  notifyStateChange();
  return record;
}

export async function removeEvent(eventId) {
  const evt = appState.events.find(e => e.id === eventId);
  if (!evt) return;
  const ok = await confirmDialog({
    title: 'Delete Event',
    message: `Delete "${evt.title}" on ${formatDateDisplay(evt.date, appState.settings.dateFormat)}?`,
    confirmText: 'Delete',
    danger: true
  });
  if (!ok) return;
  await deleteEncryptedRecord('events', eventId);
  appState.events = appState.events.filter(e => e.id !== eventId);
  showToast('Event deleted', evt.title, 'info');
  notifyStateChange();
}

export function openEventModal(existing = null, defaultDate = '') {
  const isEdit = Boolean(existing);
  const form = el('form');
  const errorBox = el('div', { className: 'form-error mb-2', hidden: true });

  const titleInput = el('input', {
    type: 'text',
    className: 'form-control',
    required: true,
    placeholder: 'e.g., Team Sync or Dentist Appointment',
    value: existing?.title || ''
  });

  const dateInput = el('input', {
    type: 'date',
    className: 'form-control',
    value: existing?.date || defaultDate || toLocalDateKey()
  });

  const categorySelect = el('select', { className: 'form-control' },
    CATEGORIES.map(c => el('option', { value: c, text: c, selected: (existing?.category || 'Personal') === c }))
  );

  const allDayCheck = el('input', {
    type: 'checkbox',
    checked: existing ? Boolean(existing.allDay) : true
  });

  const startTimeInput = el('input', {
    type: 'time',
    className: 'form-control',
    value: existing?.startTime || '09:00'
  });

  const endTimeInput = el('input', {
    type: 'time',
    className: 'form-control',
    value: existing?.endTime || '10:00'
  });

  const timeRow = el('div', { className: 'form-row', hidden: allDayCheck.checked }, [
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Start Time' }), startTimeInput]),
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'End Time' }), endTimeInput])
  ]);

  allDayCheck.addEventListener('change', () => {
    timeRow.hidden = allDayCheck.checked;
  });

  const descInput = el('textarea', {
    className: 'form-control',
    placeholder: 'Notes or location...'
  });
  descInput.value = existing?.description || '';

  form.append(
    errorBox,
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Event Title *' }), titleInput]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Date *' }), dateInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Category' }), categorySelect])
    ]),
    el('div', { className: 'form-group' }, [
      el('label', { className: 'checkbox-row' }, [allDayCheck, el('span', { text: 'All-day event' })])
    ]),
    timeRow,
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Notes' }), descInput])
  );

  const footer = [];
  if (isEdit) {
    footer.push(el('button', {
      type: 'button',
      className: 'btn btn-danger',
      text: 'Delete',
      onClick: async () => {
        closeModal();
        await removeEvent(existing.id);
      }
    }));
  }
  footer.push(
    el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: closeModal }),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: isEdit ? 'Save Event' : 'Create Event',
      onClick: async () => {
        try {
          errorBox.hidden = true;
          await upsertEvent({
            title: titleInput.value,
            date: dateInput.value,
            category: categorySelect.value,
            allDay: allDayCheck.checked,
            startTime: startTimeInput.value,
            endTime: endTimeInput.value,
            description: descInput.value
          }, existing);
          closeModal();
          showToast(isEdit ? 'Event updated' : 'Event created', titleInput.value.trim(), 'success');
        } catch (err) {
          errorBox.textContent = err.message;
          errorBox.hidden = false;
        }
      }
    })
  );

  openModal({
    title: isEdit ? 'Edit Event' : 'New Event',
    body: form,
    footer
  });
}

function openRescheduleTaskModal(task) {
  const dateInput = el('input', { type: 'date', className: 'form-control', value: task.dueDate || toLocalDateKey() });
  const timeInput = el('input', { type: 'time', className: 'form-control', value: task.dueTime || '' });

  openModal({
    title: `Reschedule: ${task.title}`,
    body: el('div', {}, [
      el('div', { className: 'form-row' }, [
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'New Due Date' }), dateInput]),
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'New Due Time' }), timeInput])
      ])
    ]),
    footer: [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Edit Full Task', onClick: () => { closeModal(); openTaskModal(task); } }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: 'Save Schedule',
        onClick: async () => {
          await upsertTask({ dueDate: dateInput.value, dueTime: timeInput.value }, task);
          closeModal();
          showToast('Task rescheduled', formatDateDisplay(dateInput.value, appState.settings.dateFormat), 'success');
        }
      })
    ]
  });
}

/* ---------------- Calendar View ---------------- */

let calendarViewMode = 'month';
let calendarCursorDate = toLocalDateKey();
let calendarCategoryFilter = 'all';

function getItemsForDate(dateKey) {
  const events = appState.events
    .filter(e => e.date === dateKey && (calendarCategoryFilter === 'all' || e.category === calendarCategoryFilter))
    .map(e => ({ kind: 'event', time: e.allDay ? '00:00' : (e.startTime || '00:00'), data: e }));

  const tasks = appState.tasks
    .filter(t => t.dueDate === dateKey && (calendarCategoryFilter === 'all' || t.category === calendarCategoryFilter))
    .map(t => ({ kind: 'task', time: t.dueTime || '23:59', data: t }));

  return [...events, ...tasks].sort((a, b) => a.time.localeCompare(b.time));
}

export function renderCalendarView(container) {
  const todayKey = toLocalDateKey();
  const cursorDate = parseLocalDate(calendarCursorDate);
  const weekStartsOn = Number(appState.settings.weekStartsOn) === 0 ? 0 : 1;

  function navigate(delta) {
    if (calendarViewMode === 'month') {
      const next = new Date(cursorDate.getFullYear(), cursorDate.getMonth() + delta, 1);
      calendarCursorDate = toLocalDateKey(next);
    } else if (calendarViewMode === 'week') {
      calendarCursorDate = toLocalDateKey(addDaysLocal(cursorDate, delta * 7));
    } else {
      calendarCursorDate = toLocalDateKey(addDaysLocal(cursorDate, delta));
    }
    clearChildren(container);
    renderCalendarView(container);
  }

  const periodLabel = calendarViewMode === 'month'
    ? cursorDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : formatDateDisplay(calendarCursorDate, appState.settings.dateFormat);

  const toolbar = el('div', { className: 'toolbar' }, [
    el('div', { className: 'toolbar-group' }, [
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => navigate(-1), 'aria-label': 'Previous' }, [icon('chevron-left', 16)]),
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', text: 'Today', onClick: () => { calendarCursorDate = todayKey; clearChildren(container); renderCalendarView(container); } }),
      el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => navigate(1), 'aria-label': 'Next' }, [icon('chevron-right', 16)]),
      el('strong', { style: { marginLeft: '8px', fontSize: '1rem' }, text: periodLabel })
    ]),
    el('div', { className: 'toolbar-group' }, [
      el('select', {
        className: 'form-control',
        style: { width: 'auto' },
        onChange: (e) => {
          calendarCategoryFilter = e.target.value;
          clearChildren(container);
          renderCalendarView(container);
        }
      }, [
        el('option', { value: 'all', text: 'All Categories', selected: calendarCategoryFilter === 'all' }),
        ...CATEGORIES.map(c => el('option', { value: c, text: c, selected: calendarCategoryFilter === c }))
      ]),
      el('div', { className: 'tabs' },
        ['month', 'week', 'day', 'agenda'].map(mode =>
          el('button', {
            type: 'button',
            className: `tab-btn ${calendarViewMode === mode ? 'is-active' : ''}`,
            text: mode.charAt(0).toUpperCase() + mode.slice(1),
            onClick: () => {
              calendarViewMode = mode;
              clearChildren(container);
              renderCalendarView(container);
            }
          })
        )
      ),
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        onClick: () => openEventModal(null, calendarCursorDate)
      }, [icon('plus', 16), 'Add Event'])
    ])
  ]);

  container.appendChild(toolbar);

  if (calendarViewMode === 'month') {
    const firstOfMonth = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
    const gridStart = startOfWeekLocal(firstOfMonth, weekStartsOn);
    const weekdayNames = weekStartsOn === 0
      ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    const grid = el('div', { className: 'calendar-grid' });
    for (const w of weekdayNames) {
      grid.appendChild(el('div', { className: 'calendar-weekday', text: w }));
    }

    for (let i = 0; i < 42; i++) {
      const cellDate = addDaysLocal(gridStart, i);
      const cellKey = toLocalDateKey(cellDate);
      const isOutside = cellDate.getMonth() !== cursorDate.getMonth();
      const isToday = cellKey === todayKey;
      const items = getItemsForDate(cellKey);

      const cell = el('div', {
        className: `calendar-cell ${isOutside ? 'is-outside' : ''} ${isToday ? 'is-today' : ''}`
      }, [
        el('div', { className: 'flex items-center justify-between' }, [
          el('span', { className: 'calendar-day-num', text: String(cellDate.getDate()) }),
          el('button', {
            type: 'button',
            className: 'btn btn-ghost btn-icon btn-sm',
            style: { width: '22px', height: '22px', minHeight: '22px' },
            'aria-label': `Add event on ${cellKey}`,
            onClick: () => openEventModal(null, cellKey)
          }, [icon('plus', 12)])
        ])
      ]);

      for (const item of items.slice(0, 3)) {
        const label = item.kind === 'event'
          ? (item.data.allDay ? item.data.title : `${formatTimeDisplay(item.data.startTime, appState.settings.timeFormat)} ${item.data.title}`)
          : item.data.title;
        const cls = item.kind === 'event'
          ? 'is-event'
          : item.data.status === 'Completed' ? 'is-done' : 'is-task';

        cell.appendChild(el('button', {
          type: 'button',
          className: `calendar-chip ${cls}`,
          text: label,
          title: label,
          onClick: () => item.kind === 'event' ? openEventModal(item.data) : openRescheduleTaskModal(item.data)
        }));
      }
      if (items.length > 3) {
        cell.appendChild(el('span', { className: 'text-muted', style: { fontSize: '0.7rem' }, text: `+${items.length - 3} more` }));
      }
      grid.appendChild(cell);
    }

    container.appendChild(el('div', { className: 'card', style: { padding: '0', overflow: 'hidden' } }, [grid]));
  } else if (calendarViewMode === 'week') {
    const weekStart = startOfWeekLocal(cursorDate, weekStartsOn);
    const list = el('div', { className: 'item-list' });
    for (let i = 0; i < 7; i++) {
      const dk = toLocalDateKey(addDaysLocal(weekStart, i));
      const items = getItemsForDate(dk);
      list.appendChild(el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [
          el('h3', { className: 'card-title', text: `${parseLocalDate(dk).toLocaleDateString(undefined, { weekday: 'long' })} — ${formatDateDisplay(dk, appState.settings.dateFormat)}` }),
          dk === todayKey ? el('span', { className: 'badge badge-primary', text: 'Today' }) : null
        ]),
        items.length === 0
          ? el('p', { className: 'text-muted', style: { margin: '0', fontSize: '0.875rem' }, text: 'No events or tasks scheduled.' })
          : el('div', { className: 'item-list' }, items.map(renderCalendarItemRow))
      ]));
    }
    container.appendChild(list);
  } else if (calendarViewMode === 'day') {
    const items = getItemsForDate(calendarCursorDate);
    container.appendChild(el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('h3', { className: 'card-title', text: formatDateDisplay(calendarCursorDate, appState.settings.dateFormat) }),
        el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: () => openTaskModal(null, calendarCursorDate) }, [icon('plus', 14), 'Add Task'])
      ]),
      items.length === 0
        ? el('div', { className: 'empty-state' }, [
            el('div', { className: 'empty-state-icon' }, [icon('calendar', 22)]),
            el('h3', { className: 'empty-state-title', text: 'Clear schedule' }),
            el('p', { className: 'empty-state-desc', text: 'Nothing scheduled for this day yet.' })
          ])
        : el('div', { className: 'item-list' }, items.map(renderCalendarItemRow))
    ]));
  } else {
    // Agenda: next 30 days
    const upcoming = [];
    for (let i = 0; i < 30; i++) {
      const dk = toLocalDateKey(addDaysLocal(todayKey, i));
      const items = getItemsForDate(dk);
      if (items.length > 0) upcoming.push({ dk, items });
    }
    if (upcoming.length === 0) {
      container.appendChild(el('div', { className: 'card empty-state' }, [
        el('div', { className: 'empty-state-icon' }, [icon('calendar-days', 22)]),
        el('h3', { className: 'empty-state-title', text: 'No upcoming schedule' }),
        el('p', { className: 'empty-state-desc', text: 'Events and dated tasks for the next 30 days will appear here.' })
      ]));
    } else {
      const list = el('div', { className: 'item-list' });
      for (const group of upcoming) {
        list.appendChild(el('div', { className: 'card' }, [
          el('h3', { className: 'card-title mb-2', text: formatDateDisplay(group.dk, appState.settings.dateFormat) }),
          el('div', { className: 'item-list' }, group.items.map(renderCalendarItemRow))
        ]));
      }
      container.appendChild(list);
    }
  }

  refreshIcons(container);
}

function renderCalendarItemRow(item) {
  if (item.kind === 'event') {
    const e = item.data;
    const timeText = e.allDay
      ? 'All day'
      : `${formatTimeDisplay(e.startTime, appState.settings.timeFormat)}${e.endTime ? ' – ' + formatTimeDisplay(e.endTime, appState.settings.timeFormat) : ''}`;
    return el('div', { className: 'item-row' }, [
      el('div', { className: 'item-body' }, [
        el('div', { className: 'flex items-center gap-2' }, [
          el('span', { className: 'badge badge-primary', text: 'Event' }),
          el('strong', { text: e.title })
        ]),
        el('div', { className: 'item-meta' }, [
          el('span', { text: timeText }),
          el('span', { text: e.category })
        ])
      ]),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        text: 'Edit',
        onClick: () => openEventModal(e)
      })
    ]);
  }
  const t = item.data;
  return el('div', { className: `item-row ${t.status === 'Completed' ? 'is-completed' : ''}` }, [
    el('div', { className: 'item-body' }, [
      el('div', { className: 'flex items-center gap-2' }, [
        el('span', { className: 'badge badge-warning', text: 'Task' }),
        el('strong', { className: 'item-title', text: t.title })
      ]),
      el('div', { className: 'item-meta' }, [
        el('span', { text: t.priority }),
        t.dueTime ? el('span', { text: formatTimeDisplay(t.dueTime, appState.settings.timeFormat) }) : null
      ])
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-ghost btn-sm',
      text: 'Reschedule',
      onClick: () => openRescheduleTaskModal(t)
    })
  ]);
}
