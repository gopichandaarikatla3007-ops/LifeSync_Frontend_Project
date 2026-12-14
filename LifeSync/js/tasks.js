/**
 * LifeSync Task Management Module
 * Pure task logic + encrypted persistence + accessible UI.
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
  addDaysLocal,
  formatDateDisplay,
  formatTimeDisplay,
  formatMinutes,
  sanitizeString,
  isValidDateKey,
  openModal,
  closeModal,
  confirmDialog,
  showToast
} from './utils.js';

export const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
export const STATUSES = ['Pending', 'In Progress', 'Completed'];
export const CATEGORIES = ['Work', 'Personal', 'Health', 'Learning', 'Finance', 'Errands'];
export const RECURRENCES = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' }
];

const PRIORITY_WEIGHT = { Urgent: 4, High: 3, Medium: 2, Low: 1 };

export function createTaskRecord(input) {
  const title = sanitizeString(input.title, 160);
  if (!title) throw new Error('Task title is required.');

  const now = new Date().toISOString();
  const priority = PRIORITIES.includes(input.priority) ? input.priority : 'Medium';
  const status = STATUSES.includes(input.status) ? input.status : 'Pending';
  const dueDate = input.dueDate && isValidDateKey(input.dueDate) ? input.dueDate : '';
  const dueTime = typeof input.dueTime === 'string' && /^\d{2}:\d{2}$/.test(input.dueTime) ? input.dueTime : '';
  const estimatedDuration = Math.max(0, Math.min(1440, Number(input.estimatedDuration) || 0));
  const actualDuration = Math.max(0, Math.min(1440, Number(input.actualDuration) || 0));
  const tags = Array.isArray(input.tags)
    ? input.tags.map(t => sanitizeString(t, 32)).filter(Boolean)
    : typeof input.tags === 'string'
      ? input.tags.split(',').map(t => sanitizeString(t, 32)).filter(Boolean)
      : [];

  const subtasks = Array.isArray(input.subtasks)
    ? input.subtasks
        .map(st => ({
          id: st.id || generateId(),
          title: sanitizeString(st.title, 140),
          completed: Boolean(st.completed)
        }))
        .filter(st => st.title)
    : [];

  return {
    id: input.id || generateId(),
    title,
    description: sanitizeString(input.description || '', 2000),
    category: sanitizeString(input.category || 'Personal', 40) || 'Personal',
    priority,
    status,
    dueDate,
    dueTime,
    estimatedDuration,
    actualDuration,
    tags,
    goalId: input.goalId || '',
    recurrence: RECURRENCES.some(r => r.value === input.recurrence) ? input.recurrence : 'none',
    subtasks,
    createdAt: input.createdAt || now,
    updatedAt: now,
    completedAt: status === 'Completed' ? (input.completedAt || now) : null
  };
}

export function isTaskOverdue(task, todayKey = toLocalDateKey()) {
  if (!task || task.status === 'Completed' || !task.dueDate) return false;
  return task.dueDate < todayKey;
}

export function computeNextRecurrenceDate(dueDate, recurrence) {
  const base = dueDate && isValidDateKey(dueDate) ? dueDate : toLocalDateKey();
  if (recurrence === 'daily') return toLocalDateKey(addDaysLocal(base, 1));
  if (recurrence === 'weekly') return toLocalDateKey(addDaysLocal(base, 7));
  if (recurrence === 'monthly') {
    const [y, m, d] = base.split('-').map(Number);
    const next = new Date(y, m, d);
    return toLocalDateKey(next);
  }
  return '';
}

export function completeTaskRecord(task) {
  if (!task || task.status === 'Completed') {
    return { updated: task, nextOccurrence: null, changed: false };
  }
  const now = new Date().toISOString();
  const updated = {
    ...task,
    status: 'Completed',
    updatedAt: now,
    completedAt: now
  };

  let nextOccurrence = null;
  if (task.recurrence && task.recurrence !== 'none') {
    const nextDue = computeNextRecurrenceDate(task.dueDate, task.recurrence);
    nextOccurrence = createTaskRecord({
      ...task,
      id: generateId(),
      status: 'Pending',
      dueDate: nextDue,
      actualDuration: 0,
      subtasks: (task.subtasks || []).map(st => ({ ...st, id: generateId(), completed: false })),
      createdAt: now,
      updatedAt: now,
      completedAt: null
    });
  }

  return { updated, nextOccurrence, changed: true };
}

export function reopenTaskRecord(task) {
  if (!task || task.status !== 'Completed') {
    return { updated: task, changed: false };
  }
  return {
    updated: {
      ...task,
      status: 'Pending',
      updatedAt: new Date().toISOString(),
      completedAt: null
    },
    changed: true
  };
}

export function filterAndSortTasks(tasks, filters = {}) {
  const {
    search = '',
    category = 'all',
    priority = 'all',
    status = 'all',
    sortBy = 'dueDate'
  } = filters;

  const q = search.trim().toLowerCase();

  const filtered = tasks.filter(t => {
    if (category !== 'all' && t.category !== category) return false;
    if (priority !== 'all' && t.priority !== priority) return false;
    if (status === 'overdue') {
      if (!isTaskOverdue(t)) return false;
    } else if (status !== 'all' && t.status !== status) {
      return false;
    }
    if (q) {
      const hay = `${t.title} ${t.description} ${t.category} ${(t.tags || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (sortBy === 'priority') {
      const diff = (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0);
      if (diff !== 0) return diff;
    }
    if (a.status === 'Completed' && b.status !== 'Completed') return 1;
    if (a.status !== 'Completed' && b.status === 'Completed') return -1;
    const da = a.dueDate || '9999-12-31';
    const db = b.dueDate || '9999-12-31';
    if (da !== db) return da.localeCompare(db);
    return (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0);
  });
}

/* ---------------- Persistence Actions ---------------- */

