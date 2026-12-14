/**
 * LifeSync Goals & Milestones Module
 * Progress strictly derived from completed milestones (or linked tasks).
 */

import { appState, notifyStateChange } from './state.js';
import { saveEncryptedRecord, deleteEncryptedRecord } from './security.js';
import { CATEGORIES } from './tasks.js';
import {
  generateId,
  el,
  icon,
  refreshIcons,
  clearChildren,
  toLocalDateKey,
  formatDateDisplay,
  sanitizeString,
  isValidDateKey,
  openModal,
  closeModal,
  confirmDialog,
  showToast
} from './utils.js';

export function createGoalRecord(input) {
  const title = sanitizeString(input.title, 160);
  if (!title) throw new Error('Goal title is required.');

  const targetDate = input.targetDate && isValidDateKey(input.targetDate) ? input.targetDate : '';
  const now = new Date().toISOString();

  return {
    id: input.id || generateId(),
    title,
    description: sanitizeString(input.description || '', 1500),
    category: sanitizeString(input.category || 'Personal', 40) || 'Personal',
    targetDate,
    archived: Boolean(input.archived),
    createdAt: input.createdAt || now,
    updatedAt: now
  };
}

export function calculateGoalProgress(goal, milestones, tasks) {
  const goalMilestones = milestones.filter(m => m.goalId === goal.id);
  const linkedTasks = tasks.filter(t => t.goalId === goal.id);

  if (goalMilestones.length > 0) {
    const done = goalMilestones.filter(m => m.completed).length;
    return {
      percent: Math.round((done / goalMilestones.length) * 100),
      completedCount: done,
      totalCount: goalMilestones.length,
      source: 'milestones'
    };
  }

  if (linkedTasks.length > 0) {
    const done = linkedTasks.filter(t => t.status === 'Completed').length;
    return {
      percent: Math.round((done / linkedTasks.length) * 100),
      completedCount: done,
      totalCount: linkedTasks.length,
      source: 'tasks'
    };
  }

  return { percent: 0, completedCount: 0, totalCount: 0, source: 'none' };
}

export function isGoalOverdue(goal, progressPercent, todayKey = toLocalDateKey()) {
  if (!goal || goal.archived || !goal.targetDate) return false;
  if (progressPercent >= 100) return false;
  return goal.targetDate < todayKey;
}

/* ---------------- Persistence Actions ---------------- */

export async function upsertGoal(input, existing = null) {
  const record = createGoalRecord(existing ? { ...existing, ...input, id: existing.id, createdAt: existing.createdAt } : input);
  await saveEncryptedRecord('goals', record);
  const idx = appState.goals.findIndex(g => g.id === record.id);
  if (idx >= 0) appState.goals[idx] = record;
  else appState.goals.push(record);
  notifyStateChange();
  return record;
}

export async function addMilestone(goalId, title) {
  const clean = sanitizeString(title, 140);
  if (!clean) throw new Error('Milestone title is required.');
  const ms = {
    id: generateId(),
    goalId,
    title: clean,
    completed: false,
    createdAt: new Date().toISOString(),
    completedAt: null
  };
  await saveEncryptedRecord('milestones', ms);
  appState.milestones.push(ms);
  notifyStateChange();
  return ms;
}

export async function toggleMilestone(milestoneId) {
  const idx = appState.milestones.findIndex(m => m.id === milestoneId);
  if (idx < 0) return;
  const current = appState.milestones[idx];
  const updated = {
    ...current,
    completed: !current.completed,
    completedAt: !current.completed ? new Date().toISOString() : null
  };
  await saveEncryptedRecord('milestones', updated);
  appState.milestones[idx] = updated;
  notifyStateChange();
}

export async function removeMilestone(milestoneId) {
  await deleteEncryptedRecord('milestones', milestoneId);
  appState.milestones = appState.milestones.filter(m => m.id !== milestoneId);
  notifyStateChange();
}

export async function archiveGoal(goalId) {
  const idx = appState.goals.findIndex(g => g.id === goalId);
  if (idx < 0) return;
  const updated = { ...appState.goals[idx], archived: !appState.goals[idx].archived, updatedAt: new Date().toISOString() };
  await saveEncryptedRecord('goals', updated);
  appState.goals[idx] = updated;
  showToast(updated.archived ? 'Goal archived' : 'Goal restored', updated.title, 'info');
  notifyStateChange();
}

