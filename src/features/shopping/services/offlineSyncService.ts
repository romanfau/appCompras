import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase/firestore';
import {
  isTransientFirestoreUnavailable,
  OperationType,
} from '../../../core/firebase/config';
import {
  clampPastTimestampMillis,
  commitChunkedBatches,
  getFirestoreErrorCode,
  toMillis,
  type BatchWriteOp,
} from '../../../core/firebase/firestoreHelpers';
import {
  acquireCrossTabLock,
  readLwwQueue,
  releaseCrossTabLock,
  removeLwwMutation,
  resolveLwwConflict,
} from '../../../core/sync/offlineLwwQueue';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import type { ListEntry, ShoppingList } from '../types/shopping';
import { planEntryLocationsUpdate } from '../utils/entryLocations';
import { makeEntryId, sanitizeComment, sanitizeQuantity } from '../utils/normalize';
import type { ShoppingOfflineMutation } from '../utils/offlineQueue';

export interface OfflineFlushSummary {
  acquiredLock: boolean;
  applied: number;
  skippedStale: number;
  skippedDeleted: number;
  abortedOffline: boolean;
}

type MutationReplayOutcome = 'applied' | 'skipped_stale' | 'skipped_deleted';

function isNetworkAbortError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (isTransientFirestoreUnavailable(error)) return true;
  const code = getFirestoreErrorCode(error);
  return code === 'unavailable' || code === 'deadline-exceeded';
}

function getRemoteUpdatedAt(snap: DocumentSnapshot<DocumentData>): number | null {
  if (!snap.exists()) return null;
  const data = snap.data();
  const updatedAt = toMillis(data.updatedAt, 0);
  if (updatedAt > 0) return updatedAt;
  const createdAt = toMillis(data.createdAt, 0);
  return createdAt > 0 ? createdAt : null;
}

