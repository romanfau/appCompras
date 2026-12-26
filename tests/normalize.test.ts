import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareAlphaEs,
  formatProductDisplay,
  formatShortDateEs,
  makeEntryId,
  makeSafeId,
  normalizeProductName,
  sanitizeComment,
  sanitizeHexColor,
  sanitizeName,
  sanitizeQuantity,
} from '../src/features/shopping/utils/normalize';
import { FIELD_LIMITS } from '../src/features/shopping/types/shopping';

test('normalizeProductName strips accents, trims, collapses spaces, and lowercases', () => {
  assert.equal(normalizeProductName('  Café   con  Leche  '), 'cafe con leche');
  assert.equal(normalizeProductName('Árbol Ñoquis Ü'), 'arbol noquis u');
  assert.equal(normalizeProductName('   '), '');
});

test('sanitizeName removes control characters, collapses spaces, and enforces max length', () => {
  assert.equal(sanitizeName('  Pan\tde\nmasa   madre  ', 50), 'Pan de masa madre');
  assert.equal(
    sanitizeName('A'.repeat(120), FIELD_LIMITS.PRODUCT_NAME_MAX).length,
    FIELD_LIMITS.PRODUCT_NAME_MAX
  );
  assert.equal(
    sanitizeName('B'.repeat(80), FIELD_LIMITS.LIST_NAME_MAX).length,
    FIELD_LIMITS.LIST_NAME_MAX
  );
});

test('sanitizeQuantity defaults empty input to "1" and enforces QUANTITY_MAX', () => {
  assert.equal(sanitizeQuantity(undefined), '1');
  assert.equal(sanitizeQuantity('   '), '1');
  assert.equal(sanitizeQuantity('  2 litros '), '2 litros');
  assert.equal(
    sanitizeQuantity('1'.repeat(60)).length,
    FIELD_LIMITS.QUANTITY_MAX
  );
});

test('sanitizeComment defaults empty input to "" and enforces COMMENT_MAX', () => {
  assert.equal(sanitizeComment(undefined), '');
  assert.equal(sanitizeComment('   \n\t  '), '');
  assert.equal(
    sanitizeComment('  25%   de descuento\nhasta fin de mes  '),
    '25% de descuento hasta fin de mes'
  );
  assert.equal(sanitizeComment('C'.repeat(220)).length, FIELD_LIMITS.COMMENT_MAX);
});

test('sanitizeHexColor accepts valid hex and rejects invalid or XSS strings', () => {
  assert.equal(sanitizeHexColor('#2563EB'), '#2563EB');
  assert.equal(sanitizeHexColor('  #059669  '), '#059669');
  assert.equal(sanitizeHexColor('javascript:alert(1)'), '#059669');
  assert.equal(sanitizeHexColor('#FFF'), '#059669');
  assert.equal(sanitizeHexColor('red'), '#059669');
});

test('formatProductDisplay hides quantity when "1" and shows custom quantities', () => {
  assert.deepEqual(formatProductDisplay('Leche', '1'), {
    showQuantity: false,
    quantityText: '',
    fullLabel: 'Leche',
  });
  assert.deepEqual(formatProductDisplay('Tomates', '1 kg'), {
    showQuantity: true,
    quantityText: '1 kg',
    fullLabel: 'Tomates (1 kg)',
  });
});

test('makeSafeId and makeEntryId match blueprint SAFE_ID_REGEX and length bounds', () => {
  const listId = makeSafeId('lst', 'uid_Test!@#123');
  const prodId = makeSafeId('prd', 'uid_Test!@#123');
  const entryId = makeEntryId(listId, prodId);

  assert.match(listId, FIELD_LIMITS.SAFE_ID_REGEX);
  assert.match(prodId, FIELD_LIMITS.SAFE_ID_REGEX);
  assert.match(entryId, FIELD_LIMITS.SAFE_ID_REGEX);
  assert.ok(listId.length <= FIELD_LIMITS.ID_MAX);
  assert.ok(prodId.length <= FIELD_LIMITS.ID_MAX);
  assert.ok(entryId.length <= FIELD_LIMITS.ID_MAX);
});

test('compareAlphaEs sorts Spanish words properly ignoring case and accents', () => {
  const sorted = ['Zanahoria', 'árbol', 'Berenjena', 'Aceite'].sort(compareAlphaEs);
  assert.deepEqual(sorted, ['Aceite', 'árbol', 'Berenjena', 'Zanahoria']);
});

test('formatShortDateEs always outputs explicit date with year and never relative phrasing', () => {
  assert.equal(formatShortDateEs(null), 'Sin tachar todavía');
  const nov21 = new Date(2026, 10, 21, 12, 0, 0).getTime();
  assert.equal(formatShortDateEs(nov21), '21 nov 2026');
  // Even a very recent timestamp must return a date with 4-digit year, not "Hace ..."
  assert.match(formatShortDateEs(Date.now() - 60_000), /\b\d{4}\b/);
});
