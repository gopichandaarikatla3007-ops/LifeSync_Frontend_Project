/**
 * LifeSync Application Bootstrap
 * Coordinates Security Gate, encrypted vault hydration, navigation, and offline SW.
 */

import { appState, DEFAULT_SETTINGS, clearAppState } from './state.js';
import {
  isVaultInitialized,
  isUnlocked,
  setupVault,
  unlockVault,
  lockVault,
  setOnLockHandler,
  loadDecryptedStore,
  saveEncryptedRecord,
  setAutoLockMinutes,
  initActivityListeners
} from './security.js';
import { router } from './router.js';
import { openTaskModal } from './tasks.js';
import { initFocusVisibilitySync, resetFocusTimerOnLock } from './focus.js';
import { startReminderLoop, stopReminderLoop } from './notifications.js';
import {
  el,
  icon,
  refreshIcons,
  clearChildren,
  applyTheme,
  initThemeWatcher,
  closeModal,
  showToast
} from './utils.js';

function updateSidebarBadges() {
  const badge = document.getElementById('nav-badge-tasks');
  if (!badge) return;
  const pendingCount = appState.tasks.filter(t => t.status !== 'Completed').length;
  badge.textContent = String(pendingCount);
  badge.hidden = pendingCount === 0;
}

async function hydrateVaultState() {
  const [
    tasks,
    habits,
    habitLogs,
    events,
    focusSessions,
    goals,
    milestones,
    journalEntries,
    settingsList
  ] = await Promise.all([
    loadDecryptedStore('tasks'),
    loadDecryptedStore('habits'),
    loadDecryptedStore('habitLogs'),
    loadDecryptedStore('events'),
    loadDecryptedStore('focusSessions'),
    loadDecryptedStore('goals'),
    loadDecryptedStore('milestones'),
    loadDecryptedStore('journalEntries'),
    loadDecryptedStore('settings')
  ]);

  appState.tasks = tasks;
  appState.habits = habits;
  appState.habitLogs = habitLogs;
  appState.events = events;
  appState.focusSessions = focusSessions;
  appState.goals = goals;
  appState.milestones = milestones;
  appState.journalEntries = journalEntries;

  const savedSettings = settingsList.find(s => s.id === DEFAULT_SETTINGS.id);
  appState.settings = savedSettings ? { ...DEFAULT_SETTINGS, ...savedSettings } : { ...DEFAULT_SETTINGS };

  applyTheme(appState.settings.theme);
  setAutoLockMinutes(appState.settings.autoLockMinutes);
  updateSidebarBadges();
}

function showAppShell() {
  document.getElementById('security-gate').hidden = true;
  document.getElementById('app-shell').classList.remove('is-locked');
  router.renderCurrentRoute();
  refreshIcons(document.body);
  startReminderLoop();
}

