/**
 * LifeSync In-Memory Decrypted Application State
 * Cleared immediately whenever the vault is locked.
 */

export const DEFAULT_SETTINGS = {
  id: 'user_settings',
  profileName: 'Friend',
  profileRole: 'Personal Workspace',
  profileBio: '',
  theme: 'system',
  weekStartsOn: 1, // 1 = Monday, 0 = Sunday
  dateFormat: 'MMM d, yyyy',
  timeFormat: '12h',
  notificationsEnabled: false,
  defaultFocusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  defaultTaskPriority: 'Medium',
  autoLockMinutes: 15,
  dailyAvailableMinutes: 360
};

export const appState = {
  tasks: [],
  habits: [],
  habitLogs: [],
  events: [],
  focusSessions: [],
  goals: [],
  milestones: [],
  journalEntries: [],
  settings: { ...DEFAULT_SETTINGS },
  currentRoute: 'dashboard',
  onStateChange: null
};

export function clearAppState() {
  appState.tasks = [];
  appState.habits = [];
  appState.habitLogs = [];
  appState.events = [];
  appState.focusSessions = [];
  appState.goals = [];
  appState.milestones = [];
  appState.journalEntries = [];
  appState.settings = { ...DEFAULT_SETTINGS };
}

export function notifyStateChange() {
  if (typeof appState.onStateChange === 'function') {
    appState.onStateChange();
  }
}
