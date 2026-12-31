import type {
  DailyCompletion,
  DayProgressSummary,
  StreakStats,
  Task,
  TaskWithCompletion,
} from '../models/types.ts';
import { isValidTimezone } from '../validation/taskValidation.ts';

/**
 * Returns the YYYY-MM-DD calendar date key in a given IANA timezone.
 * Using Intl.DateTimeFormat with en-CA yields deterministic ISO-style dates
 * without UTC off-by-one bugs during late-night local rollover.
 */
export function getLocalDateKey(date: Date = new Date(), timezone?: string): string {
  const safeTz =
    timezone && isValidTimezone(timezone)
      ? timezone
      : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';

  return `${year}-${month}-${day}`;
}

/**
 * Shifts a YYYY-MM-DD date key forward or backward by whole calendar days
 * using UTC midnight arithmetic so daylight saving transitions never skip a day.
 */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a YYYY-MM-DD key into a human-friendly heading, e.g. "Friday, Dec 25".
 */
export function formatDisplayDate(
  dateKey: string,
  options?: { includeYear?: boolean; short?: boolean },
): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  if (options?.short) {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
    }).format(utcDate);
  }

  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(options?.includeYear ? { year: 'numeric' } : {}),
  }).format(utcDate);
}

export function formatWeekdayShort(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
  }).format(utcDate);
}

export function getGreeting(date: Date = new Date(), timezone?: string): string {
  const safeTz =
    timezone && isValidTimezone(timezone)
      ? timezone
      : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    hour: 'numeric',
    hour12: false,
  }).format(date);

  const hour = Number(hourStr) % 24;
  if (hour < 5) return 'Quiet night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Determines whether a task belongs on a specific calendar date.
 * - One-time tasks appear only on their target_date (unless archived before that date).
 * - Recurring tasks appear from created_on_date onward, and stop appearing
 *   starting on archived_on_date — preserving every earlier historical day.
 */
export function isTaskActiveOnDate(task: Task, dateKey: string): boolean {
  if (dateKey < task.created_on_date) {
    return false;
  }

  if (task.is_archived && task.archived_on_date && dateKey >= task.archived_on_date) {
    return false;
  }

  if (task.is_recurring) {
    return true;
  }

  return task.target_date === dateKey;
}

/**
 * Returns sorted tasks for a specific date joined with that day's completion records.
 */
export function getTasksForDate(
  tasks: Task[],
  completions: DailyCompletion[],
  dateKey: string,
): TaskWithCompletion[] {
  const completionByTaskId = new Map<string, DailyCompletion>();
  for (const record of completions) {
    if (record.completion_date !== dateKey) continue;
    const existing = completionByTaskId.get(record.task_id);
    if (!existing || record.updated_at >= existing.updated_at) {
      completionByTaskId.set(record.task_id, record);
    }
  }

  return tasks
    .filter((task) => isTaskActiveOnDate(task, dateKey))
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at))
    .map((task) => {
      const record = completionByTaskId.get(task.id);
      return {
        ...task,
        is_completed: record ? record.is_completed : false,
        completed_at: record && record.is_completed ? record.completed_at : null,
      };
    });
}

/**
 * Calculates completion totals and rounded percentage for a single date.
 * Never counts archived-before-date or unrelated future tasks.
 */
export function calculateDayProgress(
  tasks: Task[],
  completions: DailyCompletion[],
  dateKey: string,
): DayProgressSummary {
  const dayTasks = getTasksForDate(tasks, completions, dateKey);
  const totalCount = dayTasks.length;
  const completedCount = dayTasks.filter((t) => t.is_completed).length;
  const remainingCount = totalCount - completedCount;
  const percentage =
    totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);

  return {
    date: dateKey,
    total_count: totalCount,
    completed_count: completedCount,
    remaining_count: remainingCount,
    percentage,
  };
}

/**
 * Returns chronological progress summaries ending on endDateKey (inclusive).
 */
export function calculateHistory(
  tasks: Task[],
  completions: DailyCompletion[],
  endDateKey: string,
  daysCount: number = 14,
): DayProgressSummary[] {
  const count = Math.max(1, Math.min(90, daysCount));
  const result: DayProgressSummary[] = [];

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const key = shiftDateKey(endDateKey, -offset);
    result.push(calculateDayProgress(tasks, completions, key));
  }

  return result;
}

/**
 * Computes current streak and longest streak across recorded days.
 * A day qualifies if it has at least one task and meets thresholdPercentage
 * (default 60% so streaks reward consistent daily momentum without brittle all-or-nothing resets).
 * If today is still in progress and below threshold, the current streak checks back from yesterday
 * so the streak stays alive while the user is still working on today's list.
 */
export function calculateStreaks(
  tasks: Task[],
  completions: DailyCompletion[],
  todayDateKey: string,
  thresholdPercentage: number = 60,
  lookbackDays: number = 60,
): StreakStats {
  const history = calculateHistory(tasks, completions, todayDateKey, lookbackDays);

  let longest = 0;
  let running = 0;

  for (const day of history) {
    const meets = day.total_count > 0 && day.percentage >= thresholdPercentage;
    if (meets) {
      running += 1;
      if (running > longest) {
        longest = running;
      }
    } else {
      running = 0;
    }
  }

  let current = 0;
  const lastIndex = history.length - 1;
  const today = history[lastIndex];
  const startIndex =
    today && today.total_count > 0 && today.percentage >= thresholdPercentage
      ? lastIndex
      : lastIndex - 1;

  for (let i = startIndex; i >= 0; i -= 1) {
    const day = history[i];
    if (day.total_count > 0 && day.percentage >= thresholdPercentage) {
      current += 1;
    } else {
      break;
    }
  }

  return {
    current_streak: current,
    longest_streak: longest,
    threshold_percentage: thresholdPercentage,
  };
}

/**
 * Builds an RFC-4180 compliant CSV export of tasks and daily completion records.
 */
export function exportHistoryToCsv(
  tasks: Task[],
  completions: DailyCompletion[],
  endDateKey: string,
  daysCount: number = 30,
): string {
  const escape = (val: string | number | boolean | null): string => {
    const str = val === null ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const header = [
    'date',
    'task_id',
    'title',
    'category',
    'priority',
    'is_recurring',
    'is_completed',
    'completed_at',
  ].join(',');

  const rows: string[] = [header];

  for (let offset = daysCount - 1; offset >= 0; offset -= 1) {
    const dateKey = shiftDateKey(endDateKey, -offset);
    const dayTasks = getTasksForDate(tasks, completions, dateKey);
    for (const task of dayTasks) {
      rows.push(
        [
          escape(dateKey),
          escape(task.id),
          escape(task.title),
          escape(task.category),
          escape(task.priority),
          escape(task.is_recurring),
          escape(task.is_completed),
          escape(task.completed_at),
        ].join(','),
      );
    }
  }

  return rows.join('\n');
}
