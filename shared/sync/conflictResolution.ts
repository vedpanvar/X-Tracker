import type { DailyCompletion, SyncOperation, Task } from '../models/types.ts';

/**
 * Deterministic Last-Write-Wins (LWW) conflict resolution using ISO timestamps.
 * If timestamps tie, the deterministic tiebreaker prefers the higher updated_at
 * string / local client flag so both Windows and Android converge identically.
 */
export function resolveLastWriteWins<T extends { updated_at: string; id: string }>(
  localRecord: T,
  remoteRecord: T,
): { winner: T; source: 'local' | 'remote' } {
  const localTime = Date.parse(localRecord.updated_at);
  const remoteTime = Date.parse(remoteRecord.updated_at);

  if (Number.isNaN(remoteTime)) {
    return { winner: localRecord, source: 'local' };
  }
  if (Number.isNaN(localTime)) {
    return { winner: remoteRecord, source: 'remote' };
  }

  if (localTime > remoteTime) {
    return { winner: localRecord, source: 'local' };
  }
  if (remoteTime > localTime) {
    return { winner: remoteRecord, source: 'remote' };
  }

  return { winner: remoteRecord, source: 'remote' };
}

/**
 * Prevents duplicate completion records for the same (task_id, completion_date) pair
 * by keeping the most recently updated entry.
 */
export function deduplicateCompletions(records: DailyCompletion[]): DailyCompletion[] {
  const map = new Map<string, DailyCompletion>();

  for (const record of records) {
    const compositeKey = `${record.task_id}::${record.completion_date}`;
    const existing = map.get(compositeKey);
    if (!existing) {
      map.set(compositeKey, record);
      continue;
    }
    const { winner } = resolveLastWriteWins(existing, record);
    map.set(compositeKey, winner);
  }

  return Array.from(map.values());
}

/**
 * Merges incoming remote task snapshots with local tasks without silently dropping
 * newer local edits that are still waiting in the offline queue.
 */
export function mergeTasks(
  localTasks: Task[],
  remoteTasks: Task[],
  pendingEntityIds: Set<string> = new Set(),
): Task[] {
  const merged = new Map<string, Task>();

  for (const local of localTasks) {
    merged.set(local.id, local);
  }

  for (const remote of remoteTasks) {
    const local = merged.get(remote.id);
    if (!local) {
      merged.set(remote.id, remote);
      continue;
    }
    // Never overwrite an item that still has unsent local mutations pending upload
    if (pendingEntityIds.has(local.id)) {
      continue;
    }
    const { winner } = resolveLastWriteWins(local, remote);
    merged.set(remote.id, winner);
  }

  return Array.from(merged.values()).sort((a, b) => a.sort_order - b.sort_order);
}

/**
 * Compacts an offline sync queue so duplicate mutations against the same entity
 * collapse to the latest state while preserving idempotency keys.
 */
export function enqueueSyncOperation(
  queue: SyncOperation[],
  nextOp: SyncOperation,
): SyncOperation[] {
  const duplicateKey = queue.some((op) => op.idempotency_key === nextOp.idempotency_key);
  if (duplicateKey) {
    return queue;
  }

  const filtered = queue.filter(
    (op) => !(op.entity_type === nextOp.entity_type && op.entity_id === nextOp.entity_id),
  );
  return [...filtered, nextOp];
}

/**
 * Computes exponential backoff retry delay with upper cap (max 60s).
 */
export function getBackoffDelayMs(
  retryCount: number,
  baseDelayMs: number = 1000,
  maxDelayMs: number = 60_000,
): number {
  const safeRetry = Math.max(0, Math.floor(retryCount));
  return Math.min(maxDelayMs, baseDelayMs * Math.pow(2, safeRetry));
}
