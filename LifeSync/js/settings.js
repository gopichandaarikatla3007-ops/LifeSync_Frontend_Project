/**
 * LifeSync Profile, Privacy & Security Center, and Settings Views
 */

import { appState, DEFAULT_SETTINGS, notifyStateChange } from './state.js';
import {
  saveEncryptedRecord,
  changePassphrase,
  lockVault,
  setAutoLockMinutes,
  exportEncryptedBackupArchive,
  exportAllDecryptedPayload,
  restoreEncryptedBackupArchive,
  wipeAllVaultData
} from './security.js';
import { PRIORITIES } from './tasks.js';
import { getNotificationPermissionState, requestNotificationPermission } from './notifications.js';
import {
  el,
  icon,
  refreshIcons,
  applyTheme,
  sanitizeString,
  confirmDialog,
  openModal,
  closeModal,
  showToast
} from './utils.js';

async function persistSettings(updates) {
  appState.settings = { ...appState.settings, ...updates, id: DEFAULT_SETTINGS.id };
  await saveEncryptedRecord('settings', appState.settings);
  setAutoLockMinutes(appState.settings.autoLockMinutes);
  applyTheme(appState.settings.theme);
  notifyStateChange();
}

/* ---------------- My Profile View ---------------- */

export function renderProfileView(container) {
  const s = appState.settings;
  const nameInput = el('input', { type: 'text', className: 'form-control', value: s.profileName || '', maxLength: 80 });
  const roleInput = el('input', { type: 'text', className: 'form-control', value: s.profileRole || '', maxLength: 100 });
  const bioInput = el('textarea', { className: 'form-control', placeholder: 'Your personal mission, focus theme, or values...' });
  bioInput.value = s.profileBio || '';

  const totalTasksDone = appState.tasks.filter(t => t.status === 'Completed').length;
  const totalFocusMins = appState.focusSessions.reduce((sum, x) => sum + (Number(x.durationMinutes) || 0), 0);

  container.appendChild(el('div', { className: 'two-col-grid' }, [
    el('div', { className: 'card' }, [
      el('h3', { className: 'card-title mb-4', text: 'Personal Profile' }),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Display Name' }), nameInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Role / Focus Title' }), roleInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Personal Bio / Mission' }), bioInput]),
      el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: 'Save Profile',
        onClick: async () => {
          await persistSettings({
            profileName: sanitizeString(nameInput.value, 80) || 'Friend',
            profileRole: sanitizeString(roleInput.value, 100) || 'Personal Workspace',
            profileBio: sanitizeString(bioInput.value, 500)
          });
          showToast('Profile saved', 'Your encrypted profile has been updated.', 'success');
        }
      })
    ]),
    el('div', { className: 'card' }, [
      el('h3', { className: 'card-title mb-4', text: 'Lifetime Vault Summary' }),
      el('div', { className: 'item-list' }, [
        el('div', { className: 'item-row' }, [el('span', { text: 'Tasks Completed' }), el('strong', { text: String(totalTasksDone) })]),
        el('div', { className: 'item-row' }, [el('span', { text: 'Active Habits' }), el('strong', { text: String(appState.habits.filter(h => !h.archived).length) })]),
        el('div', { className: 'item-row' }, [el('span', { text: 'Total Focus Time' }), el('strong', { text: `${totalFocusMins} min` })]),
        el('div', { className: 'item-row' }, [el('span', { text: 'Journal Entries' }), el('strong', { text: String(appState.journalEntries.length) })]),
        el('div', { className: 'item-row' }, [el('span', { text: 'Goals Tracked' }), el('strong', { text: String(appState.goals.length) })])
      ])
    ])
  ]));

  refreshIcons(container);
}

/* ---------------- Privacy & Security View ---------------- */

