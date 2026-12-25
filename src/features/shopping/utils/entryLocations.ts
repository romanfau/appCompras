import type { ListEntry, ShoppingList } from '../types/shopping';
import { makeEntryId, sanitizeQuantity } from './normalize';

export interface EntryLocationsPlan {
  valid: boolean;
  hasWrites: boolean;
  toCreate: Array<{ entryId: string; listId: string; quantity: string }>;
  toUpdate: Array<{ entryId: string; listId: string; quantity: string }>;
  toDelete: Array<{ entryId: string; listId: string }>;
  addedListIds: string[];
  removedListIds: string[];
}

/**
 * Pure diff planner for updating an active product entry's quantity and multi-location
 * assignment in a single atomic Firestore batch.
 *
 * Rules preserved:
 * - At least one valid real location must remain selected (`valid === false` otherwise).
 * - Removing unselected locations deletes their entries.
 * - Newly selected locations get created with `quantity`.
 * - The entry being edited updates its `quantity` if changed.
 * - Other already-existing locations keep their own independent quantities untouched,
 *   unless the origin entry was removed and only one existing target location remains
 *   with a modified quantity.
 */
export function planEntryLocationsUpdate(params: {
  sourceEntry: ListEntry;
  productEntries: readonly ListEntry[];
  lists: readonly ShoppingList[];
  targetListIds: readonly string[];
  rawQuantity: string;
}): EntryLocationsPlan {
  const { sourceEntry, productEntries, lists, targetListIds, rawQuantity } = params;
  const listIdSet = new Set(lists.map((l) => l.id));
  const validTargetIds = Array.from(new Set(targetListIds.filter((id) => listIdSet.has(id))));

  if (validTargetIds.length === 0) {
    return {
      valid: false,
      hasWrites: false,
      toCreate: [],
      toUpdate: [],
      toDelete: [],
      addedListIds: [],
      removedListIds: [],
    };
  }

  const quantity = sanitizeQuantity(rawQuantity);
  const targetSet = new Set(validTargetIds);
  const currentByListId = new Map(productEntries.map((e) => [e.listId, e]));

  const toDelete: Array<{ entryId: string; listId: string }> = [];
  const toCreate: Array<{ entryId: string; listId: string; quantity: string }> = [];
  const toUpdate: Array<{ entryId: string; listId: string; quantity: string }> = [];
  const addedListIds: string[] = [];
  const removedListIds: string[] = [];

  for (const existing of productEntries) {
    if (!targetSet.has(existing.listId)) {
      toDelete.push({ entryId: existing.id, listId: existing.listId });
      removedListIds.push(existing.listId);
    }
  }

  const sourceKept = targetSet.has(sourceEntry.listId);
  const quantityChangedFromSource = quantity !== sourceEntry.quantity;

  for (const listId of validTargetIds) {
    const existing = currentByListId.get(listId);
    if (!existing) {
      toCreate.push({
        entryId: makeEntryId(listId, sourceEntry.productId),
        listId,
        quantity,
      });
      addedListIds.push(listId);
    } else if (existing.id === sourceEntry.id) {
      if (existing.quantity !== quantity) {
        toUpdate.push({ entryId: existing.id, listId, quantity });
      }
    } else if (!sourceKept && validTargetIds.length === 1 && quantityChangedFromSource) {
      if (existing.quantity !== quantity) {
        toUpdate.push({ entryId: existing.id, listId, quantity });
      }
    }
  }

  return {
    valid: true,
    hasWrites: toCreate.length > 0 || toUpdate.length > 0 || toDelete.length > 0,
    toCreate,
    toUpdate,
    toDelete,
    addedListIds,
    removedListIds,
  };
}