export async function upsertTask(input, existing = null) {
  const record = createTaskRecord(existing ? { ...existing, ...input, id: existing.id, createdAt: existing.createdAt } : input);
  await saveEncryptedRecord('tasks', record);
  const idx = appState.tasks.findIndex(t => t.id === record.id);
  if (idx >= 0) appState.tasks[idx] = record;
  else appState.tasks.push(record);
  notifyStateChange();
  return record;
}

export async function toggleTaskCompletion(taskId) {
  const idx = appState.tasks.findIndex(t => t.id === taskId);
  if (idx < 0) return;
  const task = appState.tasks[idx];

  if (task.status === 'Completed') {
    const { updated, changed } = reopenTaskRecord(task);
    if (!changed) return;
    await saveEncryptedRecord('tasks', updated);
    appState.tasks[idx] = updated;
    showToast('Task reopened', updated.title, 'info');
  } else {
    const { updated, nextOccurrence, changed } = completeTaskRecord(task);
    if (!changed) return;
    await saveEncryptedRecord('tasks', updated);
    appState.tasks[idx] = updated;
    if (nextOccurrence) {
      await saveEncryptedRecord('tasks', nextOccurrence);
      appState.tasks.push(nextOccurrence);
      showToast('Task completed', `Next occurrence scheduled for ${formatDateDisplay(nextOccurrence.dueDate, appState.settings.dateFormat)}`, 'success');
    } else {
      showToast('Task completed', updated.title, 'success');
    }
  }
  notifyStateChange();
}

export async function removeTask(taskId) {
  const task = appState.tasks.find(t => t.id === taskId);
  if (!task) return;
  const ok = await confirmDialog({
    title: 'Delete Task',
    message: `Are you sure you want to delete "${task.title}"? This action cannot be undone.`,
    confirmText: 'Delete',
    danger: true
  });
  if (!ok) return;
  await deleteEncryptedRecord('tasks', taskId);
  appState.tasks = appState.tasks.filter(t => t.id !== taskId);
  showToast('Task deleted', task.title, 'info');
  notifyStateChange();
}

/* ---------------- Task Modal ---------------- */

