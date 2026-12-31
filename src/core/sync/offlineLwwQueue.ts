/**
 * ============================================================================
 * GENERIC OFFLINE LWW QUEUE & CROSS-TAB STORAGE SYNCHRONIZATION (LAYER 1)
 * ============================================================================
 * 100% domain-agnostic primitives for:
 * - Last-Write-Wins (LWW) conflict resolution using real wall-clock timestamps
 * - Durable `localStorage`-backed offline mutation queues
 * - Native cross-tab synchronization via the browser `storage` event
 * - Lease-based cross-tab mutex locks so only one open tab replays queued writes
 */

export interface LwwMutationBase {
  id: string;
  entityKey: string;
  clientTimestamp: number;
}

export type LwwDecision = 'apply' | 'skip_stale' | 'skip_deleted';

export interface LwwConflictInput {
  /** Wall-clock Unix ms recorded when the offline mutation was created. */
  clientTimestamp: number;
  /** Whether the target document currently exists on the server. */
  remoteExists: boolean;
  /** Server document `updatedAt` in Unix ms, or `null` if unknown/missing. */
  remoteUpdatedAt: number | null;
  /**
   * When `true`, a missing remote document can be created (e.g. create/upsert).
   * When `false`, a missing remote document means another device already deleted
   * it, so the mutation should be skipped (`skip_deleted`).
   */
  allowCreateWhenMissing?: boolean;
}

const DEFAULT_MAX_QUEUE_ITEMS = 250;

/**
 * Evaluates Last-Write-Wins (LWW) conflict resolution for an offline mutation
 * against the latest remote document state fetched upon reconnection.
 *
 * - If the remote document does not exist:
 *   - `allowCreateWhenMissing: true`  -> `'apply'`
 *   - `allowCreateWhenMissing: false` -> `'skip_deleted'`
 * - If the remote document exists and its `updatedAt` is strictly newer than
 *   `clientTimestamp`, the remote edit wins (`'skip_stale'`).
 * - Otherwise (`clientTimestamp >= remoteUpdatedAt`), the offline mutation wins (`'apply'`).
 */
export function resolveLwwConflict({
  clientTimestamp,
  remoteExists,
  remoteUpdatedAt,
  allowCreateWhenMissing = false,
}: LwwConflictInput): LwwDecision {
  if (!remoteExists) {
    return allowCreateWhenMissing ? 'apply' : 'skip_deleted';
  }
  if (
    remoteUpdatedAt !== null &&
    Number.isFinite(remoteUpdatedAt) &&
    remoteUpdatedAt > clientTimestamp
  ) {
    return 'skip_stale';
  }
  return 'apply';
}

function isValidLwwMutation(value: unknown): value is LwwMutationBase {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<LwwMutationBase>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.entityKey === 'string' &&
    candidate.entityKey.length > 0 &&
    typeof candidate.clientTimestamp === 'number' &&
    Number.isFinite(candidate.clientTimestamp)
  );
}

/**
 * Reads and validates an LWW mutation queue from `localStorage`, ordered
 * chronologically by `clientTimestamp` ascending.
 */
export function readLwwQueue<T extends LwwMutationBase>(
  storageKey: string,
  storage?: Pick<Storage, 'getItem'> | null
): T[] {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return [];

  try {
    const raw = store.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed.filter(isValidLwwMutation) as T[]).sort(
      (a, b) => a.clientTimestamp - b.clientTimestamp
    );
  } catch {
    return [];
  }
}

/**
 * Persists an LWW mutation queue to `localStorage` (removing the key when empty),
 * automatically notifying every other open tab on the same origin via the native
 * `window` `'storage'` event.
 */
