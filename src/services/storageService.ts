import type {
  DailyCompletion,
  SyncOperation,
  Task,
  UserPreferences,
} from '../../shared/models/types.ts';
import {
  createDefaultPreferences,
  LOCAL_PREVIEW_USER_ID,
} from '../../shared/data/sampleData.ts';
import { deduplicateCompletions } from '../../shared/sync/conflictResolution.ts';
import { clampOpacity } from '../../shared/validation/taskValidation.ts';

const STORAGE_KEYS = {
  tasks: 'daily_progress.v1.tasks',
  completions: 'daily_progress.v1.completions',
  preferences: 'daily_progress.v1.preferences',
  syncQueue: 'daily_progress.v1.sync_queue',
  lastSavedAt: 'daily_progress.v1.last_saved_at',
} as const;

// Exact IDs seeded by the initial demo build so stale preview demo rows are
// skipped without ever touching user-created or cloud records.
const LEGACY_DEMO_TASK_IDS = new Set([
  'task-dsa-practice',
  'task-system-design',
  'task-mobility',
  'task-reading',
  'task-hydration',
  'task-review-prs',
  'task-journal',
]);

function safeReadJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function isLegacyDemoTask(task: Task): boolean {
  return task.user_id === LOCAL_PREVIEW_USER_ID && LEGACY_DEMO_TASK_IDS.has(task.id);
}

export interface PersistedWorkspaceState {
  tasks: Task[];
  completions: DailyCompletion[];
  preferences: UserPreferences;
  syncQueue: SyncOperation[];
  lastSavedAt: string | null;
}

export function loadWorkspaceState(): PersistedWorkspaceState {
  const systemTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const storedPrefs = safeReadJson<UserPreferences>(STORAGE_KEYS.preferences);
  const defaults = createDefaultPreferences(systemTz);
  const preferences: UserPreferences =
    storedPrefs && typeof storedPrefs.theme === 'string'
      ? {
          ...defaults,
          ...storedPrefs,
          widget_opacity:
            typeof storedPrefs.widget_opacity === 'number'
              ? clampOpacity(storedPrefs.widget_opacity)
              : defaults.widget_opacity,
        }
      : defaults;

  const storedTasks = safeReadJson<Task[]>(STORAGE_KEYS.tasks);
  const storedCompletions = safeReadJson<DailyCompletion[]>(STORAGE_KEYS.completions);

  const realTasks = Array.isArray(storedTasks)
    ? storedTasks.filter((task) => !isLegacyDemoTask(task))
    : [];

  const realCompletions = Array.isArray(storedCompletions)
    ? deduplicateCompletions(
        storedCompletions.filter(
          (cmp) =>
            !(
              cmp.user_id === LOCAL_PREVIEW_USER_ID &&
              LEGACY_DEMO_TASK_IDS.has(cmp.task_id)
            ),
        ),
      )
    : [];

  const syncQueue = (safeReadJson<SyncOperation[]>(STORAGE_KEYS.syncQueue) ?? []).filter(
    (op) => !LEGACY_DEMO_TASK_IDS.has(op.entity_id),
  );

  return {
    tasks: realTasks,
    completions: realCompletions,
    preferences,
    syncQueue,
    lastSavedAt: safeReadJson<string>(STORAGE_KEYS.lastSavedAt),
  };
}

export function saveTasks(tasks: Task[]): boolean {
  const ok = safeWriteJson(STORAGE_KEYS.tasks, tasks);
  if (ok) {
    safeWriteJson(STORAGE_KEYS.lastSavedAt, new Date().toISOString());
  }
  return ok;
}

export function saveCompletions(completions: DailyCompletion[]): boolean {
  const ok = safeWriteJson(STORAGE_KEYS.completions, completions);
  if (ok) {
    safeWriteJson(STORAGE_KEYS.lastSavedAt, new Date().toISOString());
  }
  return ok;
}

export function savePreferences(preferences: UserPreferences): boolean {
  return safeWriteJson(STORAGE_KEYS.preferences, preferences);
}

export function saveSyncQueue(queue: SyncOperation[]): boolean {
  return safeWriteJson(STORAGE_KEYS.syncQueue, queue);
}

export function clearAllLocalData(): void {
  try {
    Object.values(STORAGE_KEYS).forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Ignore storage access errors in restricted environments
  }
}
