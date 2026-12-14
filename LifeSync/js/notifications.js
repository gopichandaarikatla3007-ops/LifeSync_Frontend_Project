/**
 * LifeSync Reminders & Notifications Engine
 * Checks habit reminders, task due times, and upcoming events locally.
 * Works seamlessly with in-app toasts even without browser Notification permission.
 */

import { appState } from './state.js';
import { isUnlocked } from './security.js';
import { isHabitScheduledOn } from './habits.js';
import { toLocalDateKey, showToast } from './utils.js';

const notifiedThisSession = new Set();
let reminderInterval = null;

export function getNotificationPermissionState() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function sendLocalNotification(title, body) {
  if (
    appState.settings.notificationsEnabled &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'granted'
  ) {
    try {
      new Notification(title, {
        body,
        icon: '/assets/icons/icon.svg',
        tag: `lifesync-${Date.now()}`
      });
    } catch {
      // Fallback silently to in-app toast
    }
  }
}

function checkDueReminders() {
  if (!isUnlocked()) return;

  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  // 1. Habit reminders
  for (const habit of appState.habits) {
    if (habit.archived || !habit.reminderTime) continue;
    if (!isHabitScheduledOn(habit, todayKey)) continue;
    const alreadyDone = appState.habitLogs.some(l => l.habitId === habit.id && l.date === todayKey);
    if (alreadyDone) continue;

    const key = `habit:${habit.id}:${todayKey}:${habit.reminderTime}`;
    if (habit.reminderTime === currentHHMM && !notifiedThisSession.has(key)) {
      notifiedThisSession.add(key);
      showToast('Habit Reminder', `Time for: ${habit.title}`, 'info', 6000);
      sendLocalNotification('LifeSync Habit Reminder', `Time for: ${habit.title}`);
    }
  }

  // 2. Task due-time reminders
  for (const task of appState.tasks) {
    if (task.status === 'Completed' || task.dueDate !== todayKey || !task.dueTime) continue;
    const key = `task:${task.id}:${todayKey}:${task.dueTime}`;
    if (task.dueTime === currentHHMM && !notifiedThisSession.has(key)) {
      notifiedThisSession.add(key);
      showToast('Task Due Now', task.title, 'warning', 6000);
      sendLocalNotification('LifeSync Task Due', task.title);
    }
  }

  // 3. Calendar event reminders
  for (const evt of appState.events) {
    if (evt.allDay || evt.date !== todayKey || !evt.startTime) continue;
    const key = `event:${evt.id}:${todayKey}:${evt.startTime}`;
    if (evt.startTime === currentHHMM && !notifiedThisSession.has(key)) {
      notifiedThisSession.add(key);
      showToast('Event Starting', evt.title, 'info', 6000);
      sendLocalNotification('LifeSync Event', `Starting now: ${evt.title}`);
    }
  }
}

export function startReminderLoop() {
  stopReminderLoop();
  checkDueReminders();
  reminderInterval = setInterval(checkDueReminders, 30000);
}

export function stopReminderLoop() {
  if (reminderInterval) {
    clearInterval(reminderInterval);
    reminderInterval = null;
  }
  notifiedThisSession.clear();
}
