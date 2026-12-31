/**
 * Daily Progress — Shared Domain Models
 * Single source of truth aligned with Firebase Firestore,
 * Tauri desktop widget, and Android Jetpack Glance widget.
 */

export type TaskPriority = 'low' | 'medium' | 'high';

export type TaskCategory =
  | 'Engineering'
  | 'Health'
  | 'Learning'
  | 'Work'
  | 'Personal';

export type ThemeMode = 'dark' | 'light';

export type WidgetSize = 'small' | 'standard' | 'large';

export type BackdropId = 'alpine' | 'architect' | 'botanical' | 'minimal';

export type SyncStatus = 'synced' | 'syncing' | 'offline_pending';

export interface Profile {
  id: string;
  display_name: string;
  email: string;
  avatar_url: string | null;
  created_at: string;
}

export interface Task {
  id: string;
  user_id: string;
  title: string;
  category: TaskCategory | null;
  priority: TaskPriority | null;
  sort_order: number;
  is_recurring: boolean;
  /** YYYY-MM-DD in the user's configured timezone. Used for one-time tasks. */
  target_date: string | null;
  is_archived: boolean;
  /** YYYY-MM-DD when the task was archived so historical days remain intact. */
  archived_on_date: string | null;
  /** YYYY-MM-DD when the task began appearing in daily checklists. */
  created_on_date: string;
  created_at: string;
  updated_at: string;
}

export interface DailyCompletion {
  id: string;
  task_id: string;
  user_id: string;
  /** YYYY-MM-DD calendar date in user's timezone */
  completion_date: string;
  is_completed: boolean;
  completed_at: string | null;
  updated_at: string;
}

export interface UserPreferences {
  user_id: string;
  theme: ThemeMode;
  /** Range: 0.20 to 1.00 */
  widget_opacity: number;
  /** Range: 0 to 32 (pixels) */
  blur_intensity: number;
  widget_size: WidgetSize;
  compact_mode: boolean;
  backdrop: BackdropId;
  timezone: string;
  updated_at: string;
}

export interface TaskWithCompletion extends Task {
  is_completed: boolean;
  completed_at: string | null;
}

export interface DayProgressSummary {
  date: string;
  total_count: number;
  completed_count: number;
  remaining_count: number;
  percentage: number;
}

export interface StreakStats {
  current_streak: number;
  longest_streak: number;
  /** Minimum completion percentage required to count a day toward a streak */
  threshold_percentage: number;
}

export type SyncEntityType = 'task' | 'completion' | 'preferences';

export type SyncOperationType = 'upsert' | 'archive' | 'delete';

export interface SyncOperation {
  id: string;
  idempotency_key: string;
  entity_type: SyncEntityType;
  operation: SyncOperationType;
  entity_id: string;
  payload: unknown;
  client_updated_at: string;
  retry_count: number;
  created_at: string;
}

export interface ExportBundle {
  schema_version: 1;
  exported_at: string;
  timezone: string;
  tasks: Task[];
  daily_completions: DailyCompletion[];
  preferences: UserPreferences;
}