export function openTaskModal(existingTask = null, defaultDate = '') {
  const isEdit = Boolean(existingTask);
  const form = el('form', { id: 'task-form' });
  const errorBox = el('div', { className: 'form-error mb-2', hidden: true });

  const titleInput = el('input', {
    type: 'text',
    className: 'form-control',
    required: true,
    maxLength: 160,
    placeholder: 'e.g., Finalize Q4 product roadmap',
    value: existingTask?.title || ''
  });

  const descInput = el('textarea', {
    className: 'form-control',
    placeholder: 'Add context, notes, or acceptance criteria...',
    maxLength: 2000
  });
  descInput.value = existingTask?.description || '';

  const categorySelect = el('select', { className: 'form-control' },
    CATEGORIES.map(c => el('option', { value: c, text: c, selected: (existingTask?.category || 'Work') === c }))
  );

  const prioritySelect = el('select', { className: 'form-control' },
    PRIORITIES.map(p => el('option', { value: p, text: p, selected: (existingTask?.priority || appState.settings.defaultTaskPriority) === p }))
  );

  const statusSelect = el('select', { className: 'form-control' },
    STATUSES.map(s => el('option', { value: s, text: s, selected: (existingTask?.status || 'Pending') === s }))
  );

  const dueDateInput = el('input', {
    type: 'date',
    className: 'form-control',
    value: existingTask?.dueDate || defaultDate || toLocalDateKey()
  });

  const dueTimeInput = el('input', {
    type: 'time',
    className: 'form-control',
    value: existingTask?.dueTime || ''
  });

  const estInput = el('input', {
    type: 'number',
    className: 'form-control',
    min: 0,
    max: 1440,
    placeholder: '30',
    value: existingTask?.estimatedDuration ?? 30
  });

  const tagsInput = el('input', {
    type: 'text',
    className: 'form-control',
    placeholder: 'deep-work, planning',
    value: (existingTask?.tags || []).join(', ')
  });

  const recurrenceSelect = el('select', { className: 'form-control' },
    RECURRENCES.map(r => el('option', { value: r.value, text: r.label, selected: (existingTask?.recurrence || 'none') === r.value }))
  );

  const goalSelect = el('select', { className: 'form-control' }, [
    el('option', { value: '', text: 'No linked goal' }),
    ...appState.goals.filter(g => !g.archived).map(g =>
      el('option', { value: g.id, text: g.title, selected: existingTask?.goalId === g.id })
    )
  ]);

  // Subtasks editor
  const subtasksState = (existingTask?.subtasks || []).map(s => ({ ...s }));
  const subtasksList = el('div', { className: 'item-list mb-2' });
  const subtaskInput = el('input', {
    type: 'text',
    className: 'form-control',
    placeholder: 'Add a subtask step...'
  });

  function renderSubtasksEditor() {
    clearChildren(subtasksList);
    subtasksState.forEach((st, index) => {
      const row = el('div', { className: 'flex items-center justify-between gap-2' }, [
        el('label', { className: 'checkbox-row' }, [
          el('input', {
            type: 'checkbox',
            checked: st.completed,
            onChange: (e) => { st.completed = e.target.checked; }
          }),
          el('span', { text: st.title })
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-icon btn-sm',
          'aria-label': 'Remove subtask',
          onClick: () => {
            subtasksState.splice(index, 1);
            renderSubtasksEditor();
          }
        }, [icon('trash-2', 14)])
      ]);
      subtasksList.appendChild(row);
    });
    refreshIcons(subtasksList);
  }
  renderSubtasksEditor();

  const addSubtaskBtn = el('button', {
    type: 'button',
    className: 'btn btn-secondary btn-sm',
    text: 'Add',
    onClick: () => {
      const val = sanitizeString(subtaskInput.value, 140);
      if (!val) return;
      subtasksState.push({ id: generateId(), title: val, completed: false });
      subtaskInput.value = '';
      renderSubtasksEditor();
    }
  });

  form.append(
    errorBox,
    el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', text: 'Task Title *' }),
      titleInput
    ]),
    el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', text: 'Description' }),
      descInput
    ]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Category' }), categorySelect]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Priority' }), prioritySelect])
    ]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Status' }), statusSelect]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Estimated Minutes' }), estInput])
    ]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Due Date' }), dueDateInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Due Time' }), dueTimeInput])
    ]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Recurrence' }), recurrenceSelect]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Link to Goal' }), goalSelect])
    ]),
    el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', text: 'Tags (comma-separated)' }),
      tagsInput
    ]),
    el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', text: 'Subtasks' }),
      subtasksList,
      el('div', { className: 'flex gap-2' }, [subtaskInput, addSubtaskBtn])
    ])
  );

  const saveBtn = el('button', {
    type: 'button',
    className: 'btn btn-primary',
    text: isEdit ? 'Save Changes' : 'Create Task',
    onClick: async () => {
      try {
        errorBox.hidden = true;
        await upsertTask({
          title: titleInput.value,
          description: descInput.value,
          category: categorySelect.value,
          priority: prioritySelect.value,
          status: statusSelect.value,
          dueDate: dueDateInput.value,
          dueTime: dueTimeInput.value,
          estimatedDuration: Number(estInput.value) || 0,
          tags: tagsInput.value,
          recurrence: recurrenceSelect.value,
          goalId: goalSelect.value,
          subtasks: subtasksState
        }, existingTask);
        closeModal();
        showToast(isEdit ? 'Task updated' : 'Task created', titleInput.value.trim(), 'success');
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      }
    }
  });

  openModal({
    title: isEdit ? 'Edit Task' : 'New Task',
    body: form,
    size: 'lg',
    footer: [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: closeModal }),
      saveBtn
    ]
  });
}

