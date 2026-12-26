import { doc, serverTimestamp, Timestamp, type Firestore } from 'firebase/firestore';
import { isTransientFirestoreUnavailable, OperationType } from '../../../core/firebase/config';
import { commitChunkedBatches, type BatchWriteOp } from '../../../core/firebase/firestoreHelpers';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import type { CatalogProduct, ListEntry, ShoppingList } from '../types/shopping';
import { parseAndSanitizeBackupJson } from './backupService';

/**
 * Parses a validated shopping JSON backup and commits it to Firestore in two
 * referential-integrity stages:
 *   1. Lists & catalog products (parents)
 *   2. Active list entries (children)
 */
export async function importShoppingBackupToFirestore(params: {
  db: Firestore;
  uid: string;
  jsonText: string;
  existingLists: ShoppingList[];
  existingProducts: CatalogProduct[];
  existingEntries: ListEntry[];
}): Promise<{ ok: boolean; message: string }> {
  const { db, uid, jsonText, existingLists, existingProducts, existingEntries } = params;

  const parsed = parseAndSanitizeBackupJson({
    jsonText,
    uid,
    existingLists,
    existingProducts,
  });

  if (!parsed.ok) {
    return { ok: false, message: parsed.message };
  }

  const existingListIds = new Set(existingLists.map((l) => l.id));
  const existingProdIds = new Set(existingProducts.map((p) => p.id));
  const existingEntryIds = new Set(existingEntries.map((e) => e.id));

  const stage1Ops: BatchWriteOp[] = [];
  for (const l of parsed.lists) {
    if (existingListIds.has(l.id)) {
      stage1Ops.push((batch) =>
        batch.update(doc(db, SHOPPING_COLLECTIONS.LISTS, l.id), {
          name: l.name,
          color: l.color,
          order: l.order,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      stage1Ops.push((batch) =>
        batch.set(doc(db, SHOPPING_COLLECTIONS.LISTS, l.id), {
          id: l.id,
          ownerId: uid,
          name: l.name,
          color: l.color,
          order: l.order,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  for (const p of parsed.products) {
    if (existingProdIds.has(p.id)) {
      stage1Ops.push((batch) =>
        batch.update(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, p.id), {
          name: p.name,
          normalizedName: p.normalizedName,
          isFavorite: p.isFavorite,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      stage1Ops.push((batch) =>
        batch.set(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, p.id), {
          id: p.id,
          ownerId: uid,
          name: p.name,
          normalizedName: p.normalizedName,
          isFavorite: p.isFavorite,
          lastCheckedAt:
            p.lastCheckedAt !== null ? Timestamp.fromMillis(p.lastCheckedAt) : null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  const stage2Ops: BatchWriteOp[] = parsed.entries.map((e) =>
    existingEntryIds.has(e.id)
      ? (batch) =>
          batch.update(doc(db, SHOPPING_COLLECTIONS.ENTRIES, e.id), {
            quantity: e.quantity,
            comment: e.comment,
            updatedAt: serverTimestamp(),
          })
      : (batch) =>
          batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, e.id), {
            id: e.id,
            ownerId: uid,
            listId: e.listId,
            productId: e.productId,
            quantity: e.quantity,
            comment: e.comment,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
  );

  try {
    await commitChunkedBatches(db, stage1Ops, {
      operationType: OperationType.WRITE,
      path: SHOPPING_COLLECTIONS.PRODUCTS,
      awaitServerAck: true,
    });
    await commitChunkedBatches(db, stage2Ops, {
      operationType: OperationType.WRITE,
      path: SHOPPING_COLLECTIONS.ENTRIES,
      awaitServerAck: true,
    });
  } catch (err) {
    const transient = isTransientFirestoreUnavailable(err);
    return {
      ok: false,
      message: transient
        ? 'Se perdió la conexión con Firebase durante la importación. Inténtalo de nuevo.'
        : 'No se pudo completar la importación en Firebase.',
    };
  }

  return {
    ok: true,
    message: `Importados ${parsed.lists.length} ubicaciones, ${parsed.products.length} productos y ${parsed.entries.length} pendientes.`,
  };
}
