import { APP_CONFIG } from '../../../core/config/appConfig';
import {
  resolveLwwConflict,
  type LwwMutationBase,
} from '../../../core/sync/offlineLwwQueue';
import type { CatalogProduct, ListEntry, ShoppingList } from '../types/shopping';
import { planEntryLocationsUpdate } from './entryLocations';
import { makeEntryId } from './normalize';

export type ShoppingOfflineMutation =
  | (LwwMutationBase & {
      type: 'create_list';
      listId: string;
      name: string;
      color: string;
      order: number;
    })
  | (LwwMutationBase & {
      type: 'update_list';
      listId: string;
      name: string;
      color: string;
    })
  | (LwwMutationBase & {
      type: 'reorder_lists';
      orders: Array<{ listId: string; order: number }>;
    })
  | (LwwMutationBase & {
      type: 'delete_list';
      listId: string;
    })
  | (LwwMutationBase & {
      type: 'add_product_entries';
      productId: string;
      productName: string;
      normalizedName: string;
      isFavorite?: boolean;
      createProductIfMissing: boolean;
      listIds: string[];
      quantity: string;
      comment: string;
    })
  | (LwwMutationBase & {
      type: 'check_off_entry';
      entryId: string;
      listId: string;
      productId: string;
    })
  | (LwwMutationBase & {
      type: 'undo_check_off';
      entry: ListEntry;
      previousLastCheckedAt: number | null;
    })
  | (LwwMutationBase & {
      type: 'update_entry_locations';
      entryId: string;
      productId: string;
      sourceListId: string;
      targetListIds: string[];
      quantity: string;
      comment: string;
    })
  | (LwwMutationBase & {
      type: 'toggle_favorite';
      productId: string;
      isFavorite: boolean;
    })
  | (LwwMutationBase & {
      type: 'rename_product';
      productId: string;
      name: string;
      normalizedName: string;
    })
  | (LwwMutationBase & {
      type: 'delete_product';
      productId: string;
    });

export interface ShoppingStateSnapshot {
  lists: ShoppingList[];
  products: CatalogProduct[];
  entries: ListEntry[];
}

export function buildOfflineQueueStorageKey(databaseId: string, uid: string): string {
  return `${APP_CONFIG.storagePrefix}offline_lww_queue_v1_${databaseId}_${uid}`;
}

export function buildOfflineQueueLockKey(databaseId: string, uid: string): string {
  return `${APP_CONFIG.storagePrefix}offline_lww_lock_v1_${databaseId}_${uid}`;
}

export function createOfflineMutationId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `mut_${Date.now().toString(36)}_${rand}`;
}

/**
 * Compacts redundant offline mutations before persisting them to `localStorage`:
 * - Coalesces consecutive edits to the same entity (`toggle_favorite`,
 *   `rename_product`, `update_list`, `reorder_lists`).
 * - Drops superseded pending mutations when an entity is deleted offline.
 * - Cancels out superseded `check_off_entry` / `undo_check_off` pairs on the same entry.
 */