/* ---------------- Tasks View ---------------- */

const taskFilters = {
  search: '',
  category: 'all',
  priority: 'all',
  status: 'all',
  sortBy: 'dueDate'
};

export function getPriorityBadgeClass(priority) {
  if (priority === 'Urgent') return 'badge-danger';
  if (priority === 'High') return 'badge-warning';
  if (priority === 'Medium') return 'badge-primary';
  return 'badge-neutral';
}

export function renderTaskRow(task) {
  const isDone = task.status === 'Completed';
  const overdue = isTaskOverdue(task);
  const goal = task.goalId ? appState.goals.find(g => g.id === task.goalId) : null;
  const subDone = (task.subtasks || []).filter(s => s.completed).length;
  const subTotal = (task.subtasks || []).length;

  const metaNodes = [
    el('span', { className: `badge ${getPriorityBadgeClass(task.priority)}`, text: task.priority }),
    el('span', { className: 'badge badge-neutral', text: task.category })
  ];

  if (task.status === 'In Progress') {
    metaNodes.push(el('span', { className: 'badge badge-info', text: 'In Progress' }));
  }
  if (overdue) {
    metaNodes.push(el('span', { className: 'badge badge-danger', text: 'Overdue' }));
  }
  if (task.dueDate) {
    const timePart = task.dueTime ? ` · ${formatTimeDisplay(task.dueTime, appState.settings.timeFormat)}` : '';
    metaNodes.push(el('span', { text: `Due ${formatDateDisplay(task.dueDate, appState.settings.dateFormat)}${timePart}` }));
  }
  if (task.estimatedDuration > 0) {
    metaNodes.push(el('span', { text: `~${formatMinutes(task.estimatedDuration)}` }));
  }
  if (subTotal > 0) {
    metaNodes.push(el('span', { text: `Subtasks ${subDone}/${subTotal}` }));
  }
  if (goal) {
    metaNodes.push(el('span', { className: 'badge badge-primary', text: `Goal: ${goal.title}` }));
  }

  return el('div', { className: `item-row ${isDone ? 'is-completed' : ''}` }, [
    el('div', { className: 'item-main' }, [
      el('button', {
        type: 'button',
        className: `task-check-btn ${isDone ? 'is-checked' : ''}`,
        'aria-label': isDone ? `Reopen ${task.title}` : `Complete ${task.title}`,
        onClick: () => toggleTaskCompletion(task.id)
      }, isDone ? [icon('check', 14)] : []),
      el('div', { className: 'item-body' }, [
        el('h3', { className: 'item-title', text: task.title }),
        task.description ? el('p', { className: 'item-desc', text: task.description }) : null,
        el('div', { className: 'item-meta' }, metaNodes)
      ])
    ]),
    el('div', { className: 'item-actions' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-icon btn-sm',
        'aria-label': `Edit ${task.title}`,
        onClick: () => openTaskModal(task)
      }, [icon('pencil', 15)]),
      el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-icon btn-sm',
        'aria-label': `Delete ${task.title}`,
        onClick: () => removeTask(task.id)
      }, [icon('trash-2', 15)])
    ])
  ]);
}

