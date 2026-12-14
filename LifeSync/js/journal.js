/**
 * LifeSync Daily Journal Module
 * Encrypted private reflections, mood tracking, highlights, and history.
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
  formatDateDisplay,
  sanitizeString,
  isValidDateKey,
  openModal,
  closeModal,
  confirmDialog,
  showToast
} from './utils.js';

export const MOODS = [
  { value: 'Energized', label: 'Energized' },
  { value: 'Focused', label: 'Focused' },
  { value: 'Calm', label: 'Calm' },
  { value: 'Neutral', label: 'Neutral' },
  { value: 'Tired', label: 'Tired' },
  { value: 'Stressed', label: 'Stressed' }
];

export const REFLECTION_PROMPTS = [
  { key: 'accomplished', label: '1. What did I accomplish today?' },
  { key: 'wentWell', label: '2. What went well?' },
  { key: 'improve', label: '3. What could I improve?' },
  { key: 'focusTomorrow', label: '4. What should I focus on tomorrow?' }
];

export function createJournalRecord(input) {
  const date = input.date && isValidDateKey(input.date) ? input.date : toLocalDateKey();
  const mood = MOODS.some(m => m.value === input.mood) ? input.mood : 'Neutral';
  const highlights = sanitizeString(input.highlights || '', 1000);
  const notes = sanitizeString(input.notes || '', 4000);

  const reflections = {};
  for (const p of REFLECTION_PROMPTS) {
    reflections[p.key] = sanitizeString(input.reflections?.[p.key] || '', 1500);
  }

  if (!highlights && !notes && !Object.values(reflections).some(Boolean)) {
    throw new Error('Please write at least one highlight, note, or reflection.');
  }

  const now = new Date().toISOString();
  return {
    id: input.id || generateId(),
    date,
    mood,
    highlights,
    notes,
    reflections,
    createdAt: input.createdAt || now,
    updatedAt: now
  };
}

export async function upsertJournalEntry(input, existing = null) {
  const record = createJournalRecord(existing ? { ...existing, ...input, id: existing.id, createdAt: existing.createdAt } : input);
  await saveEncryptedRecord('journalEntries', record);
  const idx = appState.journalEntries.findIndex(j => j.id === record.id);
  if (idx >= 0) appState.journalEntries[idx] = record;
  else appState.journalEntries.push(record);
  notifyStateChange();
  return record;
}

export async function removeJournalEntry(entryId) {
  const entry = appState.journalEntries.find(j => j.id === entryId);
  if (!entry) return;
  const ok = await confirmDialog({
    title: 'Delete Journal Entry',
    message: `Permanently delete your journal entry for ${formatDateDisplay(entry.date, appState.settings.dateFormat)}?`,
    confirmText: 'Delete',
    danger: true
  });
  if (!ok) return;
  await deleteEncryptedRecord('journalEntries', entryId);
  appState.journalEntries = appState.journalEntries.filter(j => j.id !== entryId);
  showToast('Journal entry deleted', '', 'info');
  notifyStateChange();
}

export function openJournalModal(existing = null, defaultDate = '') {
  const isEdit = Boolean(existing);
  const form = el('form');
  const errorBox = el('div', { className: 'form-error mb-2', hidden: true });

  const dateInput = el('input', {
    type: 'date',
    className: 'form-control',
    value: existing?.date || defaultDate || toLocalDateKey()
  });

  const moodSelect = el('select', { className: 'form-control' },
    MOODS.map(m => el('option', { value: m.value, text: m.label, selected: (existing?.mood || 'Focused') === m.value }))
  );

  const highlightsInput = el('input', {
    type: 'text',
    className: 'form-control',
    placeholder: 'Key win or memorable moment of the day...',
    value: existing?.highlights || ''
  });

  const reflectionInputs = {};
  const reflectionGroups = REFLECTION_PROMPTS.map(p => {
    const ta = el('textarea', { className: 'form-control', style: { minHeight: '68px' } });
    ta.value = existing?.reflections?.[p.key] || '';
    reflectionInputs[p.key] = ta;
    return el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', text: p.label }),
      ta
    ]);
  });

  const notesInput = el('textarea', {
    className: 'form-control',
    placeholder: 'Freeform thoughts (encrypted locally)...'
  });
  notesInput.value = existing?.notes || '';

  form.append(
    errorBox,
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Date' }), dateInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Mood' }), moodSelect])
    ]),
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Daily Highlight' }), highlightsInput]),
    ...reflectionGroups,
    el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Additional Notes' }), notesInput])
  );

  openModal({
    title: isEdit ? 'Edit Journal Entry' : 'New Journal Entry',
    body: form,
    size: 'lg',
    footer: [
      el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: closeModal }),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: isEdit ? 'Save Entry' : 'Save Encrypted Entry',
        onClick: async () => {
          try {
            errorBox.hidden = true;
            const reflections = {};
            for (const p of REFLECTION_PROMPTS) {
              reflections[p.key] = reflectionInputs[p.key].value;
            }
            await upsertJournalEntry({
              date: dateInput.value,
              mood: moodSelect.value,
              highlights: highlightsInput.value,
              reflections,
              notes: notesInput.value
            }, existing);
            closeModal();
            showToast('Journal saved', 'Encrypted and stored locally.', 'success');
          } catch (err) {
            errorBox.textContent = err.message;
            errorBox.hidden = false;
          }
        }
      })
    ]
  });
}

let journalSearch = '';
let journalDateFilter = '';

export function renderJournalView(container) {
  const listHost = el('div', { className: 'item-list' });

  function refreshList() {
    clearChildren(listHost);
    const q = journalSearch.trim().toLowerCase();
    const entries = [...appState.journalEntries]
      .filter(j => {
        if (journalDateFilter && j.date !== journalDateFilter) return false;
        if (!q) return true;
        const hay = [
          j.mood,
          j.highlights,
          j.notes,
          ...Object.values(j.reflections || {})
        ].join(' ').toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    if (entries.length === 0) {
      listHost.appendChild(el('div', { className: 'card empty-state' }, [
        el('div', { className: 'empty-state-icon' }, [icon('book-open', 22)]),
        el('h3', { className: 'empty-state-title', text: appState.journalEntries.length === 0 ? 'Your private journal is empty' : 'No matching entries' }),
        el('p', {
          className: 'empty-state-desc',
          text: 'All journal entries, moods, and reflections are encrypted with AES-256-GCM before being saved.'
        }),
        el('button', { type: 'button', className: 'btn btn-primary', onClick: () => openJournalModal() }, [icon('plus', 16), 'Write Today’s Entry'])
      ]));
      refreshIcons(listHost);
      return;
    }

    for (const entry of entries) {
      const refBlocks = REFLECTION_PROMPTS
        .filter(p => entry.reflections?.[p.key])
        .map(p => el('div', { className: 'mt-2' }, [
          el('div', { className: 'form-label', text: p.label }),
          el('p', { className: 'item-desc', text: entry.reflections[p.key] })
        ]));

      listHost.appendChild(el('div', { className: 'card' }, [
        el('div', { className: 'card-header' }, [
          el('div', { className: 'flex items-center gap-2 flex-wrap' }, [
            el('h3', { className: 'card-title', text: formatDateDisplay(entry.date, appState.settings.dateFormat) }),
            el('span', { className: 'badge badge-primary', text: entry.mood })
          ]),
          el('div', { className: 'item-actions' }, [
            el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', 'aria-label': 'Edit entry', onClick: () => openJournalModal(entry) }, [icon('pencil', 15)]),
            el('button', { type: 'button', className: 'btn btn-ghost btn-icon btn-sm', 'aria-label': 'Delete entry', onClick: () => removeJournalEntry(entry.id) }, [icon('trash-2', 15)])
          ])
        ]),
        entry.highlights ? el('p', { style: { fontWeight: '600', margin: '0 0 8px' }, text: `Highlight: ${entry.highlights}` }) : null,
        ...refBlocks,
        entry.notes ? el('p', { className: 'item-desc mt-2', text: entry.notes }) : null
      ]));
    }
    refreshIcons(listHost);
  }

  const searchInput = el('input', {
    type: 'search',
    className: 'form-control',
    placeholder: 'Search reflections & notes...',
    value: journalSearch,
    onInput: (e) => { journalSearch = e.target.value; refreshList(); }
  });

  const dateFilterInput = el('input', {
    type: 'date',
    className: 'form-control',
    style: { width: 'auto' },
    value: journalDateFilter,
    onChange: (e) => { journalDateFilter = e.target.value; refreshList(); }
  });

  const clearDateBtn = el('button', {
    type: 'button',
    className: 'btn btn-ghost btn-sm',
    text: 'All Dates',
    onClick: () => {
      journalDateFilter = '';
      dateFilterInput.value = '';
      refreshList();
    }
  });

  container.append(
    el('div', { className: 'toolbar' }, [
      el('div', { className: 'toolbar-group' }, [
        el('div', { className: 'search-input-wrap' }, [icon('search', 16), searchInput]),
        dateFilterInput,
        clearDateBtn
      ]),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        onClick: () => openJournalModal()
      }, [icon('plus', 16), 'New Entry'])
    ]),
    listHost
  );

  refreshList();
}
