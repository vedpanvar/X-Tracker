import assert from 'node:assert/strict';
import test from 'node:test';
import type { DailyCompletion, SyncOperation, Task } from '../shared/models/types.ts';
import {
  calculateDayProgress,
  calculateHistory,
  calculateStreaks,
  exportHistoryToCsv,
  getLocalDateKey,
  getTasksForDate,
  isTaskActiveOnDate,
  shiftDateKey,
} from '../shared/utilities/progressLogic.ts';
import {
  deduplicateCompletions,
  enqueueSyncOperation,
  getBackoffDelayMs,
  mergeTasks,
  resolveLastWriteWins,
} from '../shared/sync/conflictResolution.ts';
import {
  clampBlur,
  clampOpacity,
  DEFAULT_WIDGET_OPACITY,
  isValidDateKey,
  validateTaskDraft,
} from '../shared/validation/taskValidation.ts';
import { createDefaultPreferences } from '../shared/data/sampleData.ts';

const USER_ID = 'test-user';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    user_id: USER_ID,
    title: 'DSA Practice',
    category: 'Engineering',
    priority: 'high',
    sort_order: 0,
    is_recurring: true,
    target_date: null,
    is_archived: false,
    archived_on_date: null,
    created_on_date: '2026-12-20',
    created_at: '2026-12-20T08:00:00.000Z',
    updated_at: '2026-12-20T08:00:00.000Z',
    ...overrides,
  };
}

function makeCompletion(overrides: Partial<DailyCompletion> = {}): DailyCompletion {
  return {
    id: 'c1',
    task_id: 't1',
    user_id: USER_ID,
    completion_date: '2026-12-24',
    is_completed: true,
    completed_at: '2026-12-24T10:00:00.000Z',
    updated_at: '2026-12-24T10:00:00.000Z',
    ...overrides,
  };
}

test('task validation rejects empty and overlong titles and sanitizes control chars', () => {
  assert.equal(validateTaskDraft({ title: '   ', is_recurring: true }, '2026-12-25').ok, false);
  assert.equal(
    validateTaskDraft({ title: 'a'.repeat(81), is_recurring: true }, '2026-12-25').ok,
    false,
  );
  const cleaned = validateTaskDraft(
    { title: '  Read\t\n20 pages  ', category: 'Learning', priority: 'medium', is_recurring: true },
    '2026-12-25',
  );
  assert.equal(cleaned.ok, true);
  assert.equal(cleaned.value?.title, 'Read 20 pages');
});

test('date key validation and timezone rollover produce exact YYYY-MM-DD', () => {
  assert.equal(isValidDateKey('2026-12-25'), true);
  assert.equal(isValidDateKey('2026-02-30'), false);
  assert.equal(isValidDateKey('not-a-date'), false);

  // 2026-12-25T02:00:00Z is still Dec 24 in Los Angeles (UTC-8), already Dec 25 in Tokyo (UTC+9)
  const instant = new Date('2026-12-25T02:00:00.000Z');
  assert.equal(getLocalDateKey(instant, 'America/Los_Angeles'), '2026-12-24');
  assert.equal(getLocalDateKey(instant, 'Asia/Tokyo'), '2026-12-25');
  assert.equal(shiftDateKey('2026-12-25', -1), '2026-12-24');
  assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');
});

test('separate completion records preserve Dec 24 completed, Dec 25 incomplete, Dec 26 completed', () => {
  const task = makeTask({ id: 'dsa', title: 'DSA Practice', created_on_date: '2026-12-20' });
  const completions: DailyCompletion[] = [
    makeCompletion({ id: 'c24', task_id: 'dsa', completion_date: '2026-12-24', is_completed: true }),
    makeCompletion({ id: 'c25', task_id: 'dsa', completion_date: '2026-12-25', is_completed: false, completed_at: null }),
    makeCompletion({ id: 'c26', task_id: 'dsa', completion_date: '2026-12-26', is_completed: true }),
  ];

  assert.equal(getTasksForDate([task], completions, '2026-12-24')[0].is_completed, true);
  assert.equal(getTasksForDate([task], completions, '2026-12-25')[0].is_completed, false);
  assert.equal(getTasksForDate([task], completions, '2026-12-26')[0].is_completed, true);
});

test('archiving a task hides it from future days without corrupting past history', () => {
  const archivedTask = makeTask({
    id: 'old',
    created_on_date: '2026-12-20',
    is_archived: true,
    archived_on_date: '2026-12-25',
  });
  assert.equal(isTaskActiveOnDate(archivedTask, '2026-12-24'), true);
  assert.equal(isTaskActiveOnDate(archivedTask, '2026-12-25'), false);
  assert.equal(isTaskActiveOnDate(archivedTask, '2026-12-26'), false);

  const progressDec24 = calculateDayProgress(
    [archivedTask],
    [makeCompletion({ task_id: 'old', completion_date: '2026-12-24', is_completed: true })],
    '2026-12-24',
  );
  const progressDec25 = calculateDayProgress([archivedTask], [], '2026-12-25');

  assert.equal(progressDec24.percentage, 100);
  assert.equal(progressDec25.total_count, 0);
  assert.equal(progressDec25.percentage, 0);
});

test('one-time tasks appear only on their target date', () => {
  const oneTime = makeTask({
    id: 'once',
    is_recurring: false,
    created_on_date: '2026-12-25',
    target_date: '2026-12-25',
  });
  assert.equal(isTaskActiveOnDate(oneTime, '2026-12-24'), false);
  assert.equal(isTaskActiveOnDate(oneTime, '2026-12-25'), true);
  assert.equal(isTaskActiveOnDate(oneTime, '2026-12-26'), false);
});

