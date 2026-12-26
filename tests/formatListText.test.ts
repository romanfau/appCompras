import test from 'node:test';
import assert from 'node:assert/strict';
import type { CatalogProduct, ListEntry, ShoppingList } from '../src/features/shopping/types/shopping';
import {
  formatShoppingListAsText,
  selectVisibleEntries,
} from '../src/features/shopping/utils/formatListText';

const lists: ShoppingList[] = [
  {
    id: 'lst_sanagus',
    ownerId: 'uid_1',
    name: 'SanAgus',
    color: '#059669',
    order: 0,
    createdAt: 1000,
    updatedAt: 1000,
  },
  {
    id: 'lst_sejas',
    ownerId: 'uid_1',
    name: 'Sejas',
    color: '#2563EB',
    order: 1,
    createdAt: 1000,
    updatedAt: 1000,
  },
];

const products: CatalogProduct[] = [
  {
    id: 'prd_leche',
    ownerId: 'uid_1',
    name: 'Leche',
    normalizedName: 'leche',
    isFavorite: true,
    lastCheckedAt: null,
    createdAt: 1000,
    updatedAt: 2000,
  },
  {
    id: 'prd_agua',
    ownerId: 'uid_1',
    name: 'Água mineral',
    normalizedName: 'agua mineral',
    isFavorite: false,
    lastCheckedAt: null,
    createdAt: 1000,
    updatedAt: 3000,
  },
  {
    id: 'prd_pan',
    ownerId: 'uid_1',
    name: 'Pan',
    normalizedName: 'pan',
    isFavorite: false,
    lastCheckedAt: null,
    createdAt: 1000,
    updatedAt: 4000,
  },
];

const entries: ListEntry[] = [
  {
    id: 'lst_sanagus__prd_leche',
    ownerId: 'uid_1',
    listId: 'lst_sanagus',
    productId: 'prd_leche',
    quantity: '2 litros',
    comment: '',
    createdAt: 1000,
    updatedAt: 2500,
  },
  {
    id: 'lst_sanagus__prd_agua',
    ownerId: 'uid_1',
    listId: 'lst_sanagus',
    productId: 'prd_agua',
    quantity: '1',
    comment: '',
    createdAt: 1000,
    updatedAt: 3500,
  },
  {
    id: 'lst_sejas__prd_pan',
    ownerId: 'uid_1',
    listId: 'lst_sejas',
    productId: 'prd_pan',
    quantity: '3 barras',
    comment: '',
    createdAt: 1000,
    updatedAt: 4500,
  },
  {
    // Orphan entry referencing deleted list should be excluded
    id: 'lst_deleted__prd_pan',
    ownerId: 'uid_1',
    listId: 'lst_deleted',
    productId: 'prd_pan',
    quantity: '1',
    comment: '',
    createdAt: 1000,
    updatedAt: 5000,
  },
];

test('selectVisibleEntries filters orphans, supports accent-insensitive search, and sorts accurately', () => {
  const alphaAll = selectVisibleEntries({
    lists,
    products,
    entries,
    activeListId: null,
    searchFilter: '',
    sortMode: 'alpha',
  });
  assert.deepEqual(
    alphaAll.map((i) => i.product.name),
    ['Água mineral', 'Leche', 'Pan']
  );

  const recentSanAgus = selectVisibleEntries({
    lists,
    products,
    entries,
    activeListId: 'lst_sanagus',
    searchFilter: '',
    sortMode: 'updatedAt',
  });
  assert.deepEqual(
    recentSanAgus.map((i) => i.product.name),
    ['Água mineral', 'Leche']
  );

  const filteredByAccent = selectVisibleEntries({
    lists,
    products,
    entries,
    activeListId: null,
    searchFilter: 'agua',
    sortMode: 'alpha',
  });
  assert.equal(filteredByAccent.length, 1);
  assert.equal(filteredByAccent[0].product.id, 'prd_agua');
});

test('formatShoppingListAsText formats single-location lists cleanly hiding quantity "1"', () => {
  const items = selectVisibleEntries({
    lists,
    products,
    entries,
    activeListId: 'lst_sanagus',
    searchFilter: '',
    sortMode: 'alpha',
  });

  const text = formatShoppingListAsText({
    activeList: lists[0],
    lists,
    items,
  });

  assert.equal(text, ['SanAgus (2)', '- Água mineral', '- Leche (2 litros)'].join('\n'));
});

test('formatShoppingListAsText groups Todo view by configured location order and notes active filter', () => {
  const items = selectVisibleEntries({
    lists,
    products,
    entries,
    activeListId: null,
    searchFilter: '',
    sortMode: 'alpha',
  });

  const text = formatShoppingListAsText({
    activeList: null,
    lists,
    items,
  });

  assert.equal(
    text,
    [
      'Lista de la compra (3)',
      '',
      'SanAgus (2)',
      '- Água mineral',
      '- Leche (2 litros)',
      '',
      'Sejas (1)',
      '- Pan (3 barras)',
    ].join('\n')
  );

  const filteredText = formatShoppingListAsText({
    activeList: lists[1],
    lists,
    items: items.filter((i) => i.list.id === 'lst_sejas'),
    searchFilter: 'pan',
  });
  assert.equal(filteredText, ['Sejas (1 · "pan")', '- Pan (3 barras)'].join('\n'));

  assert.equal(
    formatShoppingListAsText({ activeList: null, lists, items: [] }),
    ''
  );
});

test('selectVisibleEntries matches entry comments and formatShoppingListAsText appends non-empty comments', () => {
  const entriesWithComment: ListEntry[] = [
    { ...entries[0], comment: '25% de descuento' },
    entries[1],
  ];

  const matched = selectVisibleEntries({
    lists,
    products,
    entries: entriesWithComment,
    activeListId: null,
    searchFilter: 'descuento',
    sortMode: 'alpha',
  });
  assert.equal(matched.length, 1);
  assert.equal(matched[0].product.id, 'prd_leche');

  const allSanAgus = selectVisibleEntries({
    lists,
    products,
    entries: entriesWithComment,
    activeListId: 'lst_sanagus',
    searchFilter: '',
    sortMode: 'alpha',
  });
  assert.equal(
    formatShoppingListAsText({ activeList: lists[0], lists, items: allSanAgus }),
    ['SanAgus (2)', '- Água mineral', '- Leche (2 litros) — 25% de descuento'].join('\n')
  );
});