export function renderTasksView(container) {
  const listHost = el('div', { className: 'item-list' });

  function refreshList() {
    clearChildren(listHost);
    const items = filterAndSortTasks(appState.tasks, taskFilters);
    if (items.length === 0) {
      listHost.appendChild(el('div', { className: 'card empty-state' }, [
        el('div', { className: 'empty-state-icon' }, [icon('check-square', 22)]),
        el('h3', { className: 'empty-state-title', text: appState.tasks.length === 0 ? 'No tasks yet' : 'No matching tasks' }),
        el('p', {
          className: 'empty-state-desc',
          text: appState.tasks.length === 0
            ? 'Create your first task to start organizing your day and building momentum.'
            : 'Try adjusting your search query or filters.'
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          onClick: () => openTaskModal()
        }, [icon('plus', 16), 'Create Task'])
      ]));
      refreshIcons(listHost);
      return;
    }

    for (const t of items) {
      listHost.appendChild(renderTaskRow(t));
    }
    refreshIcons(listHost);
  }

  const searchInput = el('input', {
    type: 'search',
    className: 'form-control',
    placeholder: 'Search tasks...',
    value: taskFilters.search,
    onInput: (e) => {
      taskFilters.search = e.target.value;
      refreshList();
    }
  });

  const statusFilter = el('select', {
    className: 'form-control',
    style: { width: 'auto' },
    onChange: (e) => {
      taskFilters.status = e.target.value;
      refreshList();
    }
  }, [
    el('option', { value: 'all', text: 'All Statuses', selected: taskFilters.status === 'all' }),
    el('option', { value: 'Pending', text: 'Pending', selected: taskFilters.status === 'Pending' }),
    el('option', { value: 'In Progress', text: 'In Progress', selected: taskFilters.status === 'In Progress' }),
    el('option', { value: 'Completed', text: 'Completed', selected: taskFilters.status === 'Completed' }),
    el('option', { value: 'overdue', text: 'Overdue', selected: taskFilters.status === 'overdue' })
  ]);

  const priorityFilter = el('select', {
    className: 'form-control',
    style: { width: 'auto' },
    onChange: (e) => {
      taskFilters.priority = e.target.value;
      refreshList();
    }
  }, [
    el('option', { value: 'all', text: 'All Priorities', selected: taskFilters.priority === 'all' }),
    ...PRIORITIES.map(p => el('option', { value: p, text: p, selected: taskFilters.priority === p }))
  ]);

  const categoryFilter = el('select', {
    className: 'form-control',
    style: { width: 'auto' },
    onChange: (e) => {
      taskFilters.category = e.target.value;
      refreshList();
    }
  }, [
    el('option', { value: 'all', text: 'All Categories', selected: taskFilters.category === 'all' }),
    ...CATEGORIES.map(c => el('option', { value: c, text: c, selected: taskFilters.category === c }))
  ]);

  const sortSelect = el('select', {
    className: 'form-control',
    style: { width: 'auto' },
    onChange: (e) => {
      taskFilters.sortBy = e.target.value;
      refreshList();
    }
  }, [
    el('option', { value: 'dueDate', text: 'Sort: Due Date', selected: taskFilters.sortBy === 'dueDate' }),
    el('option', { value: 'priority', text: 'Sort: Priority', selected: taskFilters.sortBy === 'priority' })
  ]);

  const toolbar = el('div', { className: 'toolbar' }, [
    el('div', { className: 'toolbar-group' }, [
      el('div', { className: 'search-input-wrap' }, [icon('search', 16), searchInput]),
      statusFilter,
      priorityFilter,
      categoryFilter,
      sortSelect
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: () => openTaskModal()
    }, [icon('plus', 16), 'Add Task'])
  ]);

  container.append(toolbar, listHost);
  refreshList();
}
