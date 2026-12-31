import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { DailyCompletion, Task } from '../../shared/models/types.ts';
import {
  ALLOWED_CATEGORIES,
  ALLOWED_PRIORITIES,
  isValidDateKey,
  MAX_TASK_TITLE_LENGTH,
  sanitizeTitle,
} from '../../shared/validation/taskValidation.ts';
import { db, handleFirestoreError, OperationType } from './firebaseClient.ts';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function assertValidId(id: string): string {
  if (!VALID_ID_REGEX.test(id)) {
    throw new Error('Invalid document identifier.');
  }
  return id;
}

function sanitizeTaskPayload(task: Task, uid: string): Task {
  const safeId = assertValidId(task.id);
  const safeTitle = sanitizeTitle(task.title).slice(0, MAX_TASK_TITLE_LENGTH);
  if (!safeTitle) {
    throw new Error('Task title cannot be empty.');
  }
  const category =
    task.category && ALLOWED_CATEGORIES.includes(task.category) ? task.category : null;
  const priority =
    task.priority && ALLOWED_PRIORITIES.includes(task.priority) ? task.priority : null;
  const createdOnDate = isValidDateKey(task.created_on_date)
    ? task.created_on_date
    : new Date().toISOString().slice(0, 10);
  const targetDate =
    !task.is_recurring && task.target_date && isValidDateKey(task.target_date)
      ? task.target_date
      : !task.is_recurring
        ? createdOnDate
        : null;
  const archivedOnDate =
    task.archived_on_date && isValidDateKey(task.archived_on_date)
      ? task.archived_on_date
      : null;

  return {
    id: safeId,
    user_id: assertValidId(uid),
    title: safeTitle,
    category,
    priority,
    sort_order: Math.max(-10000, Math.min(100000, Number(task.sort_order) || 0)),
    is_recurring: Boolean(task.is_recurring),
    target_date: targetDate,
    is_archived: Boolean(task.is_archived),
    archived_on_date: archivedOnDate,
    created_on_date: createdOnDate,
    created_at: task.created_at.slice(0, 40),
    updated_at: task.updated_at.slice(0, 40),
  };
}

function sanitizeCompletionPayload(cmp: DailyCompletion, uid: string): DailyCompletion {
  const safeId = assertValidId(cmp.id);
  const safeTaskId = assertValidId(cmp.task_id);
  if (!isValidDateKey(cmp.completion_date)) {
    throw new Error('Invalid completion date.');
  }

  return {
    id: safeId,
    task_id: safeTaskId,
    user_id: assertValidId(uid),
    completion_date: cmp.completion_date,
    is_completed: Boolean(cmp.is_completed),
    completed_at: cmp.is_completed && cmp.completed_at ? cmp.completed_at.slice(0, 40) : null,
    updated_at: cmp.updated_at.slice(0, 40),
  };
}

export function subscribeToUserTasks(
  uid: string,
  onData: (tasks: Task[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const path = `users/${uid}/tasks`;
  const q = query(
    collection(db, path),
    where('user_id', '==', uid),
    limit(200),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as Task);
      onData(items);
    },
    (error) => {
      onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeToUserCompletions(
  uid: string,
  onData: (completions: DailyCompletion[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const path = `users/${uid}/completions`;
  const q = query(
    collection(db, path),
    where('user_id', '==', uid),
    limit(500),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as DailyCompletion);
      onData(items);
    },
    (error) => {
      onError(error);
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function createTaskInFirestore(uid: string, task: Task): Promise<void> {
  const clean = sanitizeTaskPayload(task, uid);
  const path = `users/${uid}/tasks/${clean.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'tasks', clean.id), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTaskFieldsInFirestore(
  uid: string,
  task: Task,
): Promise<void> {
  const clean = sanitizeTaskPayload(task, uid);
  const path = `users/${uid}/tasks/${clean.id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'tasks', clean.id), {
      title: clean.title,
      category: clean.category,
      priority: clean.priority,
      sort_order: clean.sort_order,
      is_recurring: clean.is_recurring,
      target_date: clean.target_date,
      updated_at: clean.updated_at,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function archiveTaskInFirestore(
  uid: string,
  taskId: string,
  archivedOnDate: string,
  updatedAt: string,
): Promise<void> {
  const safeTaskId = assertValidId(taskId);
  const path = `users/${uid}/tasks/${safeTaskId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'tasks', safeTaskId), {
      is_archived: true,
      archived_on_date: archivedOnDate,
      updated_at: updatedAt.slice(0, 40),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertCompletionInFirestore(
  uid: string,
  completion: DailyCompletion,
  existsAlready: boolean,
): Promise<void> {
  const clean = sanitizeCompletionPayload(completion, uid);
  const path = `users/${uid}/completions/${clean.id}`;
  try {
    if (existsAlready) {
      await updateDoc(doc(db, 'users', uid, 'completions', clean.id), {
        is_completed: clean.is_completed,
        completed_at: clean.completed_at,
        updated_at: clean.updated_at,
      });
    } else {
      await setDoc(doc(db, 'users', uid, 'completions', clean.id), clean);
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existsAlready ? OperationType.UPDATE : OperationType.CREATE,
      path,
    );
  }
}

export async function reorderTasksInFirestore(
  uid: string,
  updates: Array<{ id: string; sort_order: number; updated_at: string }>,
): Promise<void> {
  if (updates.length === 0) return;
  const path = `users/${uid}/tasks`;
  try {
    const batch = writeBatch(db);
    for (const item of updates) {
      const safeId = assertValidId(item.id);
      batch.update(doc(db, 'users', uid, 'tasks', safeId), {
        sort_order: Math.max(-10000, Math.min(100000, item.sort_order)),
        updated_at: item.updated_at.slice(0, 40),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function uploadLocalRecordsBatch(
  uid: string,
  tasks: Task[],
  completions: DailyCompletion[],
): Promise<void> {
  if (tasks.length === 0 && completions.length === 0) return;
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    const validTaskIds = new Set<string>();
    for (const task of tasks) {
      const clean = sanitizeTaskPayload(task, uid);
      validTaskIds.add(clean.id);
      batch.set(doc(db, 'users', uid, 'tasks', clean.id), clean);
    }
    for (const cmp of completions) {
      if (!validTaskIds.has(cmp.task_id)) continue;
      const clean = sanitizeCompletionPayload(cmp, uid);
      batch.set(doc(db, 'users', uid, 'completions', clean.id), clean);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
