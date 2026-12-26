import type { ListEntry, ShoppingList } from '../types/shopping';
import { makeEntryId, sanitizeComment, sanitizeQuantity } from './normalize';

export interface EntryLocationsPlan {
  valid: boolean;
  hasWrites: boolean;
  toCreate: Array<{ entryId: string; listId: string; quantity: string; comment: string }>;
  toUpdate: Array<{ entryId: string; listId: string; quantity: string; comment: string }>;
  toDelete: Array<{ entryId: string; listId: string }>;
  addedListIds: string[];
  removedListIds: string[];
}

/**
 * Pure diff planner for editing an active product entry (`sourceEntry`) from its
 * current location: supports editing in place, duplicating to free locations,
 * and/or moving to one or more free locations in a single atomic Firestore batch.
 *
 * Strict isolation guarantees:
 * - Other locations where this product ALREADY exists (`e.id !== sourceEntry.id`)
 *   are NEVER modified and NEVER deleted from this dialog — each location owns
 *   its own independent quantity & comment and must be edited from that location.
 * - Any target list ID that is already occupied by another entry is ignored.
 * - At least one valid target location (source and/or free locations) must remain
 *   selected (`valid === false` otherwise).
 * - Unselecting `sourceEntry.listId` deletes `sourceEntry` (move semantics) while
 *   creating copies with `quantity` and `comment` in the newly selected free lists.
 */
export function planEntryLocationsUpdate(params: {
  sourceEntry: ListEntry;
  productEntries: readonly ListEntry[];
  lists: readonly ShoppingList[];
  targetListIds: readonly string[];
  rawQuantity: string;
  rawComment?: string;
}): EntryLocationsPlan {
  const { sourceEntry, productEntries, lists, targetListIds, rawQuantity, rawComment } = params;
  const listIdSet = new Set(lists.map((l) => l.id));
  const otherOccupiedIds = new Set(
    productEntries.filter((e) => e.id !== sourceEntry.id).map((e) => e.listId)
  );

  const validTargetIds = Array.from(
    new Set(targetListIds.filter((id) => listIdSet.has(id) && !otherOccupiedIds.has(id)))
  );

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
  const comment = sanitizeComment(rawComment ?? sourceEntry.comment);
  const targetSet = new Set(validTargetIds);

  const toDelete: Array<{ entryId: string; listId: string }> = [];
  const toCreate: Array<{ entryId: string; listId: string; quantity: string; comment: string }> = [];
  const toUpdate: Array<{ entryId: string; listId: string; quantity: string; comment: string }> = [];
  const addedListIds: string[] = [];
  const removedListIds: string[] = [];

  if (!targetSet.has(sourceEntry.listId)) {
    toDelete.push({ entryId: sourceEntry.id, listId: sourceEntry.listId });
    removedListIds.push(sourceEntry.listId);
  } else if (
    sourceEntry.quantity !== quantity ||
    sanitizeComment(sourceEntry.comment) !== comment
  ) {
    toUpdate.push({
      entryId: sourceEntry.id,
      listId: sourceEntry.listId,
      quantity,
      comment,
    });
  }

  for (const listId of validTargetIds) {
    if (listId === sourceEntry.listId) continue;
    toCreate.push({
      entryId: makeEntryId(listId, sourceEntry.productId),
      listId,
      quantity,
      comment,
    });
    addedListIds.push(listId);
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
