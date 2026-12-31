import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DailyCompletion,
  ExportBundle,
  SyncOperation,
  SyncStatus,
  Task,
  TaskWithCompletion,
  UserPreferences,
} from '../../shared/models/types.ts';
import {
  createDefaultPreferences,
  LOCAL_PREVIEW_USER_ID,
} from '../../shared/data/sampleData.ts';
import {
  deduplicateCompletions,
  enqueueSyncOperation,
} from '../../shared/sync/conflictResolution.ts';
import {
  calculateDayProgress,
  calculateHistory,
  calculateStreaks,
  exportHistoryToCsv,
  getLocalDateKey,
  getTasksForDate,
  shiftDateKey,
} from '../../shared/utilities/progressLogic.ts';
import {
  clampBlur,
  clampOpacity,
  type TaskInputDraft,
  validateTaskDraft,
} from '../../shared/validation/taskValidation.ts';
import {
  clearAllLocalData,
  loadWorkspaceState,
  saveCompletions,
  savePreferences,
  saveSyncQueue,
  saveTasks,
} from '../services/storageService.ts';
import {
  archiveTaskInFirestore,
  createTaskInFirestore,
  reorderTasksInFirestore,
  subscribeToUserCompletions,
  subscribeToUserTasks,
  updateTaskFieldsInFirestore,
  uploadLocalRecordsBatch,
  upsertCompletionInFirestore,
} from '../services/firestoreSyncService.ts';

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

interface UseDailyProgressOptions {
  userId?: string | null;
  authReady?: boolean;
}