export async function removeGoal(goalId) {
  const goal = appState.goals.find(g => g.id === goalId);
  if (!goal) return;
  const ok = await confirmDialog({
    title: 'Delete Goal',
    message: `Delete "${goal.title}" and its milestones? Linked tasks will remain in My Tasks.`,
    confirmText: 'Delete',
    danger: true
  });
  if (!ok) return;
  await deleteEncryptedRecord('goals', goalId);
  const msToRemove = appState.milestones.filter(m => m.goalId === goalId);
  for (const m of msToRemove) {
    await deleteEncryptedRecord('milestones', m.id);
  }
  appState.goals = appState.goals.filter(g => g.id !== goalId);
  appState.milestones = appState.milestones.filter(m => m.goalId !== goalId);
  showToast('Goal deleted', goal.title, 'info');
  notifyStateChange();
}

/* ---------------- Goal Modal ---------------- */

export function openGoalModal(existing = null) {
  const isEdit = Boolean(existing);
  const form = el('form');
  const errorBox = el('div', { className: 'form-error mb-2', hidden: true });

  const titleInput = el('input', {
    type: 'text',
    className: 'form-control',
    required: true,
    placeholder: 'e.g., Run a half marathon',
    value: existing?.title || ''
  });

  const descInput = el('textarea', {
    className: 'form-control',
    placeholder: 'Describe your desired outcome and why it matters...'
  });
  descInput.value = existing?.description || '';

  const catSelect = el('select', { className: 'form-control' },
    CATEGORIES.map(c => el('option', { value: c, text: c, selected: (existing?.category || 'Personal') === c }))
  );

  const targetInput = el('input', {
    type: 'date',
    className: 'form-control',
    value: existing?.targetDate || ''
  });

  form.append(
    errorBox,
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Goal Title *' }), titleInput]),
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Description' }), descInput]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Category' }), catSelect]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Target Date' }), targetInput])
    ])
  );

  openModal({
    title: isEdit ? 'Edit Goal' : 'New Goal',
    body: form,
    footer: [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: closeModal }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: isEdit ? 'Save Goal' : 'Create Goal',
        onClick: async () => {
          try {
            errorBox.hidden = true;
            await upsertGoal({
              title: titleInput.value,
              description: descInput.value,
              category: catSelect.value,
              targetDate: targetInput.value
            }, existing);
            closeModal();
            showToast(isEdit ? 'Goal updated' : 'Goal created', titleInput.value.trim(), 'success');
          } catch (err) {
            errorBox.textContent = err.message;
            errorBox.hidden = false;
          }
        }
      })
    ]
  });
}

/* ---------------- Goals View ---------------- */

let showGoalHistory = false;

