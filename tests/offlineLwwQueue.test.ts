import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acquireCrossTabLock,
  clearLwwQueue,
  enqueueLwwMutation,
  readLwwQueue,
  releaseCrossTabLock,
  removeLwwMutation,
  resolveLwwConflict,
} from '../src/core/sync/offlineLwwQueue';
import {
  applyOfflineMutationsToState,
  compactShoppingQueue,
  type ShoppingOfflineMutation,
} from '../src/features/shopping/utils/offlineQueue';
import type { CatalogProduct, ListEntry, ShoppingList } from '../src/features/shopping/types/shopping';
import { makeEntryId } from '../src/features/shopping/utils/normalize';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function makeFixtureState(): {
  lists: ShoppingList[];
  products: CatalogProduct[];
  entries: ListEntry[];
} {
  const lists: ShoppingList[] = [
    {
      id: 'lst_a',
      ownerId: 'uid_1',
      name: 'SanAgus',
      color: '#059669',
      order: 0,
      createdAt: 1000,
      updatedAt: 1000,
    },
    {
      id: 'lst_b',
      ownerId: 'uid_1',
      name: 'Sejas',
      color: '#2563eb',
      order: 1,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ];
  const products: CatalogProduct[] = [
    {
      id: 'prd_1',
      ownerId: 'uid_1',
      name: 'Leche',
      normalizedName: 'leche',
      isFavorite: false,
      lastCheckedAt: null,
      createdAt: 1000,
      updatedAt: 2000,
    },
  ];
  const entries: ListEntry[] = [
    {
      id: makeEntryId('lst_a', 'prd_1'),
      ownerId: 'uid_1',
      listId: 'lst_a',
      productId: 'prd_1',
      quantity: '2',
      comment: '',
      createdAt: 1000,
      updatedAt: 2000,
    },
  ];
  return { lists, products, entries };
}

test('resolveLwwConflict enforces Last-Write-Wins timestamps and deletion guards', () => {
  assert.equal(
    resolveLwwConflict({ clientTimestamp: 5000, remoteExists: true, remoteUpdatedAt: 4000 }),
    'apply',
    'Newer offline write must win over older remote document'
  );
  assert.equal(
    resolveLwwConflict({ clientTimestamp: 5000, remoteExists: true, remoteUpdatedAt: 5000 }),
    'apply',
    'Equal timestamps must allow local write'
  );
  assert.equal(
    resolveLwwConflict({ clientTimestamp: 3000, remoteExists: true, remoteUpdatedAt: 4000 }),
    'skip_stale',
    'Older offline write must yield to newer remote edit'
  );
  assert.equal(
    resolveLwwConflict({
      clientTimestamp: 5000,
      remoteExists: false,
      remoteUpdatedAt: null,
      allowCreateWhenMissing: false,
    }),
    'skip_deleted',
    'Update/delete against a missing remote document must skip_deleted'
  );
  assert.equal(
    resolveLwwConflict({
      clientTimestamp: 5000,
      remoteExists: false,
      remoteUpdatedAt: null,
      allowCreateWhenMissing: true,
    }),
    'apply',
    'Create/upsert against a missing remote document must apply'
  );
});

test('LWW queue persistence stores, compacts, sorts chronologically, removes, and clears cleanly', () => {
  const storage = createMemoryStorage();
  const key = 'test_queue';

  enqueueLwwMutation<ShoppingOfflineMutation>(
    key,
    {
      id: 'm2',
      entityKey: 'product:prd_1',
      clientTimestamp: 3000,
      type: 'toggle_favorite',
      productId: 'prd_1',
      isFavorite: true,
    },
    compactShoppingQueue,
    { storage }
  );

  enqueueLwwMutation<ShoppingOfflineMutation>(
    key,
    {
      id: 'm1',
      entityKey: 'list:lst_a',
      clientTimestamp: 2000,
      type: 'update_list',
      listId: 'lst_a',
      name: 'SanAgus Centro',
      color: '#059669',
    },
    compactShoppingQueue,
    { storage }
  );

  // Coalesce second toggle_favorite for the same product
  const queue = enqueueLwwMutation<ShoppingOfflineMutation>(
    key,
    {
      id: 'm3',
      entityKey: 'product:prd_1',
      clientTimestamp: 4000,
      type: 'toggle_favorite',
      productId: 'prd_1',
      isFavorite: false,
    },
    compactShoppingQueue,
    { storage }
  );

  assert.equal(queue.length, 2);
  assert.deepEqual(
    queue.map((m) => m.id),
    ['m1', 'm3'],
    'Queue must remain sorted chronologically and coalesce duplicate toggle_favorite mutations'
  );

  const afterRemove = removeLwwMutation<ShoppingOfflineMutation>(key, 'm1', { storage });
  assert.deepEqual(
    afterRemove.map((m) => m.id),
    ['m3']
  );

  clearLwwQueue(key, storage);
  assert.deepEqual(readLwwQueue<ShoppingOfflineMutation>(key, storage), []);
  assert.equal(storage.getItem(key), null);
});

test('acquireCrossTabLock and releaseCrossTabLock coordinate exclusive flush leases across tabs', () => {
  const storage = createMemoryStorage();
  const lockKey = 'test_lock';

  assert.equal(acquireCrossTabLock(lockKey, 'tab_A', 10_000, { now: 1000, storage }), true);
  assert.equal(
    acquireCrossTabLock(lockKey, 'tab_B', 10_000, { now: 5000, storage }),
    false,
    'Second tab must not steal an unexpired lease'
  );
  // Same owner can renew its lease
  assert.equal(acquireCrossTabLock(lockKey, 'tab_A', 10_000, { now: 6000, storage }), true);
  // Non-owner cannot release another tab lock
  releaseCrossTabLock(lockKey, 'tab_B', storage);
  assert.equal(acquireCrossTabLock(lockKey, 'tab_B', 10_000, { now: 9000, storage }), false);
  // Expired lease can be taken over by another tab
  assert.equal(acquireCrossTabLock(lockKey, 'tab_B', 10_000, { now: 20_000, storage }), true);
  // Owner can release cleanly
  releaseCrossTabLock(lockKey, 'tab_B', storage);
  assert.equal(storage.getItem(lockKey), null);
});

test('compactShoppingQueue drops superseded product and list mutations on delete', () => {
  let queue: ShoppingOfflineMutation[] = [];
  queue = compactShoppingQueue(queue, {
    id: 'm1',
    entityKey: 'product:prd_1',
    clientTimestamp: 1000,
    type: 'rename_product',
    productId: 'prd_1',
    name: 'Leche entera',
    normalizedName: 'leche entera',
  });
  queue = compactShoppingQueue(queue, {
    id: 'm2',
    entityKey: 'product:prd_1',
    clientTimestamp: 1100,
    type: 'toggle_favorite',
    productId: 'prd_1',
    isFavorite: true,
  });
  queue = compactShoppingQueue(queue, {
    id: 'm3',
    entityKey: 'product:prd_1',
    clientTimestamp: 1200,
    type: 'delete_product',
    productId: 'prd_1',
  });

  assert.deepEqual(
    queue.map((m) => m.type),
    ['delete_product']
  );

  // Deleting a list removes pending create/update on that list
  let listQueue: ShoppingOfflineMutation[] = [];
  listQueue = compactShoppingQueue(listQueue, {
    id: 'l1',
    entityKey: 'list:lst_x',
    clientTimestamp: 1000,
    type: 'create_list',
    listId: 'lst_x',
    name: 'Temporal',
    color: '#059669',
    order: 3,
  });
  listQueue = compactShoppingQueue(listQueue, {
    id: 'l2',
    entityKey: 'list:lst_x',
    clientTimestamp: 1100,
    type: 'update_list',
    listId: 'lst_x',
    name: 'Temporal 2',
    color: '#2563eb',
  });
  listQueue = compactShoppingQueue(listQueue, {
    id: 'l3',
    entityKey: 'list:lst_x',
    clientTimestamp: 1200,
    type: 'delete_list',
    listId: 'lst_x',
  });
  assert.deepEqual(
    listQueue.map((m) => m.type),
    ['delete_list']
  );
});

test('applyOfflineMutationsToState projects optimistic mutations and respects LWW against newer cloud state', () => {
  const base = makeFixtureState();

  const queue: ShoppingOfflineMutation[] = [
    // Stale rename (timestamp 1500 < product.updatedAt 2000) -> MUST be ignored by LWW
    {
      id: 'stale_rename',
      entityKey: 'product:prd_1',
      clientTimestamp: 1500,
      type: 'rename_product',
      productId: 'prd_1',
      name: 'Nombre viejo',
      normalizedName: 'nombre viejo',
    },
    // Fresh favorite toggle (timestamp 2500 >= 2000) -> MUST apply
    {
      id: 'fresh_fav',
      entityKey: 'product:prd_1',
      clientTimestamp: 2500,
      type: 'toggle_favorite',
      productId: 'prd_1',
      isFavorite: true,
    },
    // Add a new product offline to lst_b
    {
      id: 'add_pan',
      entityKey: 'product:prd_2',
      clientTimestamp: 3000,
      type: 'add_product_entries',
      productId: 'prd_2',
      productName: 'Pan',
      normalizedName: 'pan',
      isFavorite: false,
      createProductIfMissing: true,
      listIds: ['lst_b'],
      quantity: '1',
      comment: 'Integral',
    },
    // Move prd_1 from lst_a to lst_b with updated quantity
    {
      id: 'move_leche',
      entityKey: `entry:${makeEntryId('lst_a', 'prd_1')}`,
      clientTimestamp: 3500,
      type: 'update_entry_locations',
      entryId: makeEntryId('lst_a', 'prd_1'),
      productId: 'prd_1',
      sourceListId: 'lst_a',
      targetListIds: ['lst_b'],
      quantity: '6',
      comment: 'Pack oferta',
    },
  ];

  const projected = applyOfflineMutationsToState(base, queue, 'uid_1');

  const leche = projected.products.find((p) => p.id === 'prd_1');
  assert.ok(leche);
  assert.equal(leche.name, 'Leche', 'Stale offline rename must not overwrite newer cloud product');
  assert.equal(leche.isFavorite, true, 'Newer offline favorite toggle must apply');

  const pan = projected.products.find((p) => p.id === 'prd_2');
  assert.ok(pan);
  assert.equal(pan.name, 'Pan');

  assert.equal(
    projected.entries.find((e) => e.id === makeEntryId('lst_a', 'prd_1')),
    undefined,
    'Old entry in lst_a should be removed after move'
  );
  const movedEntry = projected.entries.find((e) => e.id === makeEntryId('lst_b', 'prd_1'));
  assert.ok(movedEntry);
  assert.equal(movedEntry.quantity, '6');
  assert.equal(movedEntry.comment, 'Pack oferta');

  const panEntry = projected.entries.find((e) => e.id === makeEntryId('lst_b', 'prd_2'));
  assert.ok(panEntry);
  assert.equal(panEntry.comment, 'Integral');
});

test('applyOfflineMutationsToState handles check_off_entry and undo_check_off accurately', () => {
  const base = makeFixtureState();
  const entry = base.entries[0];

  const checkedOff = applyOfflineMutationsToState(
    base,
    [
      {
        id: 'chk_1',
        entityKey: `entry:${entry.id}`,
        clientTimestamp: 3000,
        type: 'check_off_entry',
        entryId: entry.id,
        listId: entry.listId,
        productId: entry.productId,
      },
    ],
    'uid_1'
  );

  assert.equal(checkedOff.entries.length, 0);
  assert.equal(checkedOff.products[0].lastCheckedAt, 3000);

  const undone = applyOfflineMutationsToState(
    checkedOff,
    [
      {
        id: 'undo_1',
        entityKey: `entry:${entry.id}`,
        clientTimestamp: 3100,
        type: 'undo_check_off',
        entry,
        previousLastCheckedAt: null,
      },
    ],
    'uid_1'
  );

  assert.equal(undone.entries.length, 1);
  assert.equal(undone.entries[0].id, entry.id);
  assert.equal(undone.products[0].lastCheckedAt, null);
});