export function compactShoppingQueue(
  existing: ShoppingOfflineMutation[],
  incoming: ShoppingOfflineMutation
): ShoppingOfflineMutation[] {
  let next = [...existing];

  switch (incoming.type) {
    case 'toggle_favorite':
      next = next.filter(
        (m) => !(m.type === 'toggle_favorite' && m.productId === incoming.productId)
      );
      break;

    case 'rename_product':
      next = next.filter(
        (m) => !(m.type === 'rename_product' && m.productId === incoming.productId)
      );
      break;

    case 'delete_product':
      next = next.filter((m) => {
        if (m.type === 'delete_product' && m.productId === incoming.productId) return false;
        if (m.type === 'toggle_favorite' && m.productId === incoming.productId) return false;
        if (m.type === 'rename_product' && m.productId === incoming.productId) return false;
        if (m.type === 'add_product_entries' && m.productId === incoming.productId) return false;
        if (m.type === 'check_off_entry' && m.productId === incoming.productId) return false;
        if (m.type === 'undo_check_off' && m.entry.productId === incoming.productId) return false;
        if (m.type === 'update_entry_locations' && m.productId === incoming.productId) return false;
        return true;
      });
      break;

    case 'update_list':
      next = next.filter((m) => !(m.type === 'update_list' && m.listId === incoming.listId));
      break;

    case 'reorder_lists':
      next = next.filter((m) => m.type !== 'reorder_lists');
      break;

    case 'delete_list':
      next = next
        .filter((m) => {
          if (
            (m.type === 'create_list' || m.type === 'update_list' || m.type === 'delete_list') &&
            m.listId === incoming.listId
          ) {
            return false;
          }
          if (m.type === 'check_off_entry' && m.listId === incoming.listId) return false;
          if (m.type === 'undo_check_off' && m.entry.listId === incoming.listId) return false;
          return true;
        })
        .map((m) => {
          if (m.type === 'add_product_entries' && m.listIds.includes(incoming.listId)) {
            return {
              ...m,
              listIds: m.listIds.filter((id) => id !== incoming.listId),
            };
          }
          if (m.type === 'reorder_lists') {
            return {
              ...m,
              orders: m.orders.filter((item) => item.listId !== incoming.listId),
            };
          }
          return m;
        })
        .filter((m) => !(m.type === 'add_product_entries' && m.listIds.length === 0));
      break;

    case 'check_off_entry':
      next = next.filter(
        (m) =>
          !(
            (m.type === 'check_off_entry' && m.entryId === incoming.entryId) ||
            (m.type === 'undo_check_off' && m.entry.id === incoming.entryId)
          )
      );
      break;

    case 'undo_check_off':
      next = next.filter(
        (m) =>
          !(
            (m.type === 'check_off_entry' && m.entryId === incoming.entry.id) ||
            (m.type === 'undo_check_off' && m.entry.id === incoming.entry.id)
          )
      );
      break;

    default:
      break;
  }

  next.push(incoming);
  return next.sort((a, b) => a.clientTimestamp - b.clientTimestamp);
}

/**
 * Optimistically projects queued offline mutations on top of the latest
 * cloud/cached shopping state using Last-Write-Wins (LWW) timestamp checks.
 *
 * Because the queue is persisted in `localStorage`, every open browser tab
 * invokes this pure projector when a `storage` event fires and immediately
 * renders the exact same offline state.
 */
