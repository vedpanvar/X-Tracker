import type { TaskCategory, TaskPriority } from '../models/types.ts';

export const ALLOWED_CATEGORIES: readonly TaskCategory[] = [
  'Engineering',
  'Health',
  'Learning',
  'Work',
  'Personal',
] as const;

export const ALLOWED_PRIORITIES: readonly TaskPriority[] = [
  'low',
  'medium',
  'high',
] as const;

export const MAX_TASK_TITLE_LENGTH = 80;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface TaskInputDraft {
  title: string;
  category: TaskCategory | null;
  priority: TaskPriority | null;
  is_recurring: boolean;
  target_date: string | null;
}

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  error?: string;
}

/**
 * Strips control characters and collapses excessive whitespace.
 * React escapes rendered text safely, so we preserve ordinary punctuation
 * while preventing invisible control injection.
 */
export function sanitizeTitle(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
}

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function validateTaskDraft(
  draft: Partial<TaskInputDraft>,
  fallbackDateKey: string,
): ValidationResult<TaskInputDraft> {
  const title = sanitizeTitle(typeof draft.title === 'string' ? draft.title : '');

  if (title.length === 0) {
    return { ok: false, error: 'Task title cannot be empty.' };
  }

  if (title.length > MAX_TASK_TITLE_LENGTH) {
    return {
      ok: false,
      error: `Keep task titles under ${MAX_TASK_TITLE_LENGTH} characters.`,
    };
  }

  let category: TaskCategory | null = null;
  if (draft.category !== null && draft.category !== undefined) {
    if (!ALLOWED_CATEGORIES.includes(draft.category)) {
      return { ok: false, error: 'Selected category is not recognized.' };
    }
    category = draft.category;
  }

  let priority: TaskPriority | null = null;
  if (draft.priority !== null && draft.priority !== undefined) {
    if (!ALLOWED_PRIORITIES.includes(draft.priority)) {
      return { ok: false, error: 'Selected priority is not recognized.' };
    }
    priority = draft.priority;
  }

  const isRecurring = Boolean(draft.is_recurring);
  let targetDate: string | null = null;

  if (!isRecurring) {
    const rawTarget = draft.target_date ?? fallbackDateKey;
    if (!isValidDateKey(rawTarget)) {
      return { ok: false, error: 'Choose a valid date for one-time tasks.' };
    }
    targetDate = rawTarget;
  }

  return {
    ok: true,
    value: {
      title,
      category,
      priority,
      is_recurring: isRecurring,
      target_date: targetDate,
    },
  };
}

export const DEFAULT_WIDGET_OPACITY = 0.9;

export function clampOpacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_WIDGET_OPACITY;
  return Math.min(1.0, Math.max(0.2, Math.round(value * 100) / 100));
}

export function clampBlur(value: number): number {
  if (!Number.isFinite(value)) return 22;
  return Math.min(32, Math.max(0, Math.round(value)));
}