function downloadJsonFile(filename, dataObj) {
  const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderPrivacyView(container) {
  const currPassInput = el('input', { type: 'password', className: 'form-control', autocomplete: 'current-password' });
  const newPassInput = el('input', { type: 'password', className: 'form-control', autocomplete: 'new-password', placeholder: 'Minimum 8 characters' });
  const confirmPassInput = el('input', { type: 'password', className: 'form-control', autocomplete: 'new-password' });
  const passError = el('div', { className: 'form-error mb-2', hidden: true });

  const autoLockSelect = el('select', { className: 'form-control' }, [
    el('option', { value: '5', text: '5 minutes', selected: Number(appState.settings.autoLockMinutes) === 5 }),
    el('option', { value: '15', text: '15 minutes', selected: Number(appState.settings.autoLockMinutes) === 15 }),
    el('option', { value: '30', text: '30 minutes', selected: Number(appState.settings.autoLockMinutes) === 30 }),
    el('option', { value: '60', text: '1 hour', selected: Number(appState.settings.autoLockMinutes) === 60 }),
    el('option', { value: '0', text: 'Never (manual lock only)', selected: Number(appState.settings.autoLockMinutes) === 0 })
  ]);

  const backupPassInput = el('input', {
    type: 'password',
    className: 'form-control',
    placeholder: 'Passphrase to encrypt backup (min 8 chars)'
  });

  const restoreFileInput = el('input', { type: 'file', accept: '.json,application/json', className: 'form-control' });
  const restorePassInput = el('input', { type: 'password', className: 'form-control', placeholder: 'Backup passphrase' });
  const restoreModeSelect = el('select', { className: 'form-control' }, [
    el('option', { value: 'merge', text: 'Merge (keep existing records, import new ones)' }),
    el('option', { value: 'replace', text: 'Replace all existing data with backup' })
  ]);

  container.appendChild(el('div', { className: 'two-col-grid' }, [
    el('div', { className: 'dashboard-col' }, [
      el('div', { className: 'card' }, [
        el('h3', { className: 'card-title mb-2', text: 'Vault Encryption Architecture' }),
        el('p', { className: 'card-subtitle mb-4', text: 'All personal records are encrypted locally using AES-256-GCM with envelope encryption, unique random IVs, and PBKDF2-SHA256 key derivation.' }),
        el('div', { className: 'alert alert-info mb-4' }, [
          icon('shield-alert', 18),
          el('div', {}, [
            el('strong', { text: 'Zero-Knowledge Notice' }),
            el('div', { className: 'toast-message', text: 'If you forget your passphrase without an exported backup, your encrypted data cannot be recovered. Client-side encryption protects stored data at rest, but cannot protect against a compromised device or malicious browser extensions.' })
          ])
        ]),
        el('div', { className: 'form-group' }, [
          el('label', { className: 'form-label', text: 'Automatic Inactivity Lock' }),
          autoLockSelect
        ]),
        el('div', { className: 'flex gap-2 flex-wrap' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: 'Save Lock Timer',
            onClick: async () => {
              await persistSettings({ autoLockMinutes: Number(autoLockSelect.value) });
              showToast('Auto-lock updated', 'Inactivity lock preference saved.', 'success');
            }
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            onClick: () => lockVault('manual')
          }, [icon('lock', 15), 'Lock Vault Now'])
        ])
      ]),

      el('div', { className: 'card' }, [
        el('h3', { className: 'card-title mb-4', text: 'Change Passphrase' }),
        passError,
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Current Passphrase' }), currPassInput]),
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'New Passphrase' }), newPassInput]),
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Confirm New Passphrase' }), confirmPassInput]),
        el('button', {
          type: 'button',
          className: 'btn btn-primary',
          text: 'Update Passphrase',
          onClick: async () => {
            passError.hidden = true;
            if (newPassInput.value !== confirmPassInput.value) {
              passError.textContent = 'New passphrases do not match.';
              passError.hidden = false;
              return;
            }
            try {
              await changePassphrase(currPassInput.value, newPassInput.value);
              currPassInput.value = '';
              newPassInput.value = '';
              confirmPassInput.value = '';
              showToast('Passphrase changed', 'Your vault key has been re-wrapped.', 'success');
            } catch (err) {
              passError.textContent = err.message;
              passError.hidden = false;
            }
          }
        })
      ])
    ]),

    el('div', { className: 'dashboard-col' }, [
      el('div', { className: 'card' }, [
        el('h3', { className: 'card-title mb-2', text: 'Encrypted Backup & Restore' }),
        el('p', { className: 'card-subtitle mb-4', text: 'Create a portable, AES-256-GCM encrypted backup file of your entire LifeSync vault.' }),
        el('div', { className: 'form-group' }, [
          el('label', { className: 'form-label', text: 'Backup Passphrase' }),
          backupPassInput
        ]),
        el('div', { className: 'flex gap-2 flex-wrap mb-6' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            onClick: async () => {
              try {
                const archive = await exportEncryptedBackupArchive(backupPassInput.value);
                downloadJsonFile(`lifesync-backup-${new Date().toISOString().slice(0, 10)}.json`, archive);
                backupPassInput.value = '';
                showToast('Encrypted backup exported', 'Store this file and passphrase safely.', 'success');
              } catch (err) {
                showToast('Export failed', err.message, 'danger');
              }
            }
          }, [icon('download', 15), 'Export Encrypted Backup']),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            onClick: () => {
              openModal({
                title: 'Plaintext JSON Export Warning',
                body: el('p', { text: 'Exporting unencrypted JSON writes your private tasks, habits, and journal entries in plain readable text to your device. Only proceed if you understand this risk.' }),
                footer: [
                  el('button', { type: 'button', className: 'btn btn-secondary', text: 'Cancel', onClick: closeModal }),
                  el('button', {
                    type: 'button',
                    className: 'btn btn-danger',
                    text: 'Export Plain JSON',
                    onClick: async () => {
                      const payload = await exportAllDecryptedPayload();
                      downloadJsonFile(`lifesync-plain-${new Date().toISOString().slice(0, 10)}.json`, payload);
                      closeModal();
                      showToast('Plain JSON exported', 'Keep this file secure.', 'warning');
                    }
                  })
                ]
              });
            }
          }, [icon('file-warning', 15), 'Plain JSON Export'])
        ]),
        el('hr', { style: { border: 'none', borderTop: '1px solid var(--color-border)', margin: '16px 0' } }),
        el('h4', { className: 'card-title mb-2', text: 'Restore from Encrypted Backup' }),
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Backup File (.json)' }), restoreFileInput]),
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Backup Passphrase' }), restorePassInput]),
        el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Import Mode' }), restoreModeSelect]),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary',
          onClick: async () => {
            const file = restoreFileInput.files?.[0];
            if (!file) {
              showToast('No file selected', 'Choose an encrypted LifeSync backup file.', 'warning');
              return;
            }
            try {
              const text = await file.text();
              const archive = JSON.parse(text);
              const count = await restoreEncryptedBackupArchive(archive, restorePassInput.value, restoreModeSelect.value);
              showToast('Backup restored', `Imported ${count} record(s). Reloading workspace...`, 'success');
              setTimeout(() => window.location.reload(), 900);
            } catch (err) {
              showToast('Restore failed', err.message || 'Invalid or corrupted backup.', 'danger');
            }
          }
        }, [icon('upload', 15), 'Restore Backup'])
      ]),

      el('div', { className: 'card', style: { borderColor: 'var(--color-danger)' } }, [
        el('h3', { className: 'card-title text-danger mb-2', text: 'Danger Zone' }),
        el('p', { className: 'card-subtitle mb-4', text: 'Permanently delete all encrypted data, settings, and vault keys from this browser.' }),
        el('button', {
          type: 'button',
          className: 'btn btn-danger',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Clear All LifeSync Data',
              message: 'This will permanently erase all tasks, habits, events, focus sessions, goals, journal entries, and encryption keys. This cannot be undone.',
              confirmText: 'Erase Everything',
              danger: true
            });
            if (!ok) return;
            await wipeAllVaultData();
            window.location.reload();
          }
        }, [icon('trash-2', 15), 'Clear All Data'])
      ])
    ])
  ]));

  refreshIcons(container);
}

