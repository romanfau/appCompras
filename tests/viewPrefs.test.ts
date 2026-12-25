import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDefaultAccentPreset,
  normalizeAccentPreset,
  registerAccentPersistenceHandler,
  resetAccentPreset,
  setAccentPreset,
  syncAccentPresetFromCloud,
  type AccentPresetId,
} from '../src/core/theme/accentThemes';
import { FIELD_LIMITS } from '../src/features/shopping/types/shopping';
import {
  arePersistedViewsEqual,
  areSortPrefsEqual,
  areStringArraysEqual,
  buildCompletePreferenceFields,
  buildDefaultUserSettings,
  normalizeUserSettingsDoc,
  resolveHistorySortMode,
  resolveSortMode,
  sanitizeLastAddListIds,
  sanitizeLastView,
  sanitizeSortPrefs,
} from '../src/features/shopping/utils/viewPrefs';

test('sanitizeLastView validates tabs and list IDs strictly and rejects settings or poisoned IDs', () => {
  assert.deepEqual(sanitizeLastView({ tab: 'todo' }), { tab: 'todo' });
  assert.deepEqual(sanitizeLastView({ tab: 'favorites' }), { tab: 'favorites' });
  assert.deepEqual(sanitizeLastView({ tab: 'list', listId: 'lst_abc-123' }), {
    tab: 'list',
    listId: 'lst_abc-123',
  });

  // Never allow settings tab, missing listId, or invalid IDs
  assert.equal(sanitizeLastView({ tab: 'settings' }), null);
  assert.equal(sanitizeLastView({ tab: 'list' }), null);
  assert.equal(sanitizeLastView({ tab: 'list', listId: '' }), null);
  assert.equal(sanitizeLastView({ tab: 'list', listId: '../hack' }), null);
  assert.equal(sanitizeLastView({ tab: 'list', listId: 'a'.repeat(FIELD_LIMITS.ID_MAX + 1) }), null);
  assert.equal(sanitizeLastView(null), null);
  assert.equal(sanitizeLastView('todo'), null);
});

test('sanitizeSortPrefs enforces valid scopes, modes, list pruning, and max 50 entries bound', () => {
  const validLists = new Set(['lst_sanagus', 'lst_sejas']);
  const sanitized = sanitizeSortPrefs(
    {
      todo: 'alpha',
      favorites: 'updatedAt',
      catalog: 'alpha',
      history: 'lastCheckedAt',
      'list:lst_sanagus': 'alpha',
      'list:lst_deleted': 'alpha', // pruned by validLists
      'list:../bad': 'alpha', // invalid ID
      todo_bad: 'alpha', // unknown scope
      favorites_bad: 'lastCheckedAt',
      'list:lst_sejas': 'lastCheckedAt', // invalid mode for list scope
    },
    validLists
  );

  assert.deepEqual(sanitized, {
    todo: 'alpha',
    favorites: 'updatedAt',
    catalog: 'alpha',
    history: 'lastCheckedAt',
    'list:lst_sanagus': 'alpha',
  });

  assert.equal(resolveSortMode(sanitized, 'todo'), 'alpha');
  assert.equal(resolveSortMode(sanitized, 'list:lst_sejas'), 'updatedAt');
  assert.equal(resolveHistorySortMode(sanitized), 'lastCheckedAt');

  // Verify max map size cap (50 entries)
  const oversized: Record<string, string> = {};
  for (let i = 0; i < 80; i += 1) {
    oversized[`list:lst_${i}`] = 'alpha';
  }
  const capped = sanitizeSortPrefs(oversized);
  assert.equal(Object.keys(capped).length, FIELD_LIMITS.SETTINGS_MAP_MAX);
});

test('sanitizeLastAddListIds deduplicates, filters invalid/deleted IDs, and caps at 50 items', () => {
  const validLists = new Set(['lst_1', 'lst_2']);
  const clean = sanitizeLastAddListIds(
    ['lst_1', 'lst_1', 'lst_deleted', '../bad', 123, 'lst_2'],
    validLists
  );
  assert.deepEqual(clean, ['lst_1', 'lst_2']);

  const oversized = Array.from({ length: 80 }, (_, i) => `lst_${i}`);
  const capped = sanitizeLastAddListIds(oversized);
  assert.equal(capped.length, FIELD_LIMITS.SETTINGS_LIST_MAX);
});

test('preference equality helpers accurately detect no-op updates', () => {
  assert.equal(arePersistedViewsEqual({ tab: 'todo' }, { tab: 'todo' }), true);
  assert.equal(
    arePersistedViewsEqual({ tab: 'list', listId: 'lst_1' }, { tab: 'list', listId: 'lst_1' }),
    true
  );
  assert.equal(
    arePersistedViewsEqual({ tab: 'list', listId: 'lst_1' }, { tab: 'list', listId: 'lst_2' }),
    false
  );
  assert.equal(arePersistedViewsEqual({ tab: 'todo' }, null), false);

  assert.equal(
    areSortPrefsEqual({ todo: 'alpha', history: 'lastCheckedAt' }, { history: 'lastCheckedAt', todo: 'alpha' }),
    true
  );
  assert.equal(areSortPrefsEqual({ todo: 'alpha' }, { todo: 'updatedAt' }), false);

  assert.equal(areStringArraysEqual(['lst_1', 'lst_2'], ['lst_1', 'lst_2']), true);
  assert.equal(areStringArraysEqual(['lst_1', 'lst_2'], ['lst_2', 'lst_1']), false);
});