export function useDailyProgress(options: UseDailyProgressOptions = {}) {
  const userId = options.userId ?? null;
  const authReady = options.authReady ?? true;

  const initial = useMemo(() => loadWorkspaceState(), []);
  const [tasks, setTasks] = useState<Task[]>(initial.tasks);
  const [completions, setCompletions] = useState<DailyCompletion[]>(initial.completions);
  const [preferences, setPreferences] = useState<UserPreferences>(initial.preferences);
  const [syncQueue, setSyncQueue] = useState<SyncOperation[]>(initial.syncQueue);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [simulateOffline, setSimulateOffline] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initial.lastSavedAt);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<{
    label: string;
    onAction: () => void;
  } | null>(null);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() =>
    getLocalDateKey(new Date(), initial.preferences.timezone),
  );

  const toastTimerRef = useRef<number | null>(null);
  const migratedForUserRef = useRef<string | null>(null);
  const tasksRef = useRef<Task[]>(tasks);
  const completionsRef = useRef<DailyCompletion[]>(completions);
  const remoteLoadedRef = useRef<boolean>(false);

  tasksRef.current = tasks;
  completionsRef.current = completions;

  const dismissToast = useCallback(() => {
    setToastMessage(null);
    setToastAction(null);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const showNotice = useCallback(
    (
      message: string,
      action?: { label: string; onAction: () => void },
      durationMs = 2800,
    ) => {
      setToastMessage(message);
      setToastAction(action ?? null);
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToastMessage(null);
        setToastAction(null);
      }, durationMs);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Track browser online/offline state
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Track midnight rollover automatically
  const [todayDateKey, setTodayDateKey] = useState<string>(() =>
    getLocalDateKey(new Date(), initial.preferences.timezone),
  );

  useEffect(() => {
    const checkRollover = () => {
      const nextToday = getLocalDateKey(new Date(), preferences.timezone);
      setTodayDateKey((prev) => {
        if (prev !== nextToday) {
          setSelectedDateKey((sel) => (sel === prev ? nextToday : sel));
          return nextToday;
        }
        return prev;
      });
    };
    checkRollover();
    const timer = window.setInterval(checkRollover, 60_000);
    return () => window.clearInterval(timer);
  }, [preferences.timezone]);

  // Apply theme class & frosted glass CSS variables
  useEffect(() => {
    const root = document.documentElement;
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.setProperty('--glass-opacity', String(preferences.widget_opacity));
    root.style.setProperty('--glass-blur', `${preferences.blur_intensity}px`);
  }, [preferences.theme, preferences.widget_opacity, preferences.blur_intensity]);

  // Persist local cache continuously for offline-first access
  useEffect(() => {
    if (saveTasks(tasks)) {
      setLastSavedAt(new Date().toISOString());
    }
  }, [tasks]);

  useEffect(() => {
    if (saveCompletions(completions)) {
      setLastSavedAt(new Date().toISOString());
    }
  }, [completions]);

  useEffect(() => {
    savePreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    saveSyncQueue(syncQueue);
  }, [syncQueue]);

  // Subscribe to real-time Firestore collections when signed in
  useEffect(() => {
    if (!authReady || !userId) {
      remoteLoadedRef.current = false;
      migratedForUserRef.current = null;
      return;
    }

    let unsubTasks: (() => void) | null = null;
    let unsubCompletions: (() => void) | null = null;

    setIsSyncing(true);

    unsubTasks = subscribeToUserTasks(
      userId,
      (remoteTasks) => {
        remoteLoadedRef.current = true;
        // Migrate any real local-only tasks created while signed out once per session
        if (
          remoteTasks.length === 0 &&
          migratedForUserRef.current !== userId &&
          tasksRef.current.some((t) => t.user_id === LOCAL_PREVIEW_USER_ID)
        ) {
          migratedForUserRef.current = userId;
          const localOnlyTasks = tasksRef.current.filter(
            (t) => t.user_id === LOCAL_PREVIEW_USER_ID,
          );
          const localOnlyCompletions = completionsRef.current.filter(
            (c) => c.user_id === LOCAL_PREVIEW_USER_ID,
          );
          void uploadLocalRecordsBatch(userId, localOnlyTasks, localOnlyCompletions)
            .then(() => {
              setSyncQueue([]);
              setIsSyncing(false);
            })
            .catch(() => {
              setIsSyncing(false);
            });
          return;
        }
        migratedForUserRef.current = userId;
        setTasks(remoteTasks.sort((a, b) => a.sort_order - b.sort_order));
        setIsSyncing(false);
      },
      () => {
        setIsSyncing(false);
      },
    );

    unsubCompletions = subscribeToUserCompletions(
      userId,
      (remoteCompletions) => {
        setCompletions(deduplicateCompletions(remoteCompletions));
      },
      () => {
        setIsSyncing(false);
      },
    );

    return () => {
      if (unsubTasks) unsubTasks();
      if (unsubCompletions) unsubCompletions();
    };
  }, [authReady, userId]);

  const effectiveOnline = isOnline && !simulateOffline;

  const queueMutation = useCallback(
    (
      entityType: SyncOperation['entity_type'],
      operation: SyncOperation['operation'],
      entityId: string,
      payload: unknown,
    ) => {
      const nowIso = new Date().toISOString();
      const op: SyncOperation = {
        id: generateId('op'),
        idempotency_key: `${entityType}:${entityId}:${nowIso}`,
        entity_type: entityType,
        operation,
        entity_id: entityId,
        payload,
        client_updated_at: nowIso,
        retry_count: 0,
        created_at: nowIso,
      };
      setSyncQueue((prev) => enqueueSyncOperation(prev, op));
    },
    [],
  );

  const syncStatus: SyncStatus = useMemo(() => {
    if (isSyncing) return 'syncing';
    if (!effectiveOnline || syncQueue.length > 0) return 'offline_pending';
    return 'synced';
  }, [effectiveOnline, isSyncing, syncQueue.length]);

  const tasksForSelectedDate: TaskWithCompletion[] = useMemo(
    () => getTasksForDate(tasks, completions, selectedDateKey),
    [tasks, completions, selectedDateKey],
  );

  const selectedDayProgress = useMemo(
    () => calculateDayProgress(tasks, completions, selectedDateKey),
    [tasks, completions, selectedDateKey],
  );

  const todayProgress = useMemo(
    () => calculateDayProgress(tasks, completions, todayDateKey),
    [tasks, completions, todayDateKey],
  );

  const history14Days = useMemo(
    () => calculateHistory(tasks, completions, todayDateKey, 14),
    [tasks, completions, todayDateKey],
  );

  const streaks = useMemo(
    () => calculateStreaks(tasks, completions, todayDateKey, 60, 60),
    [tasks, completions, todayDateKey],
  );

  const activeRecurringTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.is_recurring && !t.is_archived)
        .sort((a, b) => a.sort_order - b.sort_order),
    [tasks],
  );

  const addTask = useCallback(
    (draft: Partial<TaskInputDraft>): { ok: boolean; error?: string } => {
      const validation = validateTaskDraft(draft, selectedDateKey);
      if (!validation.ok || !validation.value) {
        return { ok: false, error: validation.error ?? 'Invalid task details.' };
      }

      const nowIso = new Date().toISOString();
      const maxOrder = tasksRef.current.reduce((max, t) => Math.max(max, t.sort_order), -1);
      const createdOnDate = validation.value.is_recurring
        ? selectedDateKey
        : validation.value.target_date ?? selectedDateKey;

      const ownerId = userId ?? LOCAL_PREVIEW_USER_ID;
      const newTask: Task = {
        id: generateId('task'),
        user_id: ownerId,
        title: validation.value.title,
        category: validation.value.category,
        priority: validation.value.priority,
        sort_order: maxOrder + 1,
        is_recurring: validation.value.is_recurring,
        target_date: validation.value.target_date,
        is_archived: false,
        archived_on_date: null,
        created_on_date: createdOnDate,
        created_at: nowIso,
        updated_at: nowIso,
      };

      setTasks((prev) => [...prev, newTask]);
      showNotice('Task added');

      if (userId && effectiveOnline) {
        setIsSyncing(true);
        void createTaskInFirestore(userId, newTask)
          .then(() => setIsSyncing(false))
          .catch(() => {
            queueMutation('task', 'upsert', newTask.id, newTask);
            setIsSyncing(false);
          });
      } else {
        queueMutation('task', 'upsert', newTask.id, newTask);
      }
      return { ok: true };
    },
    [effectiveOnline, queueMutation, selectedDateKey, showNotice, userId],
  );

  const updateTask = useCallback(
    (
      taskId: string,
      draft: Partial<TaskInputDraft>,
    ): { ok: boolean; error?: string } => {
      const validation = validateTaskDraft(draft, selectedDateKey);
      if (!validation.ok || !validation.value) {
        return { ok: false, error: validation.error ?? 'Invalid task details.' };
      }

      const nowIso = new Date().toISOString();
      let updatedRecord: Task | null = null;

      setTasks((prev) =>
        prev.map((task) => {
          if (task.id !== taskId) return task;
          updatedRecord = {
            ...task,
            title: validation.value!.title,
            category: validation.value!.category,
            priority: validation.value!.priority,
            is_recurring: validation.value!.is_recurring,
            target_date: validation.value!.target_date,
            updated_at: nowIso,
          };
          return updatedRecord;
        }),
      );

      if (updatedRecord) {
        const recordToPersist = updatedRecord as Task;
        showNotice('Task updated');
        if (userId && effectiveOnline) {
          setIsSyncing(true);
          void updateTaskFieldsInFirestore(userId, recordToPersist)
            .then(() => setIsSyncing(false))
            .catch(() => {
              queueMutation('task', 'upsert', taskId, recordToPersist);
              setIsSyncing(false);
            });
        } else {
          queueMutation('task', 'upsert', taskId, recordToPersist);
        }
      }
      return { ok: true };
    },
    [effectiveOnline, queueMutation, selectedDateKey, showNotice, userId],
  );

  const restoreTask = useCallback(
    (taskId: string) => {
      const targetTask = tasksRef.current.find((t) => t.id === taskId);
      if (!targetTask) return;
      const nowIso = new Date().toISOString();
      const restoredRecord: Task = {
        ...targetTask,
        is_archived: false,
        archived_on_date: null,
        updated_at: nowIso,
      };
      setTasks((prev) =>
        prev.map((task) => (task.id === taskId ? restoredRecord : task)),
      );
      showNotice('Task restored');

      if (userId && effectiveOnline) {
        setIsSyncing(true);
        void updateTaskFieldsInFirestore(userId, restoredRecord)
          .then(() => setIsSyncing(false))
          .catch(() => {
            queueMutation('task', 'upsert', taskId, restoredRecord);
            setIsSyncing(false);
          });
      } else {
        queueMutation('task', 'upsert', taskId, restoredRecord);
      }
    },
    [effectiveOnline, queueMutation, showNotice, userId],
  );

  const deleteTask = useCallback(
    (taskId: string) => {
      const nowIso = new Date().toISOString();
      const targetTask = tasksRef.current.find((t) => t.id === taskId);
      const archivedOnDate = targetTask
        ? selectedDateKey > targetTask.created_on_date
          ? selectedDateKey
          : targetTask.created_on_date
        : selectedDateKey;

      setTasks((prev) =>
        prev.map((task) => {
          if (task.id !== taskId) return task;
          return {
            ...task,
            is_archived: true,
            archived_on_date: archivedOnDate,
            updated_at: nowIso,
          };
        }),
      );

      showNotice(
        'Task removed. Past history is kept.',
        {
          label: 'Undo',
          onAction: () => restoreTask(taskId),
        },
        5000,
      );

      if (userId && effectiveOnline) {
        setIsSyncing(true);
        void archiveTaskInFirestore(userId, taskId, archivedOnDate, nowIso)
          .then(() => setIsSyncing(false))
          .catch(() => {
            queueMutation('task', 'archive', taskId, {
              id: taskId,
              is_archived: true,
              archived_on_date: archivedOnDate,
              updated_at: nowIso,
            });
            setIsSyncing(false);
          });
      } else {
        queueMutation('task', 'archive', taskId, {
          id: taskId,
          is_archived: true,
          archived_on_date: archivedOnDate,
          updated_at: nowIso,
        });
      }
    },
    [effectiveOnline, queueMutation, restoreTask, selectedDateKey, showNotice, userId],
  );

  const toggleTaskCompletion = useCallback(
    (taskId: string, dateKey: string = selectedDateKey) => {
      const nowIso = new Date().toISOString();
      const existing = completionsRef.current.find(
        (c) => c.task_id === taskId && c.completion_date === dateKey,
      );
      const existsAlready = Boolean(existing);
      const nextCompleted = existing ? !existing.is_completed : true;
      const nextRecord: DailyCompletion = {
        id: existing?.id ?? `cmp-${taskId}-${dateKey}`,
        task_id: taskId,
        user_id: userId ?? LOCAL_PREVIEW_USER_ID,
        completion_date: dateKey,
        is_completed: nextCompleted,
        completed_at: nextCompleted ? nowIso : null,
        updated_at: nowIso,
      };

      setCompletions((prev) => deduplicateCompletions([...prev, nextRecord]));

      if (userId && effectiveOnline) {
        setIsSyncing(true);
        void upsertCompletionInFirestore(userId, nextRecord, existsAlready)
          .then(() => setIsSyncing(false))
          .catch(() => {
            queueMutation('completion', 'upsert', nextRecord.id, nextRecord);
            setIsSyncing(false);
          });
      } else {
        queueMutation('completion', 'upsert', nextRecord.id, nextRecord);
      }
    },
    [effectiveOnline, queueMutation, selectedDateKey, userId],
  );

  const reorderTasks = useCallback(
    (sourceTaskId: string, targetTaskId: string) => {
      if (sourceTaskId === targetTaskId) return;

      const visibleIds = tasksForSelectedDate.map((t) => t.id);
      const fromIndex = visibleIds.indexOf(sourceTaskId);
      const toIndex = visibleIds.indexOf(targetTaskId);
      if (fromIndex === -1 || toIndex === -1) return;

      const reorderedIds = [...visibleIds];
      const [moved] = reorderedIds.splice(fromIndex, 1);
      reorderedIds.splice(toIndex, 0, moved);

      const orderMap = new Map<string, number>();
      reorderedIds.forEach((id, idx) => orderMap.set(id, idx));

      const nowIso = new Date().toISOString();
      const batchUpdates: Array<{ id: string; sort_order: number; updated_at: string }> = [];
      orderMap.forEach((sort_order, id) => {
        batchUpdates.push({ id, sort_order, updated_at: nowIso });
      });

      setTasks((prev) => {
        const next = prev.map((task) => {
          const newOrder = orderMap.get(task.id);
          if (newOrder === undefined) return task;
          return { ...task, sort_order: newOrder, updated_at: nowIso };
        });
        return next.sort((a, b) => a.sort_order - b.sort_order);
      });

      if (userId && effectiveOnline) {
        setIsSyncing(true);
        void reorderTasksInFirestore(userId, batchUpdates)
          .then(() => setIsSyncing(false))
          .catch(() => {
            queueMutation('task', 'upsert', sourceTaskId, { batchUpdates });
            setIsSyncing(false);
          });
      } else {
        queueMutation('task', 'upsert', sourceTaskId, { batchUpdates });
      }
    },
    [effectiveOnline, queueMutation, tasksForSelectedDate, userId],
  );

  const moveTaskStep = useCallback(
    (taskId: string, direction: 'up' | 'down') => {
      const idx = tasksForSelectedDate.findIndex((t) => t.id === taskId);
      if (idx === -1) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= tasksForSelectedDate.length) return;
      reorderTasks(taskId, tasksForSelectedDate[targetIdx].id);
    },
    [reorderTasks, tasksForSelectedDate],
  );

  const updatePreferences = useCallback((partial: Partial<UserPreferences>) => {
    const nowIso = new Date().toISOString();
    const nextOpacity =
      partial.widget_opacity !== undefined
        ? clampOpacity(partial.widget_opacity)
        : undefined;
    if (nextOpacity !== undefined && typeof document !== 'undefined') {
      document.documentElement.style.setProperty('--glass-opacity', String(nextOpacity));
    }
    setPreferences((prev) => ({
      ...prev,
      ...partial,
      widget_opacity: nextOpacity ?? prev.widget_opacity,
      blur_intensity:
        partial.blur_intensity !== undefined
          ? clampBlur(partial.blur_intensity)
          : prev.blur_intensity,
      updated_at: nowIso,
    }));
  }, []);

  const goToRelativeDay = useCallback((delta: number) => {
    setSelectedDateKey((prev) => shiftDateKey(prev, delta));
  }, []);

  const goToToday = useCallback(() => {
    setSelectedDateKey(todayDateKey);
  }, [todayDateKey]);

  const flushQueueLocally = useCallback(() => {
    if (!effectiveOnline) {
      showNotice('Offline — changes stay safely queued locally');
      return;
    }
    if (!userId) {
      showNotice('Sign in with Google to sync changes to Firebase');
      return;
    }
    setIsSyncing(true);
    void uploadLocalRecordsBatch(userId, tasksRef.current, completionsRef.current)
      .then(() => {
        setSyncQueue([]);
        setIsSyncing(false);
        showNotice('Synced with Firebase');
      })
      .catch(() => {
        setIsSyncing(false);
        showNotice('Sync failed — changes remain queued locally');
      });
  }, [effectiveOnline, showNotice, userId]);

  const exportJson = useCallback(() => {
    const bundle: ExportBundle = {
      schema_version: 1,
      exported_at: new Date().toISOString(),
      timezone: preferences.timezone,
      tasks,
      daily_completions: completions,
      preferences,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `daily-progress-backup-${todayDateKey}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showNotice('Exported JSON backup');
  }, [completions, preferences, showNotice, tasks, todayDateKey]);

  const exportCsv = useCallback(() => {
    const csv = exportHistoryToCsv(tasks, completions, todayDateKey, 30);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `daily-progress-history-${todayDateKey}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showNotice('Exported 30-day CSV history');
  }, [completions, showNotice, tasks, todayDateKey]);

  const clearAllTasks = useCallback(() => {
    clearAllLocalData();
    const systemTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    setTasks([]);
    setCompletions([]);
    setSyncQueue([]);
    setPreferences(createDefaultPreferences(systemTz));
    setSelectedDateKey(todayDateKey);
    showNotice('Cleared all local data from this browser');
  }, [showNotice, todayDateKey]);

  return {
    tasks,
    activeRecurringTasks,
    completions,
    preferences,
    syncQueue,
    syncStatus,
    effectiveOnline,
    simulateOffline,
    setSimulateOffline,
    lastSavedAt,
    todayDateKey,
    selectedDateKey,
    setSelectedDateKey,
    goToRelativeDay,
    goToToday,
    tasksForSelectedDate,
    selectedDayProgress,
    todayProgress,
    history14Days,
    streaks,
    toastMessage,
    toastAction,
    dismissToast,
    addTask,
    updateTask,
    deleteTask,
    restoreTask,
    toggleTaskCompletion,
    reorderTasks,
    moveTaskStep,
    updatePreferences,
    flushQueueLocally,
    exportJson,
    exportCsv,
    clearAllTasks,
  };
}