export function renderGoalsView(container) {
  const visibleGoals = appState.goals.filter(g => showGoalHistory ? g.archived : !g.archived);

  const toolbar = el('div', { className: 'toolbar' }, [
    el('div', { className: 'tabs' }, [
      el('button', {
        type: 'button',
        className: `tab-btn ${!showGoalHistory ? 'is-active' : ''}`,
        text: `Active (${appState.goals.filter(g => !g.archived).length})`,
        onClick: () => { showGoalHistory = false; clearChildren(container); renderGoalsView(container); }
      }),
      el('button', {
        type: 'button',
        className: `tab-btn ${showGoalHistory ? 'is-active' : ''}`,
        text: `Archived / History (${appState.goals.filter(g => g.archived).length})`,
        onClick: () => { showGoalHistory = true; clearChildren(container); renderGoalsView(container); }
      })
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      onClick: () => openGoalModal()
    }, [icon('plus', 16), 'Add Goal'])
  ]);

  container.appendChild(toolbar);

  if (visibleGoals.length === 0) {
    container.appendChild(el('div', { className: 'card empty-state' }, [
      el('div', { className: 'empty-state-icon' }, [icon('target', 22)]),
      el('h3', { className: 'empty-state-title', text: showGoalHistory ? 'No archived goals' : 'No active goals yet' }),
      el('p', {
        className: 'empty-state-desc',
        text: 'Set meaningful goals, break them into milestones, and link tasks to track real progress.'
      }),
      !showGoalHistory ? el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openGoalModal() }, [icon('plus', 16), 'Create First Goal']) : null
    ]));
    refreshIcons(container);
    return;
  }

  const grid = el('div', { className: 'two-col-grid' });

  for (const goal of visibleGoals) {
    const progress = calculateGoalProgress(goal, appState.milestones, appState.tasks);
    const overdue = isGoalOverdue(goal, progress.percent);
    const goalMilestones = appState.milestones.filter(m => m.goalId === goal.id);
    const linkedTasks = appState.tasks.filter(t => t.goalId === goal.id);

    const msInput = el('input', {
      type: 'text',
      className: 'form-control',
      placeholder: 'Add milestone...'
    });

    const msList = el('div', { className: 'item-list mt-2' });
    for (const ms of goalMilestones) {
      msList.appendChild(el('div', { className: 'flex items-center justify-between gap-2' }, [
        el('label', { className: 'checkbox-row' }, [
          el('input', {
            type: 'checkbox',
            checked: ms.completed,
            onChange: () => toggleMilestone(ms.id)
          }),
          el('span', {
            text: ms.title,
            style: ms.completed ? { textDecoration: 'line-through', color: 'var(--color-text-secondary)' } : {}
          })
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-icon btn-sm',
          'aria-label': `Delete milestone ${ms.title}`,
          onClick: () => removeMilestone(ms.id)
        }, [icon('x', 14)])
      ]));
    }

    const card = el('div', { className: 'card' }, [
      el('div', { className: 'card-header' }, [
        el('div', {}, [
          el('div', { className: 'flex items-center gap-2 flex-wrap' }, [
            el('h3', { className: 'card-title', text: goal.title }),
            overdue ? el('span', { className: 'badge badge-danger', text: 'Overdue' }) : null,
            progress.percent === 100 ? el('span', { className: 'badge badge-success', text: 'Achieved' }) : null
          ]),
          el('div', { className: 'item-meta' }, [
            el('span', { className: 'badge badge-neutral', text: goal.category }),
            goal.targetDate ? el('span', { text: `Target: ${formatDateDisplay(goal.targetDate, appState.settings.dateFormat)}` }) : null,
            el('span', { text: `${linkedTasks.length} linked task(s)` })
          ])
        ]),
        el('div', { className: 'item-actions' }, [
          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', 'aria-label': 'Edit goal', onClick: () => openGoalModal(goal) }, [icon('pencil', 15)]),
          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', 'aria-label': goal.archived ? 'Restore goal' : 'Archive goal', onClick: () => archiveGoal(goal.id) }, [icon(goal.archived ? 'archive-restore' : 'archive', 15)]),
          el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', 'aria-label': 'Delete goal', onClick: () => removeGoal(goal.id) }, [icon('trash-2', 15)])
        ])
      ]),
      goal.description ? el('p', { className: 'card-subtitle mb-4', text: goal.description }) : null,
      el('div', { className: 'mb-4' }, [
        el('div', { className: 'flex justify-between mb-2', style: { fontSize: '0.8125rem', fontWeight: '600' } }, [
          el('span', { text: progress.source === 'tasks' ? 'Progress (Linked Tasks)' : 'Progress (Milestones)' }),
          el('span', { text: `${progress.percent}% (${progress.completedCount}/${progress.totalCount})` })
        ]),
        el('div', { className: 'progress-track' }, [
          el('div', {
            className: `progress-fill ${progress.percent === 100 ? 'is-success' : overdue ? 'is-danger' : ''}`,
            style: { width: `${progress.percent}%` }
          })
        ])
      ]),
      el('div', { className: 'mt-4' }, [
        el('div', { className: 'form-label mb-2', text: 'Milestones' }),
        msList,
        !goal.archived ? el('div', { className: 'flex gap-2 mt-2' }, [
          msInput,
          el('button', {
            type: 'button',
            className: 'btn btn-secondary btn-sm',
            text: 'Add',
            onClick: async () => {
              if (!msInput.value.trim()) return;
              await addMilestone(goal.id, msInput.value);
              msInput.value = '';
            }
          })
        ]) : null
      ])
    ]);

    grid.appendChild(card);
  }

  container.appendChild(grid);
  refreshIcons(container);
}