test('buildDefaultUserSettings and normalizeUserSettingsDoc supply compatible defaults for missing, legacy, and partial docs', () => {
  assert.deepEqual(buildDefaultUserSettings(), {
    seededDefaults: false,
    accentPreset: getDefaultAccentPreset(),
    sortPrefs: {},
    lastAddListIds: [],
    lastView: { tab: 'todo' },
  });

  // Non-existent Firestore doc
  const missing = normalizeUserSettingsDoc(null);
  assert.equal(missing.meta.exists, false);
  assert.equal(missing.meta.needsBackfill, false);
  assert.deepEqual(missing.settings, buildDefaultUserSettings(false));

  // Legacy production doc missing all 4 preference fields and carrying deprecated defaultSort
  const legacy = normalizeUserSettingsDoc({
    ownerId: 'uid_1',
    seededDefaults: true,
    defaultSort: 'alpha',
  });
  assert.equal(legacy.meta.exists, true);
  assert.equal(legacy.meta.hasLegacyDefaultSort, true);
  assert.equal(legacy.meta.needsBackfill, true);
  assert.deepEqual(legacy.meta.present, {
    accentPreset: false,
    sortPrefs: false,
    lastAddListIds: false,
    lastView: false,
  });
  assert.deepEqual(legacy.settings, {
    seededDefaults: true,
    accentPreset: getDefaultAccentPreset(),
    sortPrefs: {},
    lastAddListIds: [],
    lastView: { tab: 'todo' },
  });

  // Partial doc with legacy 'slate' accent and invalid lastView
  const partial = normalizeUserSettingsDoc({
    seededDefaults: true,
    accentPreset: 'slate',
    sortPrefs: { todo: 'alpha' },
    lastView: { tab: 'settings' },
  });
  assert.equal(partial.meta.needsBackfill, true);
  assert.equal(partial.meta.present.accentPreset, true);
  assert.equal(partial.meta.present.sortPrefs, true);
  assert.equal(partial.meta.present.lastAddListIds, false);
  assert.equal(partial.meta.present.lastView, false);
  assert.equal(partial.settings.accentPreset, 'black');
  assert.deepEqual(partial.settings.sortPrefs, { todo: 'alpha' });
  assert.deepEqual(partial.settings.lastAddListIds, []);
  assert.deepEqual(partial.settings.lastView, { tab: 'todo' });

  // Fully migrated doc does NOT trigger backfill
  const complete = normalizeUserSettingsDoc({
    seededDefaults: true,
    accentPreset: 'blue',
    sortPrefs: { todo: 'alpha' },
    lastAddListIds: ['lst_1'],
    lastView: { tab: 'list', listId: 'lst_1' },
  });
  assert.equal(complete.meta.exists, true);
  assert.equal(complete.meta.hasLegacyDefaultSort, false);
  assert.equal(complete.meta.needsBackfill, false);
  assert.deepEqual(complete.meta.present, {
    accentPreset: true,
    sortPrefs: true,
    lastAddListIds: true,
    lastView: true,
  });
  assert.equal(complete.settings.accentPreset, 'blue');
  assert.deepEqual(complete.settings.lastView, { tab: 'list', listId: 'lst_1' });
});

test('buildCompletePreferenceFields guarantees all 4 valid fields and prunes deleted list references', () => {
  const validLists = new Set(['lst_sanagus', 'lst_sejas']);
  const built = buildCompletePreferenceFields({
    base: {
      accentPreset: 'violet',
      sortPrefs: { todo: 'alpha', 'list:lst_deleted': 'alpha', 'list:lst_sanagus': 'alpha' },
      lastAddListIds: ['lst_deleted', 'lst_sejas'],
      lastView: { tab: 'list', listId: 'lst_deleted' },
    },
    patch: {
      accentPreset: 'blue',
    },
    validListIds: validLists,
  });

  assert.deepEqual(built, {
    accentPreset: 'blue',
    sortPrefs: { todo: 'alpha', 'list:lst_sanagus': 'alpha' },
    lastAddListIds: ['lst_sejas'],
    lastView: { tab: 'todo' },
  });

  // Empty input still produces all 4 schema-valid defaults
  assert.deepEqual(buildCompletePreferenceFields(), {
    accentPreset: getDefaultAccentPreset(),
    sortPrefs: {},
    lastAddListIds: [],
    lastView: { tab: 'todo' },
  });
});

test('accent theme cloud sync bridge persists user changes without echoing remote cloud updates', () => {
  const persistedCalls: AccentPresetId[] = [];
  const unregister = registerAccentPersistenceHandler((preset) => {
    persistedCalls.push(preset);
  });

  try {
    // Explicit user actions persist to cloud
    setAccentPreset('blue');
    resetAccentPreset();
    assert.deepEqual(persistedCalls, ['blue', getDefaultAccentPreset()]);

    // Remote cloud sync must NOT re-trigger persistence handler (prevents write loops)
    const synced = syncAccentPresetFromCloud('violet');
    assert.equal(synced, 'violet');
    assert.equal(normalizeAccentPreset('slate'), 'black');
    assert.equal(syncAccentPresetFromCloud('slate'), 'black');
    assert.equal(syncAccentPresetFromCloud('invalid_color'), null);
    assert.deepEqual(persistedCalls, ['blue', getDefaultAccentPreset()]);
  } finally {
    unregister();
  }
});