test('percentage rounding and streak calculations work cleanly', () => {
  const tasks = [
    makeTask({ id: 't1', sort_order: 0, created_on_date: '2026-12-20' }),
    makeTask({ id: 't2', sort_order: 1, created_on_date: '2026-12-20' }),
    makeTask({ id: 't3', sort_order: 2, created_on_date: '2026-12-20' }),
  ];

  const completions: DailyCompletion[] = [
    // Dec 21: 3/3 = 100%
    makeCompletion({ id: 'a1', task_id: 't1', completion_date: '2026-12-21', is_completed: true }),
    makeCompletion({ id: 'a2', task_id: 't2', completion_date: '2026-12-21', is_completed: true }),
    makeCompletion({ id: 'a3', task_id: 't3', completion_date: '2026-12-21', is_completed: true }),
    // Dec 22: 1/3 = 33% (breaks streak)
    makeCompletion({ id: 'b1', task_id: 't1', completion_date: '2026-12-22', is_completed: true }),
    // Dec 23: 2/3 = 67%
    makeCompletion({ id: 'c1', task_id: 't1', completion_date: '2026-12-23', is_completed: true }),
    makeCompletion({ id: 'c2', task_id: 't2', completion_date: '2026-12-23', is_completed: true }),
    // Dec 24: 3/3 = 100%
    makeCompletion({ id: 'd1', task_id: 't1', completion_date: '2026-12-24', is_completed: true }),
    makeCompletion({ id: 'd2', task_id: 't2', completion_date: '2026-12-24', is_completed: true }),
    makeCompletion({ id: 'd3', task_id: 't3', completion_date: '2026-12-24', is_completed: true }),
    // Dec 25 (today, still in progress): 0/3 -> streak stays alive at 2 days from yesterday!
  ];

  assert.equal(calculateDayProgress(tasks, completions, '2026-12-23').percentage, 67);
  const streaks = calculateStreaks(tasks, completions, '2026-12-25', 60, 10);
  assert.equal(streaks.current_streak, 2);
  assert.equal(streaks.longest_streak, 2);

  const hist = calculateHistory(tasks, completions, '2026-12-25', 5);
  assert.equal(hist.length, 5);
  assert.equal(hist[0].date, '2026-12-21');
  assert.equal(hist[4].date, '2026-12-25');
});

test('deduplication, LWW conflict resolution, offline queue, and backoff protect local changes', () => {
  const older = makeCompletion({
    id: 'c1',
    is_completed: false,
    updated_at: '2026-12-25T10:00:00.000Z',
  });
  const newer = makeCompletion({
    id: 'c1',
    is_completed: true,
    updated_at: '2026-12-25T10:05:00.000Z',
  });

  const winner = resolveLastWriteWins(older, newer);
  assert.equal(winner.source, 'remote');
  assert.equal(winner.winner.is_completed, true);

  const deduped = deduplicateCompletions([older, newer, older]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].is_completed, true);

  // Pending local edit must not be silently overwritten by older/newer remote snapshot
  const localTask = makeTask({ id: 't1', title: 'Local offline edit' });
  const remoteTask = makeTask({
    id: 't1',
    title: 'Server version',
    updated_at: '2026-12-25T12:00:00.000Z',
  });
  const merged = mergeTasks([localTask], [remoteTask], new Set(['t1']));
  assert.equal(merged[0].title, 'Local offline edit');

  // Offline queue compaction + idempotency
  const op1: SyncOperation = {
    id: 'op1',
    idempotency_key: 'k1',
    entity_type: 'task',
    operation: 'upsert',
    entity_id: 't1',
    payload: { title: 'v1' },
    client_updated_at: '2026-12-25T10:00:00.000Z',
    retry_count: 0,
    created_at: '2026-12-25T10:00:00.000Z',
  };
  const op2: SyncOperation = {
    ...op1,
    id: 'op2',
    idempotency_key: 'k2',
    payload: { title: 'v2' },
    client_updated_at: '2026-12-25T10:01:00.000Z',
  };
  const q = enqueueSyncOperation(enqueueSyncOperation([op1], op1), op2);
  assert.equal(q.length, 1);
  assert.equal(q[0].idempotency_key, 'k2');

  assert.equal(getBackoffDelayMs(0), 1000);
  assert.equal(getBackoffDelayMs(3), 8000);
  assert.equal(getBackoffDelayMs(20), 60_000);
});

test('preference clamping and CSV escaping work correctly', () => {
  assert.equal(DEFAULT_WIDGET_OPACITY, 0.9);
  assert.equal(createDefaultPreferences('UTC').widget_opacity, 0.9);
  assert.equal(clampOpacity(0.01), 0.2);
  assert.equal(clampOpacity(0.9), 0.9);
  assert.equal(clampOpacity(1.0), 1.0);
  assert.equal(clampOpacity(1.5), 1.0);
  assert.equal(clampOpacity(Number.NaN), 0.9);
  assert.equal(clampBlur(-5), 0);
  assert.equal(clampBlur(99), 32);

  const csv = exportHistoryToCsv(
    [makeTask({ id: 't-comma', title: 'Read, write, review', created_on_date: '2026-12-25' })],
    [],
    '2026-12-25',
    1,
  );
  assert.match(csv, /"Read, write, review"/);
});
