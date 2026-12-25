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

function makeEntry(listId: string, quantity: string): ListEntry {
  return {
    id: `${listId}__prd_leche`,
    ownerId: 'uid1',
    listId,
    productId: 'prd_leche',
    quantity,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

test('planEntryLocationsUpdate rejects empty or unknown target locations', () => {
  const source = makeEntry('lst_sanagus', '2L');
  const emptyPlan = planEntryLocationsUpdate({
    sourceEntry: source,
    productEntries: [source],
    lists: LISTS,
    targetListIds: [],
    rawQuantity: '2L',
  });
  assert.equal(emptyPlan.valid, false);
  assert.equal(emptyPlan.hasWrites, false);

  const unknownPlan = planEntryLocationsUpdate({
    sourceEntry: source,
    productEntries: [source],
    lists: LISTS,
    targetListIds: ['lst_deleted'],
    rawQuantity: '2L',
  });
  assert.equal(unknownPlan.valid, false);
  assert.equal(unknownPlan.hasWrites, false);
});

test('planEntryLocationsUpdate reports no writes when locations and quantity are unchanged', () => {
  const source = makeEntry('lst_sanagus', '2L');
  const plan = planEntryLocationsUpdate({
    sourceEntry: source,
    productEntries: [source],
    lists: LISTS,
    targetListIds: ['lst_sanagus'],
    rawQuantity: '2L',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, false);
  assert.deepEqual(plan.toCreate, []);
  assert.deepEqual(plan.toUpdate, []);
  assert.deepEqual(plan.toDelete, []);
});

test('planEntryLocationsUpdate adds multiple locations while keeping origin and updating origin quantity', () => {
  const source = makeEntry('lst_sanagus', '1');
  const plan = planEntryLocationsUpdate({
    sourceEntry: source,
    productEntries: [source],
    lists: LISTS,
    targetListIds: ['lst_sanagus', 'lst_sejas', 'lst_mercado', 'lst_sejas'],
    rawQuantity: '2L',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, true);
  assert.deepEqual(plan.toDelete, []);
  assert.deepEqual(plan.toUpdate, [
    { entryId: 'lst_sanagus__prd_leche', listId: 'lst_sanagus', quantity: '2L' },
  ]);
  assert.deepEqual(plan.toCreate, [
    { entryId: 'lst_sejas__prd_leche', listId: 'lst_sejas', quantity: '2L' },
    { entryId: 'lst_mercado__prd_leche', listId: 'lst_mercado', quantity: '2L' },
  ]);
  assert.deepEqual(plan.addedListIds, ['lst_sejas', 'lst_mercado']);
  assert.deepEqual(plan.removedListIds, []);
});

test('planEntryLocationsUpdate moves entry atomically from single location A to B', () => {
  const source = makeEntry('lst_sanagus', '2L');
  const plan = planEntryLocationsUpdate({
    sourceEntry: source,
    productEntries: [source],
    lists: LISTS,
    targetListIds: ['lst_sejas'],
    rawQuantity: '3L',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, true);
  assert.deepEqual(plan.toDelete, [{ entryId: 'lst_sanagus__prd_leche', listId: 'lst_sanagus' }]);
  assert.deepEqual(plan.toCreate, [
    { entryId: 'lst_sejas__prd_leche', listId: 'lst_sejas', quantity: '3L' },
  ]);
  assert.deepEqual(plan.toUpdate, []);
  assert.deepEqual(plan.addedListIds, ['lst_sejas']);
  assert.deepEqual(plan.removedListIds, ['lst_sanagus']);
});

test('planEntryLocationsUpdate preserves independent quantities on other already-assigned locations', () => {
  const sanAgus = makeEntry('lst_sanagus', '2L');
  const sejas = makeEntry('lst_sejas', '1');
  const plan = planEntryLocationsUpdate({
    sourceEntry: sanAgus,
    productEntries: [sanAgus, sejas],
    lists: LISTS,
    targetListIds: ['lst_sanagus', 'lst_sejas'],
    rawQuantity: '4L',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, true);
  assert.deepEqual(plan.toDelete, []);
  assert.deepEqual(plan.toCreate, []);
  assert.deepEqual(plan.toUpdate, [
    { entryId: 'lst_sanagus__prd_leche', listId: 'lst_sanagus', quantity: '4L' },
  ]);
});

test('planEntryLocationsUpdate removes unselected locations while keeping remaining ones intact', () => {
  const sanAgus = makeEntry('lst_sanagus', '2L');
  const sejas = makeEntry('lst_sejas', '6');
  const plan = planEntryLocationsUpdate({
    sourceEntry: sanAgus,
    productEntries: [sanAgus, sejas],
    lists: LISTS,
    targetListIds: ['lst_sanagus'],
    rawQuantity: '2L',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, true);
  assert.deepEqual(plan.toDelete, [{ entryId: 'lst_sejas__prd_leche', listId: 'lst_sejas' }]);
  assert.deepEqual(plan.toCreate, []);
  assert.deepEqual(plan.toUpdate, []);
  assert.deepEqual(plan.removedListIds, ['lst_sejas']);
});

test('planEntryLocationsUpdate updates remaining single target when origin is removed with a new quantity', () => {
  const sanAgus = makeEntry('lst_sanagus', '2L');
  const sejas = makeEntry('lst_sejas', '1');
  const plan = planEntryLocationsUpdate({
    sourceEntry: sanAgus,
    productEntries: [sanAgus, sejas],
    lists: LISTS,
    targetListIds: ['lst_sejas'],
    rawQuantity: '3L',
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.hasWrites, true);
  assert.deepEqual(plan.toDelete, [{ entryId: 'lst_sanagus__prd_leche', listId: 'lst_sanagus' }]);
  assert.deepEqual(plan.toCreate, []);
  assert.deepEqual(plan.toUpdate, [
    { entryId: 'lst_sejas__prd_leche', listId: 'lst_sejas', quantity: '3L' },
  ]);
});