/* ---------------- Settings View ---------------- */

export function renderSettingsView(container) {
  const s = appState.settings;

  const themeSelect = el('select', { className: 'form-control' }, [
    el('option', { value: 'light', text: 'Light', selected: s.theme === 'light' }),
    el('option', { value: 'dark', text: 'Dark', selected: s.theme === 'dark' }),
    el('option', { value: 'system', text: 'System Default', selected: s.theme === 'system' })
  ]);

  const weekStartSelect = el('select', { className: 'form-control' }, [
    el('option', { value: '1', text: 'Monday', selected: Number(s.weekStartsOn) === 1 }),
    el('option', { value: '0', text: 'Sunday', selected: Number(s.weekStartsOn) === 0 })
  ]);

  const dateFmtSelect = el('select', { className: 'form-control' }, [
    el('option', { value: 'MMM d, yyyy', text: 'Dec 14, 2026', selected: s.dateFormat === 'MMM d, yyyy' }),
    el('option', { value: 'dd/MM/yyyy', text: '14/12/2026', selected: s.dateFormat === 'dd/MM/yyyy' }),
    el('option', { value: 'MM/dd/yyyy', text: '12/14/2026', selected: s.dateFormat === 'MM/dd/yyyy' }),
    el('option', { value: 'yyyy-MM-dd', text: '2026-12-14', selected: s.dateFormat === 'yyyy-MM-dd' })
  ]);

  const timeFmtSelect = el('select', { className: 'form-control' }, [
    el('option', { value: '12h', text: '12-hour (2:30 PM)', selected: s.timeFormat === '12h' }),
    el('option', { value: '24h', text: '24-hour (14:30)', selected: s.timeFormat === '24h' })
  ]);

  const defPrioritySelect = el('select', { className: 'form-control' },
    PRIORITIES.map(p => el('option', { value: p, text: p, selected: s.defaultTaskPriority === p }))
  );

  const defFocusInput = el('input', { type: 'number', className: 'form-control', min: 1, max: 180, value: s.defaultFocusMinutes || 25 });
  const availMinsInput = el('input', { type: 'number', className: 'form-control', min: 30, max: 960, value: s.dailyAvailableMinutes || 360 });

  const notifCheck = el('input', { type: 'checkbox', checked: Boolean(s.notificationsEnabled) });
  const permState = getNotificationPermissionState();

  notifCheck.addEventListener('change', async () => {
    if (notifCheck.checked && getNotificationPermissionState() === 'default') {
      const result = await requestNotificationPermission();
      if (result !== 'granted') {
        notifCheck.checked = false;
        showToast('Permission not granted', 'In-app reminders will still appear inside LifeSync.', 'info');
      }
    }
  });

  container.appendChild(el('div', { className: 'card', style: { maxWidth: '720px' } }, [
    el('h3', { className: 'card-title mb-4', text: 'Workspace Preferences' }),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Theme' }), themeSelect]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Week Starts On' }), weekStartSelect])
    ]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Date Format' }), dateFmtSelect]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Time Format' }), timeFmtSelect])
    ]),
    el('div', { className: 'form-row' }, [
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Default Task Priority' }), defPrioritySelect]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Default Focus Duration (min)' }), defFocusInput])
    ]),
    el('div', { className: 'form-group' }, [
      el('label', { className: 'form-label', text: 'Daily Available Capacity (minutes, for Overload Detection)' }),
      availMinsInput
    ]),
    el('div', { className: 'form-group' }, [
      el('label', { className: 'checkbox-row' }, [
        notifCheck,
        el('span', { text: `Enable browser desktop notifications (Current permission: ${permState})` })
      ]),
      el('span', { className: 'form-hint', text: 'In-app toast reminders for tasks, habits, and events always work even without browser notification permission.' })
    ]),
    el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: 'Save Preferences',
      onClick: async () => {
        await persistSettings({
          theme: themeSelect.value,
          weekStartsOn: Number(weekStartSelect.value),
          dateFormat: dateFmtSelect.value,
          timeFormat: timeFmtSelect.value,
          defaultTaskPriority: defPrioritySelect.value,
          defaultFocusMinutes: Math.max(1, Math.min(180, Number(defFocusInput.value) || 25)),
          dailyAvailableMinutes: Math.max(30, Math.min(960, Number(availMinsInput.value) || 360)),
          notificationsEnabled: notifCheck.checked
        });
        showToast('Settings saved', 'Your preferences are encrypted and active.', 'success');
      }
    })
  ]));

  refreshIcons(container);
}
