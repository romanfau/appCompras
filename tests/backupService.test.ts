import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inspectBackupSections,
  parseBackupEnvelope,
  serializeBackupJson,
} from '../src/core/services/genericBackupService';
import {
  buildBackupJson,
  inspectShoppingBackupJson,
  parseAndSanitizeBackupJson,
} from '../src/features/shopping/services/backupService';
import { FIELD_LIMITS, type CatalogProduct, type ListEntry, type ShoppingList } from '../src/features/shopping/types/shopping';

test('genericBackupService validates syntax, required sections, size limit, and record cap', () => {
  const invalidJson = parseBackupEnvelope('{bad json', { requiredSections: ['items'] });
  assert.equal(invalidJson.ok, false);

  const missingSection = parseBackupEnvelope(JSON.stringify({ lists: [] }), {
    requiredSections: ['lists', 'products'],
  });
  assert.equal(missingSection.ok, false);

  const oversized = parseBackupEnvelope('x'.repeat(1024), {
    requiredSections: ['items'],
    maxBytes: 100,
  });
  assert.equal(oversized.ok, false);

  const tooManyItems = parseBackupEnvelope(
    serializeBackupJson('1.0.0', { items: [1, 2, 3, 4] }),
    { requiredSections: ['items'], maxTotalItems: 3 }
  );
  assert.equal(tooManyItems.ok, false);

  const inspection = inspectBackupSections(
    serializeBackupJson('1.0.0', { a: [1, 2], b: [3] }),
    { requiredSections: ['a', 'b'], sectionLabels: { a: 'grupos', b: 'elementos' } }
  );
  assert.equal(inspection.ok, true);
  if (inspection.ok) {
    assert.equal(inspection.summary, '2 grupos y 1 elementos');
    assert.equal(inspection.totalItems, 3);
  }
});

test('shopping backup round-trip preserves data, reuses existing IDs, drops orphans, clamps future timestamps, and ignores legacy defaultSort', () => {
  const now = Date.now();
  const existingLists: ShoppingList[] = [
    {
      id: 'lst_existing_sanagus',
      ownerId: 'uid_1',
      name: 'SanAgus',
      color: '#059669',
      order: 0,
      createdAt: now - 10_000,
      updatedAt: now - 10_000,
    },
  ];
  const existingProducts: CatalogProduct[] = [
    {
      id: 'prd_existing_leche',
      ownerId: 'uid_1',
      name: 'Leche entera',
      normalizedName: 'leche entera',
      isFavorite: true,
      lastCheckedAt: now - 120_000,
      createdAt: now - 120_000,
      updatedAt: now - 120_000,
    },
  ];
  const sampleEntries: ListEntry[] = [
    {
      id: 'lst_existing_sanagus__prd_existing_leche',
      ownerId: 'uid_1',
      listId: 'lst_existing_sanagus',
      productId: 'prd_existing_leche',
      quantity: '2 litros',
      comment: '25% de descuento',
      createdAt: now - 5_000,
      updatedAt: now - 5_000,
    },
  ];

  // Export and verify inspector
  const exported = buildBackupJson({
    lists: existingLists,
    products: existingProducts,
    entries: sampleEntries,
  });
  assert.ok(exported.includes('25% de descuento'), 'Exported backup JSON must preserve entry comment');
  const inspected = inspectShoppingBackupJson(exported);
  assert.equal(inspected.ok, true);
  if (inspected.ok) {
    assert.equal(inspected.summary, '1 ubicaciones, 1 productos y 1 pendientes');
  }

  // Construct an adversarial + legacy backup payload
  const legacyPayload = {
    version: '1.0.20',
    exportedAt: new Date().toISOString(),
    settings: { defaultSort: 'alpha' }, // legacy field that must be ignored safely
    lists: [
      { id: 'old_sanagus', name: '  SanÁgus  ', color: 'javascript:evil()', order: 0 },
      { id: 'old_sanagus_dup', name: 'sanagus', color: '#2563EB', order: 1 }, // duplicate name
      { id: 'old_sejas', name: 'Sejas', color: '#2563EB', order: 2 },
    ],
    products: [
      {
        id: 'old_leche',
        name: 'Leche Entera',
        isFavorite: true,
        lastCheckedAt: Date.now() + 999_999, // future clock-skew timestamp
      },
      {
        id: 'old_long',
        name: 'P'.repeat(150),
        isFavorite: false,
        lastCheckedAt: null,
      },
    ],
    entries: [
      { id: 'e1', listId: 'old_sanagus', productId: 'old_leche', quantity: '3' },
      // Orphaned entry pointing to a non-existent list ("Todo"-only hack)
      { id: 'e_orphan', listId: 'todo_fake', productId: 'old_leche', quantity: '1' },
    ],
  };

  const result = parseAndSanitizeBackupJson({
    jsonText: JSON.stringify(legacyPayload),
    uid: 'uid_1',
    existingLists,
    existingProducts,
  });

  assert.equal(result.ok, true);
  if (!result.ok) return;

  // Duplicate list deduplicated; existing SanAgus ID reused; malicious color sanitized
  assert.equal(result.lists.length, 2);
  const sanAgus = result.lists.find((l) => l.id === 'lst_existing_sanagus');
  assert.ok(sanAgus, 'Should reuse existing SanAgus ID');
  assert.equal(sanAgus.color, '#059669');

  // Existing product ID reused; oversized name truncated; future timestamp clamped safely into past
  assert.equal(result.products.length, 2);
  const leche = result.products.find((p) => p.id === 'prd_existing_leche');
  assert.ok(leche, 'Should reuse existing Leche product ID');
  assert.ok(
    leche.lastCheckedAt !== null && leche.lastCheckedAt <= Date.now() - 55_000,
    'Future lastCheckedAt should be clamped with 60s safety margin'
  );
  const longProd = result.products.find((p) => p.id !== 'prd_existing_leche');
  assert.equal(longProd?.name.length, FIELD_LIMITS.PRODUCT_NAME_MAX);

  // Orphaned entry dropped; valid entry remapped to real listId & productId with default "" comment
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].listId, 'lst_existing_sanagus');
  assert.equal(result.entries[0].productId, 'prd_existing_leche');
  assert.equal(result.entries[0].quantity, '3');
  assert.equal(result.entries[0].comment, '');

  // Re-importing the freshly exported backup preserves non-empty comments end-to-end
  const roundTrip = parseAndSanitizeBackupJson({
    jsonText: exported,
    uid: 'uid_1',
    existingLists: [],
    existingProducts: [],
  });
  assert.equal(roundTrip.ok, true);
  if (roundTrip.ok) {
    assert.equal(roundTrip.entries.length, 1);
    assert.equal(roundTrip.entries[0].comment, '25% de descuento');
  }

  // Malformed records lacking IDs must never create bogus 'undefined' entry links
  const malformedPayload = {
    lists: [{ name: 'SinId', color: '#059669' }],
    products: [{ name: 'ProductoSinId', isFavorite: false }],
    entries: [{ quantity: '2', comment: 'No debe entrar' }],
  };
  const malformedRes = parseAndSanitizeBackupJson({
    jsonText: JSON.stringify(malformedPayload),
    uid: 'uid_1',
    existingLists: [],
    existingProducts: [],
  });
  assert.equal(malformedRes.ok, true);
  if (malformedRes.ok) {
    assert.equal(malformedRes.entries.length, 0);
  }
});
