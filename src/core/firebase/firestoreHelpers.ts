import { Timestamp, writeBatch, type Firestore } from 'firebase/firestore';
import { handleFirestoreError, OperationType } from './config';
import { clampPastTimestampMillis, SAFE_CLOCK_SKEW_MS } from '../utils/timeHelpers';

export { clampPastTimestampMillis, SAFE_CLOCK_SKEW_MS };

export type BatchWriteOp = (batch: ReturnType<typeof writeBatch>) => void;
export type AsyncSyncErrorHandler = (
  error: unknown,
  operationType: OperationType,
  path: string
) => void;

const FIRESTORE_SAFE_BATCH_CHUNK = 350;

export function toMillis(value: unknown, fallback = 0): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'seconds' in value) {
    const secs = (value as { seconds: number }).seconds;
    return secs * 1000;
  }
  return fallback;
}

export function toNullableMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'seconds' in value) {
    return (value as { seconds: number }).seconds * 1000;
  }
  return null;
}

export function getFirestoreErrorCode(error: unknown): string {
  return (error as { code?: string } | null)?.code ?? '';
}

/**
 * Fires a Firestore mutation that immediately persists to IndexedDB local cache.
 *
 * - Online & fast (<450ms): awaits server ACK and surfaces errors immediately.
 * - Offline or delayed reconnection: resolves immediately so the UI stays
 *   instantaneous, while safely catching any delayed error when Firestore
 *   replays the IndexedDB queue upon reconnection (preventing unhandled promise
 *   rejections and forwarding a friendly notice via `onAsyncError`).
 */
export function commitFirestoreWrite(
  writePromise: Promise<void>,
  operationType: OperationType,
  path: string,
  onAsyncError?: AsyncSyncErrorHandler
): Promise<void> {
  let callerAlreadyContinued = false;

  const guarded = writePromise.catch((err) => {
    if (callerAlreadyContinued) {
      console.warn(
        `Firestore async sync error (${operationType} ${path}):`,
        err instanceof Error ? err.message : String(err)
      );
      onAsyncError?.(err, operationType, path);
      return;
    }
    handleFirestoreError(err, operationType, path);
  });

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    callerAlreadyContinued = true;
    void guarded;
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      callerAlreadyContinued = true;
      resolve();
    }, 450);

    guarded.then(
      () => {
        window.clearTimeout(timer);
        if (!callerAlreadyContinued) {
          resolve();
        }
      },
      (err) => {
        window.clearTimeout(timer);
        if (!callerAlreadyContinued) {
          reject(err);
        }
      }
    );
  });
}

/**
 * Commits an arbitrary number of Firestore batch mutations in safe chunks (<= 350 ops
 * per batch, well under Firestore's 500-op hard limit).
 */
export async function commitChunkedBatches(
  firestore: Firestore,
  writers: BatchWriteOp[],
  options?: {
    operationType?: OperationType;
    path?: string;
    awaitServerAck?: boolean;
    onAsyncError?: AsyncSyncErrorHandler;
  }
): Promise<void> {
  if (writers.length === 0) return;

  for (let i = 0; i < writers.length; i += FIRESTORE_SAFE_BATCH_CHUNK) {
    const batch = writeBatch(firestore);
    writers.slice(i, i + FIRESTORE_SAFE_BATCH_CHUNK).forEach((fn) => fn(batch));
    const commitPromise = batch.commit();

    if (options?.awaitServerAck) {
      await commitPromise;
    } else {
      await commitFirestoreWrite(
        commitPromise,
        options?.operationType ?? OperationType.WRITE,
        options?.path ?? 'batch',
        options?.onAsyncError
      );
    }
  }
}
