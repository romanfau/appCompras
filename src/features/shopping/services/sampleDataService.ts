import { doc, serverTimestamp, Timestamp, writeBatch, type Firestore } from 'firebase/firestore';
import { isDevDatabase, OperationType } from '../../../core/firebase/config';
import { commitFirestoreWrite } from '../../../core/firebase/firestoreHelpers';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import type { CatalogProduct, ListEntry, ShoppingList } from '../types/shopping';
import {
  makeEntryId,
  makeSafeId,
  normalizeProductName,
  sanitizeComment,
  sanitizeQuantity,
} from '../utils/normalize';

interface SampleShoppingItem {
  name: string;
  quantity: string;
  comment?: string;
  listIds: string[];
  isFavorite: boolean;
  boughtAgoHours?: number;
}

/**
 * Dev-only sample dataset loader. Guarded by `isDevDatabase` so it can never
 * write sample items into production.
 */
export async function seedShoppingSampleData(params: {
  db: Firestore;
  uid: string;
  lists: readonly ShoppingList[];
  products: readonly CatalogProduct[];
  entries: readonly ListEntry[];
  onAsyncError: (error: unknown, op: OperationType, path: string) => void;
}): Promise<{ ok: boolean; reason?: 'not-dev' | 'no-lists' }> {
  if (!isDevDatabase) return { ok: false, reason: 'not-dev' };

  const { db, uid, lists, products, entries, onAsyncError } = params;
  const sanAgus = lists.find((l) => normalizeProductName(l.name) === 'sanagus') ?? lists[0];
  const sejas =
    lists.find((l) => normalizeProductName(l.name) === 'sejas') ?? lists[1] ?? lists[0];

  if (!sanAgus) {
    return { ok: false, reason: 'no-lists' };
  }

  const sampleItems: SampleShoppingItem[] = [
    {
      name: 'Leche entera',
      quantity: '2 litros',
      comment: '25% de descuento en la 2.ª unidad',
      listIds: [sanAgus.id],
      isFavorite: true,
    },
    { name: 'Pan de masa madre', quantity: '1', listIds: [sanAgus.id], isFavorite: true },
    { name: 'Huevos camperos', quantity: '12', listIds: [sanAgus.id, sejas.id], isFavorite: true },
    { name: 'Tomates de rama', quantity: '1 kg', listIds: [sejas.id], isFavorite: false },
    {
      name: 'Aceite de oliva virgen extra',
      quantity: '1',
      comment: 'Oferta válida hasta final de mes',
      listIds: [sejas.id],
      isFavorite: true,
    },
    { name: 'Carne picada mixta', quantity: '500 g', listIds: [sanAgus.id], isFavorite: false },
    { name: 'Yogur natural', quantity: '4', listIds: [sejas.id], isFavorite: true },
    { name: 'Café en grano', quantity: '1', listIds: [], isFavorite: true, boughtAgoHours: 3 },
    { name: 'Detergente lavadora', quantity: '1', listIds: [], isFavorite: false, boughtAgoHours: 18 },
    { name: 'Plátanos de Canarias', quantity: '1 kg', listIds: [], isFavorite: true, boughtAgoHours: 48 },
  ];

  const now = Date.now();
  const batch = writeBatch(db);
  const existingNormMap = new Map(products.map((p) => [p.normalizedName, p]));
  const existingEntrySet = new Set(entries.map((e) => e.id));

  for (const item of sampleItems) {
    const norm = normalizeProductName(item.name);
    let productId = existingNormMap.get(norm)?.id;
    if (!productId) {
      productId = makeSafeId('prd', uid);
      const checkedMs = item.boughtAgoHours ? now - item.boughtAgoHours * 3600 * 1000 : null;
      batch.set(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, productId), {
        id: productId,
        ownerId: uid,
        name: item.name,
        normalizedName: norm,
        isFavorite: item.isFavorite,
        lastCheckedAt: checkedMs ? Timestamp.fromMillis(checkedMs) : null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const lid of Array.from(new Set(item.listIds))) {
      const entryId = makeEntryId(lid, productId);
      if (!existingEntrySet.has(entryId)) {
        batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, entryId), {
          id: entryId,
          ownerId: uid,
          listId: lid,
          productId,
          quantity: sanitizeQuantity(item.quantity),
          comment: sanitizeComment(item.comment),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  await commitFirestoreWrite(
    batch.commit(),
    OperationType.WRITE,
    SHOPPING_COLLECTIONS.PRODUCTS,
    onAsyncError
  );

  return { ok: true };
}