async function renderSecurityGate(reason = '') {
  const gate = document.getElementById('security-gate');
  const shell = document.getElementById('app-shell');
  const content = document.getElementById('security-gate-content');

  shell.classList.add('is-locked');
  gate.hidden = false;
  clearChildren(content);

  const initialized = await isVaultInitialized();

  if (!initialized) {
    // First-time security setup
    const nameInput = el('input', { type: 'text', className: 'form-control', placeholder: 'Your name (e.g., Alex)', maxLength: 80 });
    const passInput = el('input', { type: 'password', className: 'form-control', placeholder: 'Minimum 8 characters', autocomplete: 'new-password', required: true });
    const confirmInput = el('input', { type: 'password', className: 'form-control', placeholder: 'Re-enter passphrase', autocomplete: 'new-password', required: true });
    const errBox = el('div', { className: 'form-error mb-2', hidden: true });

    const submitBtn = el('button', { type: 'submit', className: 'btn btn-primary btn-lg', style: { width: '100%' } }, [
      icon('shield-check', 18),
      'Create Encrypted Vault'
    ]);

    const form = el('form', {}, [
      el('h1', { className: 'security-card-title', text: 'Create Your Private Vault' }),
      el('p', {
        className: 'security-card-desc',
        text: 'LifeSync encrypts all your tasks, habits, goals, and journal entries locally on your device using AES-256-GCM.'
      }),
      el('div', { className: 'alert alert-warning mb-4' }, [
        icon('alert-triangle', 18),
        el('div', {
          className: 'toast-message',
          text: 'Zero-knowledge security: There is no password reset server. If you forget your passphrase without an exported backup, your encrypted data is unrecoverable.'
        })
      ]),
      errBox,
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Display Name' }), nameInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Master Passphrase *' }), passInput]),
      el('div', { className: 'form-group' }, [el('label', { className: 'form-label', text: 'Confirm Passphrase *' }), confirmInput]),
      submitBtn
    ]);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      if (passInput.value.length < 8) {
        errBox.textContent = 'Passphrase must be at least 8 characters.';
        errBox.hidden = false;
        return;
      }
      if (passInput.value !== confirmInput.value) {
        errBox.textContent = 'Passphrases do not match.';
        errBox.hidden = false;
        return;
      }
      submitBtn.disabled = true;
      try {
        await setupVault(passInput.value);
        const initialSettings = {
          ...DEFAULT_SETTINGS,
          profileName: nameInput.value.trim() || 'Friend'
        };
        await saveEncryptedRecord('settings', initialSettings);
        passInput.value = '';
        confirmInput.value = '';
        await hydrateVaultState();
        showAppShell();
        showToast('Vault created', 'Welcome to LifeSync!', 'success');
      } catch (err) {
        errBox.textContent = err.message || 'Failed to initialize vault.';
        errBox.hidden = false;
      } finally {
        submitBtn.disabled = false;
      }
    });

    content.appendChild(form);
  } else {
    // Unlock screen
    const passInput = el('input', {
      type: 'password',
      className: 'form-control',
      placeholder: 'Enter your master passphrase',
      autocomplete: 'current-password',
      required: true
    });
    const errBox = el('div', { className: 'form-error mb-2', hidden: true });
    const unlockBtn = el('button', { type: 'submit', className: 'btn btn-primary btn-lg', style: { width: '100%' } }, [
      icon('unlock', 18),
      'Unlock Vault'
    ]);

    const form = el('form', {}, [
      el('h1', { className: 'security-card-title', text: 'Unlock LifeSync' }),
      el('p', {
        className: 'security-card-desc',
        text: reason === 'inactivity'
          ? 'Your vault was automatically locked due to inactivity.'
          : 'Enter your master passphrase to decrypt your local workspace.'
      }),
      errBox,
      el('div', { className: 'form-group' }, [
        el('label', { className: 'form-label', text: 'Master Passphrase' }),
        passInput
      ]),
      unlockBtn
    ]);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      unlockBtn.disabled = true;
      try {
        await unlockVault(passInput.value);
        passInput.value = '';
        await hydrateVaultState();
        showAppShell();
      } catch (err) {
        errBox.textContent = err.message || 'Incorrect passphrase.';
        errBox.hidden = false;
        passInput.focus();
      } finally {
        unlockBtn.disabled = false;
      }
    });

    content.appendChild(form);
    setTimeout(() => passInput.focus(), 50);
  }

  refreshIcons(content);
}

function setupShellInteractions() {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const mobileBtn = document.getElementById('mobile-menu-btn');
  const closeBtn = document.getElementById('sidebar-close-btn');

  const closeSidebar = () => {
    sidebar.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    mobileBtn?.setAttribute('aria-expanded', 'false');
  };

  mobileBtn?.addEventListener('click', () => {
    sidebar.classList.add('is-open');
    backdrop.classList.add('is-open');
    mobileBtn.setAttribute('aria-expanded', 'true');
  });

  closeBtn?.addEventListener('click', closeSidebar);
  backdrop?.addEventListener('click', closeSidebar);

  document.querySelectorAll('.nav-item-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      closeSidebar();
      router.navigate(btn.dataset.route);
    });
  });

  document.getElementById('topbar-quick-task-btn')?.addEventListener('click', () => {
    if (isUnlocked()) openTaskModal();
  });

  document.getElementById('topbar-theme-btn')?.addEventListener('click', async () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    appState.settings.theme = next;
    applyTheme(next);
    if (isUnlocked()) {
      await saveEncryptedRecord('settings', appState.settings);
      if (appState.currentRoute === 'settings') {
        router.renderCurrentRoute();
      }
    }
  });

  const handleLock = () => lockVault('manual');
  document.getElementById('topbar-lock-btn')?.addEventListener('click', handleLock);
  document.getElementById('sidebar-lock-btn')?.addEventListener('click', handleLock);

  window.addEventListener('hashchange', () => {
    if (isUnlocked()) router.renderCurrentRoute();
  });

  appState.onStateChange = () => {
    updateSidebarBadges();
    if (isUnlocked()) router.renderCurrentRoute();
  };
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Offline SW registration optional in non-HTTPS local contexts
      });
    });
  }
}

async function bootstrap() {
  // Apply initial theme from localStorage before unlock
  try {
    const cachedTheme = localStorage.getItem('lifesync_theme') || 'system';
    applyTheme(cachedTheme);
  } catch {
    applyTheme('light');
  }
  initThemeWatcher(() => appState.settings.theme || 'system');

  setOnLockHandler((reason) => {
    closeModal();
    stopReminderLoop();
    resetFocusTimerOnLock();
    clearAppState();
    const viewContainer = document.getElementById('view-container');
    if (viewContainer) clearChildren(viewContainer);
    renderSecurityGate(reason);
  });

  initActivityListeners();
  initFocusVisibilitySync();
  setupShellInteractions();
  registerServiceWorker();

  await renderSecurityGate();
}

bootstrap();