export function writeLwwQueue<T extends LwwMutationBase>(
  storageKey: string,
  queue: readonly T[],
  options?: {
    maxItems?: number;
    storage?: Pick<Storage, 'setItem' | 'removeItem'> | null;
  }
): T[] {
  const maxItems = options?.maxItems ?? DEFAULT_MAX_QUEUE_ITEMS;
  const normalized = [...queue]
    .filter(isValidLwwMutation)
    .sort((a, b) => a.clientTimestamp - b.clientTimestamp)
    .slice(-maxItems);

  const store = options?.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (store) {
    try {
      if (normalized.length === 0) {
        store.removeItem(storageKey);
      } else {
        store.setItem(storageKey, JSON.stringify(normalized));
      }
    } catch {
      // Ignore private-mode or quota errors
    }
  }

  return normalized;
}

/**
 * Appends (and optionally compacts) a new offline mutation into `localStorage`
 * and returns the resulting ordered queue.
 */
export function enqueueLwwMutation<T extends LwwMutationBase>(
  storageKey: string,
  mutation: T,
  compact?: (existing: T[], incoming: T) => T[],
  options?: {
    maxItems?: number;
    storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  }
): T[] {
  const existing = readLwwQueue<T>(storageKey, options?.storage);
  const next = compact ? compact(existing, mutation) : [...existing, mutation];
  return writeLwwQueue(storageKey, next, options);
}

/**
 * Removes a processed mutation ID from the persisted queue and returns the
 * remaining items.
 */
export function removeLwwMutation<T extends LwwMutationBase>(
  storageKey: string,
  mutationId: string,
  options?: {
    storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  }
): T[] {
  const existing = readLwwQueue<T>(storageKey, options?.storage);
  const remaining = existing.filter((item) => item.id !== mutationId);
  if (remaining.length === existing.length) return existing;
  return writeLwwQueue(storageKey, remaining, options);
}

/**
 * Clears all queued offline mutations for a given key.
 */
export function clearLwwQueue(
  storageKey: string,
  storage?: Pick<Storage, 'removeItem'> | null
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  try {
    store.removeItem(storageKey);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Subscribes to native cross-tab `window` `'storage'` events for one or more
 * `localStorage` keys (also triggers when `event.key === null`, i.e. storage clear).
 */
export function subscribeCrossTabStorage(
  keys: readonly string[],
  onChange: (changedKey: string | null) => void
): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }

  const keySet = new Set(keys);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || keySet.has(event.key)) {
      onChange(event.key);
    }
  };

  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener('storage', handleStorage);
  };
}

interface CrossTabLease {
  ownerId: string;
  expiresAt: number;
}

/**
 * Attempts to acquire a short-lived cross-tab lease lock in `localStorage` so
 * only one open tab replays the offline queue when connectivity returns.
 */
export function acquireCrossTabLock(
  lockKey: string,
  ownerId: string,
  ttlMs = 15_000,
  options?: {
    now?: number;
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  }
): boolean {
  const store = options?.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return true;

  const now = options?.now ?? Date.now();
  try {
    const raw = store.getItem(lockKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CrossTabLease>;
      if (
        typeof parsed.ownerId === 'string' &&
        typeof parsed.expiresAt === 'number' &&
        parsed.ownerId !== ownerId &&
        parsed.expiresAt > now
      ) {
        return false;
      }
    }

    const lease: CrossTabLease = { ownerId, expiresAt: now + ttlMs };
    store.setItem(lockKey, JSON.stringify(lease));

    // Read-after-write verification to reduce same-tick races across tabs
    const confirmRaw = store.getItem(lockKey);
    if (!confirmRaw) return false;
    const confirmed = JSON.parse(confirmRaw) as Partial<CrossTabLease>;
    return confirmed.ownerId === ownerId;
  } catch {
    return true;
  }
}

/**
 * Releases a cross-tab lease lock if it is still owned by `ownerId`.
 */
export function releaseCrossTabLock(
  lockKey: string,
  ownerId: string,
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;

  try {
    const raw = store.getItem(lockKey);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<CrossTabLease>;
    if (parsed.ownerId === ownerId) {
      store.removeItem(lockKey);
    }
  } catch {
    // Ignore storage errors
  }
}
