/**
 * Security Rules Adversarial Test Suite Specification (Dirty Dozen)
 * Run against Firebase Firestore Emulator with @firebase/rules-unit-testing.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  docId: string;
  operation: 'create' | 'update' | 'get' | 'list';
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on List Creation',
    collection: 'appCompras_lists',
    docId: 'lst_1',
    operation: 'create',
    payload: { id: 'lst_1', ownerId: 'victim_uid', name: 'SanAgus', color: '#059669', order: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Bypass',
    collection: 'appCompras_lists',
    docId: 'lst_2',
    operation: 'create',
    payload: { id: 'lst_2', ownerId: 'unverified_uid', name: 'Sejas', color: '#2563EB', order: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow / Ghost Field Injection on Product',
    collection: 'appCompras_products',
    docId: 'prd_1',
    operation: 'create',
    payload: { id: 'prd_1', ownerId: 'attacker_uid', name: 'Leche', normalizedName: 'leche', isFavorite: false, lastCheckedAt: null, isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Orphaned ListEntry (Todo-only hack without real list)',
    collection: 'appCompras_entries',
    docId: 'todo__prd_1',
    operation: 'create',
    payload: { id: 'todo__prd_1', ownerId: 'attacker_uid', listId: 'todo_fake', productId: 'prd_1', quantity: '1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Cross-Owner Entry Attachment',
    collection: 'appCompras_entries',
    docId: 'victim_list__prd_1',
    operation: 'create',
    payload: { id: 'victim_list__prd_1', ownerId: 'attacker_uid', listId: 'victim_list', productId: 'prd_1', quantity: '2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Oversized Product Name (> 100 chars)',
    collection: 'appCompras_products',
    docId: 'prd_big',
    operation: 'create',
    payload: { id: 'prd_big', ownerId: 'attacker_uid', name: 'A'.repeat(101), normalizedName: 'a'.repeat(101), isFavorite: false, lastCheckedAt: null },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'ID Poisoning (oversized ID > 128 chars)',
    collection: 'appCompras_lists',
    docId: 'a'.repeat(200),
    operation: 'create',
    payload: { id: 'a'.repeat(200), ownerId: 'attacker_uid', name: 'Bad', color: '#059669', order: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Invalid Hex Color Injection',
    collection: 'appCompras_lists',
    docId: 'lst_badcolor',
    operation: 'create',
    payload: { id: 'lst_badcolor', ownerId: 'attacker_uid', name: 'Test', color: 'red;alert(1)', order: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    collection: 'appCompras_lists',
    docId: 'lst_time',
    operation: 'create',
    payload: { id: 'lst_time', ownerId: 'attacker_uid', name: 'Test', color: '#2563EB', order: 1, createdAt: '2099-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable OwnerId Tampering on Update',
    collection: 'appCompras_products',
    docId: 'prd_1',
    operation: 'update',
    payload: { ownerId: 'other_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value Poisoning on Allowed Entry Quantity Field',
    collection: 'appCompras_entries',
    docId: 'lst_1__prd_1',
    operation: 'update',
    payload: { quantity: 'x'.repeat(41) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Blanket Collection Scrape Without Owner Filter',
    collection: 'appCompras_products',
    docId: '*',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Unauthorized Verified Google Account Access (non-owner email)',
    collection: 'appCompras_lists',
    docId: 'lst_other',
    operation: 'create',
    payload: { id: 'lst_other', ownerId: 'other_verified_uid', name: 'Intruso', color: '#059669', order: 0 },
    expected: 'PERMISSION_DENIED',
  },
];
