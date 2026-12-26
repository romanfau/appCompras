import test from 'node:test';
import assert from 'node:assert/strict';
import { planEntryLocationsUpdate } from '../src/features/shopping/utils/entryLocations';
import type { ListEntry, ShoppingList } from '../src/features/shopping/types/shopping';

const LISTS: ShoppingList[] = [
  {
    id: 'lst_sanagus',
    ownerId: 'uid1',
    name: 'SanAgus',
    color: '#059669',
    order: 0,
    createdAt: 1000,
    updatedAt: 1000,
  },
  {
    id: 'lst_sejas',
    ownerId: 'uid1',
    name: 'Sejas',
    color: '#2563EB',
    order: 1,
    createdAt: 1000,
    updatedAt: 1000,
  },
  {
    id: 'lst_mercado',
    ownerId: 'uid1',
    name: 'Mercado',
    color: '#D97706',
    order: 2,
    createdAt: 1000,
    updatedAt: 1000,
  },
];

function makeEntry(listId: string, quantity: string, comment = ''): ListEntry {
  return {
    id: `${listId}__prd_leche`,
    ownerId: 'uid1',
    listId,
    productId: 'prd_leche',
    quantity,
    comment,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

test('planEntryLocationsUpdate rejects empty, unknown, or exclusively already-occupied targets', () => {
  const sanAgus = makeEntry('lst_sanagus', '2L');
  const sejas = makeEntry('lst_sejas', '1', '25% dto');

  const emptyPlan = planEntryLocationsUpdate({
    sourceEntry: sanAgus,
    productEntries: [sanAgus],
    lists: LISTS,
    targetListIds: [],
    rawQuantity: '2L',
  });
  assert.equal(emptyPlan.valid, false);
  assert.equal(emptyPlan.hasWrites, false);

  const unknownPlan = planEntryLocationsUpdate({
    sourceEntry: sanAgus,
    productEntries: [sanAgus],
    lists: LISTS,
    targetListIds: ['lst_deleted'],
    rawQuantity: '2L',
  });
  assert.equal(unknownPlan.valid, false);
  assert.equal(unknownPlan.hasWrites, false);

  // Trying to target ONLY another already-occupied store must be rejected without touching it
  const occupiedOnlyPlan = planEntryLocationsUpdate({
    sourceEntry: sanAgus,
    productEntries: [sanAgus, sejas],
    lists: LISTS,
    targetListIds: ['lst_sejas'],
    rawQuantity: '3L',
    rawComment: 'Oferta nueva',
  });
  assert.equal(occupiedOnlyPlan.valid, false);
  assert.equal(occupiedOnlyPlan.hasWrites, false);
});

test('planEntryLocationsUpdate reports no writes when source location, quantity, and comment are unchanged', () => {
  const source = makeEntry('lst_sanagus', '2L', 'Sin lactosa');
  const plan = planEntryLocationsUpdate({
    sourceEntry: source,
    productEntries: [source],
    lists: LISTS,
    targetListIds: ['lst_sanagus'],
    rawQuantity: '2L',
    rawComment: 'Sin lactosa',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, false);
  assert.deepEqual(plan.toCreate, []);
  assert.deepEqual(plan.toUpdate, []);
  assert.deepEqual(plan.toDelete, []);
});

test('planEntryLocationsUpdate duplicates entry to multiple free locations while updating source', () => {
  const source = makeEntry('lst_sanagus', '1');
  const plan = planEntryLocationsUpdate({
    sourceEntry: source,
    productEntries: [source],
    lists: LISTS,
    targetListIds: ['lst_sanagus', 'lst_sejas', 'lst_mercado', 'lst_sejas'],
    rawQuantity: '2L',
    rawComment: 'Pack 6',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, true);
  assert.deepEqual(plan.toDelete, []);
  assert.deepEqual(plan.toUpdate, [
    { entryId: 'lst_sanagus__prd_leche', listId: 'lst_sanagus', quantity: '2L', comment: 'Pack 6' },
  ]);
  assert.deepEqual(plan.toCreate, [
    { entryId: 'lst_sejas__prd_leche', listId: 'lst_sejas', quantity: '2L', comment: 'Pack 6' },
    { entryId: 'lst_mercado__prd_leche', listId: 'lst_mercado', quantity: '2L', comment: 'Pack 6' },
  ]);
  assert.deepEqual(plan.addedListIds, ['lst_sejas', 'lst_mercado']);
  assert.deepEqual(plan.removedListIds, []);
});

test('planEntryLocationsUpdate moves entry atomically from single location A to free location B', () => {
  const source = makeEntry('lst_sanagus', '2L', '25% dto');
  const plan = planEntryLocationsUpdate({
    sourceEntry: source,
    productEntries: [source],
    lists: LISTS,
    targetListIds: ['lst_sejas'],
    rawQuantity: '3L',
    rawComment: 'Oferta 3x2',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, true);
  assert.deepEqual(plan.toDelete, [{ entryId: 'lst_sanagus__prd_leche', listId: 'lst_sanagus' }]);
  assert.deepEqual(plan.toCreate, [
    { entryId: 'lst_sejas__prd_leche', listId: 'lst_sejas', quantity: '3L', comment: 'Oferta 3x2' },
  ]);
  assert.deepEqual(plan.toUpdate, []);
  assert.deepEqual(plan.addedListIds, ['lst_sejas']);
  assert.deepEqual(plan.removedListIds, ['lst_sanagus']);
});

test('planEntryLocationsUpdate never modifies or deletes other already-occupied locations while editing, duplicating, or moving', () => {
  const sanAgus = makeEntry('lst_sanagus', '2L', 'Descuento socio');
  const sejas = makeEntry('lst_sejas', '1', 'Solo marca blanca');

  // 1. Editing SanAgus while Sejas already exists leaves Sejas completely untouched (not deleted, not updated)
  const editInPlace = planEntryLocationsUpdate({
    sourceEntry: sanAgus,
    productEntries: [sanAgus, sejas],
    lists: LISTS,
    targetListIds: ['lst_sanagus'],
    rawQuantity: '4L',
    rawComment: '25% hasta fin de mes',
  });
  assert.equal(editInPlace.valid, true);
  assert.deepEqual(editInPlace.toDelete, []);
  assert.deepEqual(editInPlace.toCreate, []);
  assert.deepEqual(editInPlace.toUpdate, [
    {
      entryId: 'lst_sanagus__prd_leche',
      listId: 'lst_sanagus',
      quantity: '4L',
      comment: '25% hasta fin de mes',
    },
  ]);

  // 2. Moving SanAgus to free Mercado while Sejas already exists deletes only SanAgus and creates Mercado
  const moveToFree = planEntryLocationsUpdate({
    sourceEntry: sanAgus,
    productEntries: [sanAgus, sejas],
    lists: LISTS,
    targetListIds: ['lst_mercado', 'lst_sejas'], // lst_sejas must be ignored defensively
    rawQuantity: '3L',
    rawComment: 'Oferta Mercado',
  });
  assert.equal(moveToFree.valid, true);
  assert.deepEqual(moveToFree.toDelete, [{ entryId: 'lst_sanagus__prd_leche', listId: 'lst_sanagus' }]);
  assert.deepEqual(moveToFree.toUpdate, []);
  assert.deepEqual(moveToFree.toCreate, [
    {
      entryId: 'lst_mercado__prd_leche',
      listId: 'lst_mercado',
      quantity: '3L',
      comment: 'Oferta Mercado',
    },
  ]);
  assert.deepEqual(moveToFree.addedListIds, ['lst_mercado']);
  assert.deepEqual(moveToFree.removedListIds, ['lst_sanagus']);
});