export function applyOfflineMutationsToState(
  base: ShoppingStateSnapshot,
  queue: readonly ShoppingOfflineMutation[],
  ownerId: string
): ShoppingStateSnapshot {
  if (queue.length === 0) return base;

  const listMap = new Map<string, ShoppingList>(base.lists.map((l) => [l.id, { ...l }]));
  const productMap = new Map<string, CatalogProduct>(base.products.map((p) => [p.id, { ...p }]));
  const entryMap = new Map<string, ListEntry>(base.entries.map((e) => [e.id, { ...e }]));

  const ordered = [...queue].sort((a, b) => a.clientTimestamp - b.clientTimestamp);

  for (const mut of ordered) {
    switch (mut.type) {
      case 'create_list': {
        const existing = listMap.get(mut.listId);
        const decision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: Boolean(existing),
          remoteUpdatedAt: existing?.updatedAt ?? null,
          allowCreateWhenMissing: true,
        });
        if (decision === 'apply') {
          listMap.set(mut.listId, {
            id: mut.listId,
            ownerId,
            name: mut.name,
            color: mut.color,
            order: mut.order,
            createdAt: existing?.createdAt ?? mut.clientTimestamp,
            updatedAt: mut.clientTimestamp,
          });
        }
        break;
      }

      case 'update_list': {
        const existing = listMap.get(mut.listId);
        const decision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: Boolean(existing),
          remoteUpdatedAt: existing?.updatedAt ?? null,
        });
        if (decision === 'apply' && existing) {
          listMap.set(mut.listId, {
            ...existing,
            name: mut.name,
            color: mut.color,
            updatedAt: mut.clientTimestamp,
          });
        }
        break;
      }

      case 'reorder_lists': {
        for (const item of mut.orders) {
          const existing = listMap.get(item.listId);
          const decision = resolveLwwConflict({
            clientTimestamp: mut.clientTimestamp,
            remoteExists: Boolean(existing),
            remoteUpdatedAt: existing?.updatedAt ?? null,
          });
          if (decision === 'apply' && existing) {
            listMap.set(item.listId, {
              ...existing,
              order: item.order,
              updatedAt: mut.clientTimestamp,
            });
          }
        }
        break;
      }

      case 'delete_list': {
        const existing = listMap.get(mut.listId);
        const decision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: Boolean(existing),
          remoteUpdatedAt: existing?.updatedAt ?? null,
        });
        if (decision === 'apply' && existing) {
          listMap.delete(mut.listId);
          for (const [entryId, entry] of entryMap.entries()) {
            if (entry.listId === mut.listId) {
              entryMap.delete(entryId);
            }
          }
        }
        break;
      }

      case 'add_product_entries': {
        let product =
          productMap.get(mut.productId) ??
          Array.from(productMap.values()).find((p) => p.normalizedName === mut.normalizedName);

        if (!product && mut.createProductIfMissing) {
          product = {
            id: mut.productId,
            ownerId,
            name: mut.productName,
            normalizedName: mut.normalizedName,
            isFavorite: Boolean(mut.isFavorite),
            lastCheckedAt: null,
            createdAt: mut.clientTimestamp,
            updatedAt: mut.clientTimestamp,
          };
          productMap.set(product.id, product);
        } else if (
          product &&
          mut.isFavorite !== undefined &&
          mut.isFavorite !== product.isFavorite &&
          resolveLwwConflict({
            clientTimestamp: mut.clientTimestamp,
            remoteExists: true,
            remoteUpdatedAt: product.updatedAt,
          }) === 'apply'
        ) {
          product = {
            ...product,
            isFavorite: mut.isFavorite,
            updatedAt: mut.clientTimestamp,
          };
          productMap.set(product.id, product);
        }

        if (!product) break;

        for (const listId of mut.listIds) {
          if (!listMap.has(listId)) continue;
          const entryId = makeEntryId(listId, product.id);
          if (!entryMap.has(entryId)) {
            entryMap.set(entryId, {
              id: entryId,
              ownerId,
              listId,
              productId: product.id,
              quantity: mut.quantity,
              comment: mut.comment,
              createdAt: mut.clientTimestamp,
              updatedAt: mut.clientTimestamp,
            });
          }
        }
        break;
      }

      case 'check_off_entry': {
        const existingEntry = entryMap.get(mut.entryId);
        const entryDecision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: Boolean(existingEntry),
          remoteUpdatedAt: existingEntry?.updatedAt ?? null,
        });
        if (entryDecision === 'apply' && existingEntry) {
          entryMap.delete(mut.entryId);
        }

        const existingProduct = productMap.get(mut.productId);
        if (
          existingProduct &&
          resolveLwwConflict({
            clientTimestamp: mut.clientTimestamp,
            remoteExists: true,
            remoteUpdatedAt: existingProduct.updatedAt,
          }) === 'apply'
        ) {
          productMap.set(existingProduct.id, {
            ...existingProduct,
            lastCheckedAt: mut.clientTimestamp,
            updatedAt: mut.clientTimestamp,
          });
        }
        break;
      }

      case 'undo_check_off': {
        if (!listMap.has(mut.entry.listId) || !productMap.has(mut.entry.productId)) {
          break;
        }
        const existingEntry = entryMap.get(mut.entry.id);
        if (
          resolveLwwConflict({
            clientTimestamp: mut.clientTimestamp,
            remoteExists: Boolean(existingEntry),
            remoteUpdatedAt: existingEntry?.updatedAt ?? null,
            allowCreateWhenMissing: true,
          }) === 'apply'
        ) {
          entryMap.set(mut.entry.id, {
            ...mut.entry,
            ownerId,
            updatedAt: mut.clientTimestamp,
          });
        }

        const existingProduct = productMap.get(mut.entry.productId);
        if (
          existingProduct &&
          resolveLwwConflict({
            clientTimestamp: mut.clientTimestamp,
            remoteExists: true,
            remoteUpdatedAt: existingProduct.updatedAt,
          }) === 'apply'
        ) {
          productMap.set(existingProduct.id, {
            ...existingProduct,
            lastCheckedAt: mut.previousLastCheckedAt,
            updatedAt: mut.clientTimestamp,
          });
        }
        break;
      }

      case 'update_entry_locations': {
        const sourceEntry = entryMap.get(mut.entryId);
        if (!sourceEntry) break;
        const sourceDecision = resolveLwwConflict({
          clientTimestamp: mut.clientTimestamp,
          remoteExists: true,
          remoteUpdatedAt: sourceEntry.updatedAt,
        });
        if (sourceDecision !== 'apply') break;

        const currentLists = Array.from(listMap.values());
        const productEntries = Array.from(entryMap.values()).filter(
          (e) => e.productId === sourceEntry.productId
        );
        const plan = planEntryLocationsUpdate({
          sourceEntry,
          productEntries,
          lists: currentLists,
          targetListIds: mut.targetListIds,
          rawQuantity: mut.quantity,
          rawComment: mut.comment,
        });
        if (!plan.valid || !plan.hasWrites) break;

        for (const del of plan.toDelete) {
          const target = entryMap.get(del.entryId);
          if (
            target &&
            resolveLwwConflict({
              clientTimestamp: mut.clientTimestamp,
              remoteExists: true,
              remoteUpdatedAt: target.updatedAt,
            }) === 'apply'
          ) {
            entryMap.delete(del.entryId);
          }
        }
        for (const upd of plan.toUpdate) {
          const target = entryMap.get(upd.entryId);
          if (
            target &&
            resolveLwwConflict({
              clientTimestamp: mut.clientTimestamp,
              remoteExists: true,
              remoteUpdatedAt: target.updatedAt,
            }) === 'apply'
          ) {
            entryMap.set(upd.entryId, {
              ...target,
              quantity: upd.quantity,
              comment: upd.comment,
              updatedAt: mut.clientTimestamp,
            });
          }
        }
        for (const crt of plan.toCreate) {
          if (!listMap.has(crt.listId)) continue;
          const target = entryMap.get(crt.entryId);
          if (
            resolveLwwConflict({
              clientTimestamp: mut.clientTimestamp,
              remoteExists: Boolean(target),
              remoteUpdatedAt: target?.updatedAt ?? null,
              allowCreateWhenMissing: true,
            }) === 'apply'
          ) {
            entryMap.set(crt.entryId, {
              id: crt.entryId,
              ownerId,
              listId: crt.listId,
              productId: sourceEntry.productId,
              quantity: crt.quantity,
              comment: crt.comment,
              createdAt: target?.createdAt ?? mut.clientTimestamp,
              updatedAt: mut.clientTimestamp,
            });
          }
        }
        break;
      }

      case 'toggle_favorite': {
        const product = productMap.get(mut.productId);
        if (
          product &&
          resolveLwwConflict({
            clientTimestamp: mut.clientTimestamp,
            remoteExists: true,
            remoteUpdatedAt: product.updatedAt,
          }) === 'apply'
        ) {
          productMap.set(product.id, {
            ...product,
            isFavorite: mut.isFavorite,
            updatedAt: mut.clientTimestamp,
          });
        }
        break;
      }

      case 'rename_product': {
        const product = productMap.get(mut.productId);
        if (
          product &&
          resolveLwwConflict({
            clientTimestamp: mut.clientTimestamp,
            remoteExists: true,
            remoteUpdatedAt: product.updatedAt,
          }) === 'apply'
        ) {
          productMap.set(product.id, {
            ...product,
            name: mut.name,
            normalizedName: mut.normalizedName,
            updatedAt: mut.clientTimestamp,
          });
        }
        break;
      }

      case 'delete_product': {
        const product = productMap.get(mut.productId);
        if (
          product &&
          resolveLwwConflict({
            clientTimestamp: mut.clientTimestamp,
            remoteExists: true,
            remoteUpdatedAt: product.updatedAt,
          }) === 'apply'
        ) {
          productMap.delete(mut.productId);
          for (const [entryId, entry] of entryMap.entries()) {
            if (entry.productId === mut.productId) {
              entryMap.delete(entryId);
            }
          }
        }
        break;
      }
    }
  }

  return {
    lists: Array.from(listMap.values()),
    products: Array.from(productMap.values()),
    entries: Array.from(entryMap.values()),
  };
}