async function replaySingleMutation(
  db: Firestore,
  uid: string,
  mut: ShoppingOfflineMutation
): Promise<MutationReplayOutcome> {
  switch (mut.type) {
    case 'create_list': {
      const listRef = doc(db, SHOPPING_COLLECTIONS.LISTS, mut.listId);
      const snap = await getDocFromServer(listRef);
      const decision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: snap.exists(),
        remoteUpdatedAt: getRemoteUpdatedAt(snap),
        allowCreateWhenMissing: true,
      });
      if (decision === 'skip_stale') return 'skipped_stale';
      if (decision === 'skip_deleted') return 'skipped_deleted';

      const batch = writeBatch(db);
      if (snap.exists()) {
        batch.update(listRef, {
          name: mut.name,
          color: mut.color,
          order: Math.floor(mut.order),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(listRef, {
          id: mut.listId,
          ownerId: uid,
          name: mut.name,
          color: mut.color,
          order: Math.floor(mut.order),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return 'applied';
    }

    case 'update_list': {
      const listRef = doc(db, SHOPPING_COLLECTIONS.LISTS, mut.listId);
      const snap = await getDocFromServer(listRef);
      const decision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: snap.exists(),
        remoteUpdatedAt: getRemoteUpdatedAt(snap),
      });
      if (decision === 'skip_stale') return 'skipped_stale';
      if (decision === 'skip_deleted') return 'skipped_deleted';

      const batch = writeBatch(db);
      batch.update(listRef, {
        name: mut.name,
        color: mut.color,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return 'applied';
    }

    case 'reorder_lists': {
      const batch = writeBatch(db);
      let appliedCount = 0;
      let staleCount = 0;

      for (const item of mut.orders) {
        const listRef = doc(db, SHOPPING_COLLECTIONS.LISTS, item.listId);
        const snap = await getDocFromServer(listRef);
        const decision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: snap.exists(),
          remoteUpdatedAt: getRemoteUpdatedAt(snap),
        });
        if (decision === 'apply') {
          batch.update(listRef, {
            order: Math.floor(item.order),
            updatedAt: serverTimestamp(),
          });
          appliedCount += 1;
        } else if (decision === 'skip_stale') {
          staleCount += 1;
        }
      }

      if (appliedCount > 0) {
        await batch.commit();
        return 'applied';
      }
      return staleCount > 0 ? 'skipped_stale' : 'skipped_deleted';
    }

    case 'delete_list': {
      const listRef = doc(db, SHOPPING_COLLECTIONS.LISTS, mut.listId);
      const snap = await getDocFromServer(listRef);
      const decision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: snap.exists(),
        remoteUpdatedAt: getRemoteUpdatedAt(snap),
      });
      if (decision === 'skip_stale') return 'skipped_stale';
      if (decision === 'skip_deleted') return 'skipped_deleted';

      const entriesSnap = await getDocsFromServer(
        query(collection(db, SHOPPING_COLLECTIONS.ENTRIES), where('ownerId', '==', uid))
      );
      const ops: BatchWriteOp[] = [];
      entriesSnap.docs.forEach((entryDoc) => {
        if (entryDoc.data().listId === mut.listId) {
          ops.push((batch) => batch.delete(entryDoc.ref));
        }
      });
      ops.push((batch) => batch.delete(listRef));

      await commitChunkedBatches(db, ops, {
        operationType: OperationType.DELETE,
        path: `${SHOPPING_COLLECTIONS.LISTS}/${mut.listId}`,
        awaitServerAck: true,
      });
      return 'applied';
    }

    case 'add_product_entries': {
      const [productsSnap, listsSnap, entriesSnap] = await Promise.all([
        getDocsFromServer(
          query(collection(db, SHOPPING_COLLECTIONS.PRODUCTS), where('ownerId', '==', uid))
        ),
        getDocsFromServer(
          query(collection(db, SHOPPING_COLLECTIONS.LISTS), where('ownerId', '==', uid))
        ),
        getDocsFromServer(
          query(collection(db, SHOPPING_COLLECTIONS.ENTRIES), where('ownerId', '==', uid))
        ),
      ]);

      const validListIds = new Set(listsSnap.docs.map((d) => d.id));
      const existingProductDoc =
        productsSnap.docs.find((d) => d.id === mut.productId) ??
        productsSnap.docs.find((d) => d.data().normalizedName === mut.normalizedName);

      if (!existingProductDoc && !mut.createProductIfMissing) {
        return 'skipped_deleted';
      }

      const resolvedProductId = existingProductDoc ? existingProductDoc.id : mut.productId;
      const existingEntriesById = new Map(entriesSnap.docs.map((d) => [d.id, d]));

      const batch = writeBatch(db);
      let hasWrites = false;
      let hadStale = false;

      if (!existingProductDoc) {
        batch.set(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, resolvedProductId), {
          id: resolvedProductId,
          ownerId: uid,
          name: mut.productName,
          normalizedName: mut.normalizedName,
          isFavorite: Boolean(mut.isFavorite),
          lastCheckedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      } else if (
        mut.isFavorite !== undefined &&
        mut.isFavorite !== Boolean(existingProductDoc.data().isFavorite)
      ) {
        const decision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: true,
          remoteUpdatedAt: getRemoteUpdatedAt(existingProductDoc),
        });
        if (decision === 'apply') {
          batch.update(existingProductDoc.ref, {
            isFavorite: mut.isFavorite,
            updatedAt: serverTimestamp(),
          });
          hasWrites = true;
        } else {
          hadStale = true;
        }
      }

      for (const listId of mut.listIds) {
        if (!validListIds.has(listId)) continue;
        const entryId = makeEntryId(listId, resolvedProductId);
        if (existingEntriesById.has(entryId)) {
          // Never overwrite an already-present entry's independent quantity/comment on Add
          continue;
        }
        batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, entryId), {
          id: entryId,
          ownerId: uid,
          listId,
          productId: resolvedProductId,
          quantity: mut.quantity,
          comment: mut.comment,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      if (hasWrites) {
        await batch.commit();
        return 'applied';
      }
      return hadStale ? 'skipped_stale' : 'skipped_deleted';
    }

    case 'check_off_entry': {
      const entryRef = doc(db, SHOPPING_COLLECTIONS.ENTRIES, mut.entryId);
      const productRef = doc(db, SHOPPING_COLLECTIONS.PRODUCTS, mut.productId);
      const [entrySnap, productSnap] = await Promise.all([
        getDocFromServer(entryRef),
        getDocFromServer(productRef),
      ]);

      const entryDecision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: entrySnap.exists(),
        remoteUpdatedAt: getRemoteUpdatedAt(entrySnap),
      });
      if (entryDecision === 'skip_stale') return 'skipped_stale';
      if (entryDecision === 'skip_deleted') return 'skipped_deleted';

      const batch = writeBatch(db);
      batch.delete(entryRef);

      if (
        productSnap.exists() &&
        resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: true,
          remoteUpdatedAt: getRemoteUpdatedAt(productSnap),
        }) === 'apply'
      ) {
        batch.update(productRef, {
          lastCheckedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      return 'applied';
    }

    case 'undo_check_off': {
      const listRef = doc(db, SHOPPING_COLLECTIONS.LISTS, mut.entry.listId);
      const productRef = doc(db, SHOPPING_COLLECTIONS.PRODUCTS, mut.entry.productId);
      const entryRef = doc(db, SHOPPING_COLLECTIONS.ENTRIES, mut.entry.id);

      const [listSnap, productSnap, entrySnap] = await Promise.all([
        getDocFromServer(listRef),
        getDocFromServer(productRef),
        getDocFromServer(entryRef),
      ]);

      if (!listSnap.exists() || !productSnap.exists()) {
        return 'skipped_deleted';
      }

      const entryDecision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: entrySnap.exists(),
        remoteUpdatedAt: getRemoteUpdatedAt(entrySnap),
        allowCreateWhenMissing: true,
      });
      if (entryDecision === 'skip_stale') return 'skipped_stale';

      const batch = writeBatch(db);
      if (entrySnap.exists()) {
        batch.update(entryRef, {
          quantity: sanitizeQuantity(mut.entry.quantity),
          comment: sanitizeComment(mut.entry.comment),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(entryRef, {
          id: mut.entry.id,
          ownerId: uid,
          listId: mut.entry.listId,
          productId: mut.entry.productId,
          quantity: sanitizeQuantity(mut.entry.quantity),
          comment: sanitizeComment(mut.entry.comment),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (
        resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: true,
          remoteUpdatedAt: getRemoteUpdatedAt(productSnap),
        }) === 'apply'
      ) {
        batch.update(productRef, {
          lastCheckedAt:
            mut.previousLastCheckedAt !== null
              ? Timestamp.fromMillis(clampPastTimestampMillis(mut.previousLastCheckedAt))
              : null,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      return 'applied';
    }

    case 'update_entry_locations': {
      const [listsSnap, productSnap, entriesSnap] = await Promise.all([
        getDocsFromServer(
          query(collection(db, SHOPPING_COLLECTIONS.LISTS), where('ownerId', '==', uid))
        ),
        getDocFromServer(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, mut.productId)),
        getDocsFromServer(
          query(collection(db, SHOPPING_COLLECTIONS.ENTRIES), where('ownerId', '==', uid))
        ),
      ]);

      if (!productSnap.exists()) return 'skipped_deleted';

      const serverLists: ShoppingList[] = listsSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          name: String(data.name ?? ''),
          color: String(data.color ?? '#059669'),
          order: typeof data.order === 'number' ? data.order : 0,
          createdAt: toMillis(data.createdAt, 0),
          updatedAt: toMillis(data.updatedAt, 0),
        };
      });

      const entrySnapMap = new Map(entriesSnap.docs.map((d) => [d.id, d]));
      const sourceSnap = entrySnapMap.get(mut.entryId);
      const sourceDecision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: Boolean(sourceSnap),
        remoteUpdatedAt: sourceSnap ? getRemoteUpdatedAt(sourceSnap) : null,
      });
      if (sourceDecision === 'skip_stale') return 'skipped_stale';
      if (sourceDecision === 'skip_deleted' || !sourceSnap) return 'skipped_deleted';

      const productEntries: ListEntry[] = entriesSnap.docs
        .filter((d) => d.data().productId === mut.productId)
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            listId: String(data.listId ?? ''),
            productId: String(data.productId ?? ''),
            quantity: String(data.quantity ?? ''),
            comment: String(data.comment ?? ''),
            createdAt: toMillis(data.createdAt, 0),
            updatedAt: toMillis(data.updatedAt, 0),
          };
        });

      const sourceEntry = productEntries.find((e) => e.id === mut.entryId);
      if (!sourceEntry) return 'skipped_deleted';

      const plan = planEntryLocationsUpdate({
        sourceEntry,
        productEntries,
        lists: serverLists,
        targetListIds: mut.targetListIds,
        rawQuantity: mut.quantity,
        rawComment: mut.comment,
      });
      if (!plan.valid || !plan.hasWrites) return 'skipped_deleted';

      const batch = writeBatch(db);
      let hasWrites = false;
      let hadStale = false;

      for (const del of plan.toDelete) {
        const snap = entrySnapMap.get(del.entryId);
        const decision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: Boolean(snap),
          remoteUpdatedAt: snap ? getRemoteUpdatedAt(snap) : null,
        });
        if (decision === 'apply' && snap) {
          batch.delete(snap.ref);
          hasWrites = true;
        } else if (decision === 'skip_stale') {
          hadStale = true;
        }
      }

      for (const upd of plan.toUpdate) {
        const snap = entrySnapMap.get(upd.entryId);
        const decision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: Boolean(snap),
          remoteUpdatedAt: snap ? getRemoteUpdatedAt(snap) : null,
        });
        if (decision === 'apply' && snap) {
          batch.update(snap.ref, {
            quantity: upd.quantity,
            comment: upd.comment,
            updatedAt: serverTimestamp(),
          });
          hasWrites = true;
        } else if (decision === 'skip_stale') {
          hadStale = true;
        }
      }

      for (const crt of plan.toCreate) {
        const snap = entrySnapMap.get(crt.entryId);
        const decision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: Boolean(snap),
          remoteUpdatedAt: snap ? getRemoteUpdatedAt(snap) : null,
          allowCreateWhenMissing: true,
        });
        if (decision === 'apply') {
          if (snap) {
            batch.update(snap.ref, {
              quantity: crt.quantity,
              comment: crt.comment,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, crt.entryId), {
              id: crt.entryId,
              ownerId: uid,
              listId: crt.listId,
              productId: sourceEntry.productId,
              quantity: crt.quantity,
              comment: crt.comment,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          hasWrites = true;
        } else if (decision === 'skip_stale') {
          hadStale = true;
        }
      }

      if (hasWrites) {
        await batch.commit();
        return 'applied';
      }
      return hadStale ? 'skipped_stale' : 'skipped_deleted';
    }

    case 'toggle_favorite': {
      const productRef = doc(db, SHOPPING_COLLECTIONS.PRODUCTS, mut.productId);
      const snap = await getDocFromServer(productRef);
      const decision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: snap.exists(),
        remoteUpdatedAt: getRemoteUpdatedAt(snap),
      });
      if (decision === 'skip_stale') return 'skipped_stale';
      if (decision === 'skip_deleted') return 'skipped_deleted';

      const batch = writeBatch(db);
      batch.update(productRef, {
        isFavorite: mut.isFavorite,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return 'applied';
    }

    case 'rename_product': {
      const productRef = doc(db, SHOPPING_COLLECTIONS.PRODUCTS, mut.productId);
      const snap = await getDocFromServer(productRef);
      const decision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: snap.exists(),
        remoteUpdatedAt: getRemoteUpdatedAt(snap),
      });
      if (decision === 'skip_stale') return 'skipped_stale';
      if (decision === 'skip_deleted') return 'skipped_deleted';

      const batch = writeBatch(db);
      batch.update(productRef, {
        name: mut.name,
        normalizedName: mut.normalizedName,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return 'applied';
    }

    case 'delete_product': {
      const productRef = doc(db, SHOPPING_COLLECTIONS.PRODUCTS, mut.productId);
      const snap = await getDocFromServer(productRef);
      const decision = resolveLwwConflict({
        clientTimestamp: mut.clientTimestamp,
        remoteExists: snap.exists(),
        remoteUpdatedAt: getRemoteUpdatedAt(snap),
      });
      if (decision === 'skip_stale') return 'skipped_stale';
      if (decision === 'skip_deleted') return 'skipped_deleted';

      const entriesSnap = await getDocsFromServer(
        query(collection(db, SHOPPING_COLLECTIONS.ENTRIES), where('ownerId', '==', uid))
      );
      const ops: BatchWriteOp[] = [];
      entriesSnap.docs.forEach((entryDoc) => {
        if (entryDoc.data().productId === mut.productId) {
          ops.push((batch) => batch.delete(entryDoc.ref));
        }
      });
      ops.push((batch) => batch.delete(productRef));

      await commitChunkedBatches(db, ops, {
        operationType: OperationType.DELETE,
        path: `${SHOPPING_COLLECTIONS.PRODUCTS}/${mut.productId}`,
        awaitServerAck: true,
      });
      return 'applied';
    }
  }
}

