import test from 'node:test';
import assert from 'node:assert/strict';

import {
  deriveKEK,
  generateDEK,
  wrapDEK,
  unwrapDEK,
  encryptRecord,
  decryptRecord,
  createEncryptedBackup,
  decryptEncryptedBackup,
  randomBytes
} from '../js/encryption.js';
import { createTaskRecord, completeTaskRecord, reopenTaskRecord, isTaskOverdue } from '../js/tasks.js';
import { createHabitRecord, calculateHabitStats } from '../js/habits.js';
import { detectWorkloadOverload, generateSmartDayPlan } from '../js/planner.js';
import { calculateDailyLifeScore } from '../js/analytics.js';
import { calculateGoalProgress, isGoalOverdue } from '../js/goals.js';

test('Encryption: envelope wrap/unwrap, AES-GCM AAD, and backup round-trip', async () => {
  const salt = randomBytes(16);
  const kek = await deriveKEK('correct-horse-battery-staple', salt, 10000);
  const wrongKek = await deriveKEK('wrong-passphrase', salt, 10000);
  const dek = await generateDEK();

  const wrapped = await wrapDEK(dek, kek);
  await assert.rejects(() => unwrapDEK(wrapped, wrongKek));

  const unwrapped = await unwrapDEK(wrapped, kek);
  const sample = { id: 'rec-1', title: 'Private Task', secret: '42' };
  const envelope = await encryptRecord(unwrapped, 'tasks', 'rec-1', sample);

  assert.equal(envelope.id, 'rec-1');
  assert.ok(!JSON.stringify(envelope).includes('Private Task'));

  const decrypted = await decryptRecord(unwrapped, 'tasks', envelope);
  assert.deepEqual(decrypted, sample);

  // AAD mismatch must fail
  await assert.rejects(() => decryptRecord(unwrapped, 'journalEntries', envelope));

  // Encrypted backup round-trip & corruption check
  const archive = await createEncryptedBackup('backup-pass-123', { app: 'LifeSync', stores: { tasks: [sample] } });
  const restored = await decryptEncryptedBackup('backup-pass-123', archive);
  assert.equal(restored.stores.tasks[0].title, 'Private Task');

  await assert.rejects(() => decryptEncryptedBackup('wrong-backup-pass', archive));
  const corrupted = { ...archive, cipher: { ...archive.cipher, ct: 'AAAA' } };
  await assert.rejects(() => decryptEncryptedBackup('backup-pass-123', corrupted));
});

test('Tasks: creation, duplicate completion prevention, reopen, and overdue check', () => {
  const t = createTaskRecord({ title: 'Write tests', priority: 'High', dueDate: '2026-12-10' });
  assert.equal(t.status, 'Pending');
  assert.equal(isTaskOverdue(t, '2026-12-14'), true);

  const first = completeTaskRecord(t);
  assert.equal(first.changed, true);
  assert.equal(first.updated.status, 'Completed');

  // Duplicate completion must be prevented
  const duplicate = completeTaskRecord(first.updated);
  assert.equal(duplicate.changed, false);

  const reopened = reopenTaskRecord(first.updated);
  assert.equal(reopened.changed, true);
  assert.equal(reopened.updated.status, 'Pending');
});

test('Habits: scheduled-day streak calculation ignores rest days and breaks on missed scheduled days', () => {
  // Mon(1), Wed(3), Fri(5) starting 2026-12-07 (Monday)
  const habit = createHabitRecord({
    id: 'hab-1',
    title: 'Gym',
    frequency: 'weekdays',
    weekdays: [1, 3, 5],
    startDate: '2026-12-07'
  });

  // Completed Mon Dec 7, Wed Dec 9, Fri Dec 11, Mon Dec 14 (rest days Tue/Thu/Sat/Sun unlogged)
  const logs = [
    { id: '1', habitId: 'hab-1', date: '2026-12-07' },
    { id: '2', habitId: 'hab-1', date: '2026-12-09' },
    { id: '3', habitId: 'hab-1', date: '2026-12-11' },
    { id: '4', habitId: 'hab-1', date: '2026-12-14' }
  ];

  const stats = calculateHabitStats(habit, logs, '2026-12-14');
  assert.equal(stats.scheduledCount, 4);
  assert.equal(stats.completedCount, 4);
  assert.equal(stats.missedCount, 0);
  assert.equal(stats.currentStreak, 4);
  assert.equal(stats.completionRate, 100);

  // If Wed Dec 9 was missed, streak breaks and restarts from Fri Dec 11 -> streak = 2
  const logsWithMiss = logs.filter(l => l.date !== '2026-12-09');
  const statsWithMiss = calculateHabitStats(habit, logsWithMiss, '2026-12-14');
  assert.equal(statsWithMiss.missedCount, 1);
  assert.equal(statsWithMiss.currentStreak, 2);
  assert.equal(statsWithMiss.longestStreak, 2);
  assert.equal(statsWithMiss.completionRate, 75);
});

test('Planner & Overload Detection: calculates capacity overload and avoids event conflicts', () => {
  const tasks = [
    createTaskRecord({ title: 'Low task', priority: 'Low', estimatedDuration: 120, dueDate: '2026-12-14' }),
    createTaskRecord({ title: 'Urgent task', priority: 'Urgent', estimatedDuration: 240, dueDate: '2026-12-14' })
  ];
  const overload = detectWorkloadOverload(tasks, 240, '2026-12-14');
  assert.equal(overload.isOverloaded, true);
  assert.equal(overload.overloadMinutes, 120);
  assert.equal(overload.rescheduleSuggestions[0].title, 'Low task');

  const events = [
    { id: 'e1', title: 'Standup', date: '2026-12-14', allDay: false, startTime: '09:00', endTime: '09:30' }
  ];
  const plan = generateSmartDayPlan({
    tasks,
    events,
    dateKey: '2026-12-14',
    startTime: '09:00',
    availableMinutes: 300,
    breakMinutes: 10
  });
  assert.equal(plan.schedule[0].task.title, 'Urgent task');
  assert.equal(plan.schedule[0].startTime, '09:30'); // Adjusted around 09:00-09:30 event
  assert.equal(plan.unscheduled.length, 1); // Low task doesn't fit in remaining capacity
});

test('Goals & Daily Life Score: handles empty categories without NaN and computes weighted score', () => {
  const emptyScore = calculateDailyLifeScore({
    tasks: [], habits: [], habitLogs: [], focusSessions: [], journalEntries: [], events: [], settings: { defaultFocusMinutes: 25 }
  }, '2026-12-14');
  assert.equal(emptyScore.totalScore, 0);
  assert.equal(emptyScore.hasAnyData, false);

  const goal = { id: 'g1', title: 'Launch', targetDate: '2026-12-01', archived: false };
  const milestones = [
    { id: 'm1', goalId: 'g1', title: 'Step 1', completed: true },
    { id: 'm2', goalId: 'g1', title: 'Step 2', completed: false }
  ];
  const prog = calculateGoalProgress(goal, milestones, []);
  assert.equal(prog.percent, 50);
  assert.equal(isGoalOverdue(goal, prog.percent, '2026-12-14'), true);
});
