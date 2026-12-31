import {
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import type { ProdSyncSourceDb } from '../../../core/firebase/config';
import {
  clampPastTimestampMillis,
  toNullableMillis,
  type BatchWriteOp,
} from '../../../core/firebase/firestoreHelpers';
import {
  runProdToDevSync,
  type ProdToDevSyncResult,
} from '../../../core/services/genericProdToDevSync';
import { normalizeAccentPreset } from '../../../core/theme/accentThemes';
import { LEGACY_SETTINGS_COLLECTION, SHOPPING_COLLECTIONS } from '../config/collections';
import { FIELD_LIMITS } from '../types/shopping';
import {
  makeEntryId,
  makeSafeId,
  normalizeProductName,
  sanitizeComment,
  sanitizeHexColor,
  sanitizeName,
  sanitizeQuantity,
} from '../utils/normalize';
import {
  buildCompletePreferenceFields,
  sanitizeLastAddListIds,
  sanitizeLastView,
  sanitizeSortPrefs,
  type UserSettingsPreferenceFields,
} from '../utils/viewPrefs';

export type { ProdToDevSyncResult };

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

interface ShoppingSyncContext {
  listIdMap: Map<string, string>;
  productIdMap: Map<string, string>;
}

/**
 * Shopping domain adapter on top of the reusable `runProdToDevSync` engine:
 * Declares collection read order, referential-integrity delete order,
 * Stage 1 (lists + products) & Stage 2 (entries) sanitizers, and settings cleanup.
 */
export async function syncProductionToDevelopment(params: {
  uid: string;
  targetDb: Firestore;
  source: ProdSyncSourceDb;
}): Promise<ProdToDevSyncResult> {
  return runProdToDevSync<ShoppingSyncContext>({
    uid: params.uid,
    targetDb: params.targetDb,
    source: params.source,
    collectionsToRead: [
      SHOPPING_COLLECTIONS.LISTS,
      SHOPPING_COLLECTIONS.PRODUCTS,
      SHOPPING_COLLECTIONS.ENTRIES,
    ],
    // Delete entries first so child docs are wiped before parent lists/products
    deleteStages: [
      [SHOPPING_COLLECTIONS.ENTRIES],
      [SHOPPING_COLLECTIONS.PRODUCTS, SHOPPING_COLLECTIONS.LISTS],
    ],
    createContext: () => ({
      listIdMap: new Map(),
      productIdMap: new Map(),
    }),
    writeStages: [
      {
        name: 'catalogAndLists',
        buildOps: ({ uid, targetDb, sourceDocs, context }) => {
          const ops: BatchWriteOp[] = [];
          let listsCount = 0;
          let productsCount = 0;

          (sourceDocs[SHOPPING_COLLECTIONS.LISTS] ?? []).forEach((d, idx) => {
            const data = d.data() as DocumentData;
            const name = sanitizeName(String(data.name ?? ''), FIELD_LIMITS.LIST_NAME_MAX);
            if (!name || !normalizeProductName(name)) return;
            const color = sanitizeHexColor(String(data.color ?? '#059669'));
            const order =
              typeof data.order === 'number' && Number.isFinite(data.order)
                ? Math.max(0, Math.min(10000, Math.floor(data.order)))
                : idx;
            const targetId = SAFE_ID_PATTERN.test(d.id) ? d.id : makeSafeId('lst', uid);
            context.listIdMap.set(d.id, targetId);
            listsCount += 1;

            ops.push((batch) =>
              batch.set(doc(targetDb, SHOPPING_COLLECTIONS.LISTS, targetId), {
                id: targetId,
                ownerId: uid,
                name,
                color,
                order,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          });

          (sourceDocs[SHOPPING_COLLECTIONS.PRODUCTS] ?? []).forEach((d) => {
            const data = d.data() as DocumentData;
            const name = sanitizeName(String(data.name ?? ''), FIELD_LIMITS.PRODUCT_NAME_MAX);
            const norm = normalizeProductName(name);
            if (!name || !norm) return;
            const isFavorite = Boolean(data.isFavorite);
            const rawLastChecked = toNullableMillis(data.lastCheckedAt);
            const safeLastChecked =
              rawLastChecked !== null
                ? Timestamp.fromMillis(clampPastTimestampMillis(rawLastChecked))
                : null;
            const targetId = SAFE_ID_PATTERN.test(d.id) ? d.id : makeSafeId('prd', uid);
            context.productIdMap.set(d.id, targetId);
            productsCount += 1;

            ops.push((batch) =>
              batch.set(doc(targetDb, SHOPPING_COLLECTIONS.PRODUCTS, targetId), {
                id: targetId,
                ownerId: uid,
                name,
                normalizedName: norm,
                isFavorite,
                lastCheckedAt: safeLastChecked,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          });

          return {
            ops,
            count: listsCount + productsCount,
            subCounts: { lists: listsCount, products: productsCount },
          };
        },
      },
      {
        name: 'entries',
        buildOps: ({ uid, targetDb, sourceDocs, context }) => {
          const ops: BatchWriteOp[] = [];
          const queuedEntryIds = new Set<string>();
          let entriesCount = 0;

          (sourceDocs[SHOPPING_COLLECTIONS.ENTRIES] ?? []).forEach((d) => {
            const data = d.data() as DocumentData;
            const mappedListId = context.listIdMap.get(String(data.listId ?? ''));
            const mappedProdId = context.productIdMap.get(String(data.productId ?? ''));
            if (!mappedListId || !mappedProdId) return;

            const targetEntryId = makeEntryId(mappedListId, mappedProdId);
            if (queuedEntryIds.has(targetEntryId)) return;
            queuedEntryIds.add(targetEntryId);
            entriesCount += 1;

            ops.push((batch) =>
              batch.set(doc(targetDb, SHOPPING_COLLECTIONS.ENTRIES, targetEntryId), {
                id: targetEntryId,
                ownerId: uid,
                listId: mappedListId,
                productId: mappedProdId,
                quantity: sanitizeQuantity(String(data.quantity ?? '1')),
                comment: sanitizeComment(typeof data.comment === 'string' ? data.comment : ''),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          });

          return { ops, count: entriesCount };
        },
      },
    ],
    afterSync: async ({ uid, targetDb, source, context }) => {
      const validTargetListIds = new Set(context.listIdMap.values());
      const parsedProdPrefs: Partial<UserSettingsPreferenceFields> = {};
      try {
        // Read appCompras_config first; fall back to legacy appCompras_settings if prod has not migrated yet
        let prodSettingsSnap = await getDoc(doc(source.db, SHOPPING_COLLECTIONS.CONFIG, uid));
        if (!prodSettingsSnap.exists()) {
          prodSettingsSnap = await getDoc(doc(source.db, LEGACY_SETTINGS_COLLECTION, uid));
        }
        if (prodSettingsSnap.exists()) {
          const prodData = prodSettingsSnap.data() as DocumentData;

          const accentPreset = normalizeAccentPreset(prodData.accentPreset);
          if (accentPreset) {
            parsedProdPrefs.accentPreset = accentPreset;
          }

          if (prodData.sortPrefs && typeof prodData.sortPrefs === 'object') {
            const rawMap: Record<string, unknown> = {};
            for (const [key, val] of Object.entries(prodData.sortPrefs as Record<string, unknown>)) {
              if (key.startsWith('list:')) {
                const mappedId = context.listIdMap.get(key.slice(5));
                if (mappedId) {
                  rawMap[`list:${mappedId}`] = val;
                }
              } else {
                rawMap[key] = val;
              }
            }
            parsedProdPrefs.sortPrefs = sanitizeSortPrefs(rawMap, validTargetListIds);
          }

          if (Array.isArray(prodData.lastAddListIds)) {
            const mappedIds = prodData.lastAddListIds
              .map((id) => context.listIdMap.get(String(id)))
              .filter((id): id is string => Boolean(id));
            parsedProdPrefs.lastAddListIds = sanitizeLastAddListIds(mappedIds, validTargetListIds);
          }

          const parsedLastView = sanitizeLastView(prodData.lastView);
          if (parsedLastView) {
            if (parsedLastView.tab === 'list') {
              const mappedId = context.listIdMap.get(parsedLastView.listId);
              if (mappedId && validTargetListIds.has(mappedId)) {
                parsedProdPrefs.lastView = { tab: 'list', listId: mappedId };
              }
            } else {
              parsedProdPrefs.lastView = parsedLastView;
            }
          }
        }
      } catch {
        // Production config doc may not exist yet; fall back to compatible defaults
      }

      // Always populate all 4 standard fields so strict 8-field isValidSettings passes
      const completePrefs = buildCompletePreferenceFields({
        base: parsedProdPrefs,
        validListIds: validTargetListIds,
      });

      const configRef = doc(targetDb, SHOPPING_COLLECTIONS.CONFIG, uid);
      const devConfigSnap = await getDoc(configRef);
      if (devConfigSnap.exists()) {
        await updateDoc(configRef, {
          seededDefaults: true,
          ...completePrefs,
          defaultSort: deleteField(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(configRef, {
          ownerId: uid,
          seededDefaults: true,
          ...completePrefs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Remove any leftover legacy appCompras_settings document in development DB
      try {
        const legacyDevRef = doc(targetDb, LEGACY_SETTINGS_COLLECTION, uid);
        const legacyDevSnap = await getDoc(legacyDevRef);
        if (legacyDevSnap.exists()) {
          await deleteDoc(legacyDevRef);
        }
      } catch {
        // Ignore if legacy collection is already clean or inaccessible
      }
    },
    formatSummary: ({ counts, targetDbId, sourceDbId }) =>
      `Base ${targetDbId} limpiada y copiada desde ${sourceDbId}: ${counts.lists ?? 0} ubicaciones, ${counts.products ?? 0} productos y ${counts.entries ?? 0} pendientes.`,
  });
}