/**
 * Replays all queued offline shopping mutations against Firestore using
 * Last-Write-Wins (LWW) conflict resolution against fresh server timestamps.
 *
 * Acquires a cross-tab lease lock so only one open browser tab flushes the
 * queue at a time; each resolved mutation is removed from `localStorage`
 * immediately so other tabs update in real time and interrupted reconnects
 * never double-replay.
 */
export async function flushShoppingOfflineQueue(params: {
  db: Firestore;
  uid: string;
  storageKey: string;
  lockKey: string;
  ownerId: string;
  onQueueChanged?: (remaining: ShoppingOfflineMutation[]) => void;
}): Promise<OfflineFlushSummary> {
  const { db, uid, storageKey, lockKey, ownerId, onQueueChanged } = params;
  const initialQueue = readLwwQueue<ShoppingOfflineMutation>(storageKey);
  if (initialQueue.length === 0) {
    return {
      acquiredLock: false,
      applied: 0,
      skippedStale: 0,
      skippedDeleted: 0,
      abortedOffline: false,
    };
  }

  if (!acquireCrossTabLock(lockKey, ownerId)) {
    return {
      acquiredLock: false,
      applied: 0,
      skippedStale: 0,
      skippedDeleted: 0,
      abortedOffline: false,
    };
  }

  let applied = 0;
  let skippedStale = 0;
  let skippedDeleted = 0;
  let abortedOffline = false;

  try {
    // Re-read inside the lock to ensure freshest state across tabs
    const queue = readLwwQueue<ShoppingOfflineMutation>(storageKey);
    for (const mut of queue) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        abortedOffline = true;
        break;
      }

      try {
        const outcome = await replaySingleMutation(db, uid, mut);
        if (outcome === 'applied') applied += 1;
        else if (outcome === 'skipped_stale') skippedStale += 1;
        else skippedDeleted += 1;

        const remaining = removeLwwMutation<ShoppingOfflineMutation>(storageKey, mut.id);
        onQueueChanged?.(remaining);
      } catch (err) {
        if (isNetworkAbortError(err)) {
          abortedOffline = true;
          break;
        }
        // Permanent mismatch (e.g., entity deleted concurrently or rule mismatch):
        // drop this mutation so subsequent valid offline changes still sync cleanly.
        console.warn(
          `Offline LWW mutation "${mut.type}" skipped after permanent server rejection:`,
          err instanceof Error ? err.message : String(err)
        );
        skippedDeleted += 1;
        const remaining = removeLwwMutation<ShoppingOfflineMutation>(storageKey, mut.id);
        onQueueChanged?.(remaining);
      }
    }
  } finally {
    releaseCrossTabLock(lockKey, ownerId);
  }

  return {
    acquiredLock: true,
    applied,
    skippedStale,
    skippedDeleted,
    abortedOffline,
  };
}
