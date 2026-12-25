import { APP_CONFIG } from '../../../core/config/appConfig';
import {
  getDefaultAccentPreset,
  getStoredAccentPreset,
  normalizeAccentPreset,
  type AccentPresetId,
} from '../../../core/theme/accentThemes';
import {
  FIELD_LIMITS,
  type HistorySortMode,
  type PersistedView,
  type SortMode,
  type SortPrefsMap,
  type UserSettings,
  type UserSettingsPresence,
  type UserSettingsSnapshotMeta,
  type ViewTab,
} from '../types/shopping';

export type { PersistedView, SortPrefsMap };

const LAST_VIEW_STORAGE_KEY = `${APP_CONFIG.storagePrefix}last_view_v1`;
const SORT_PREFS_STORAGE_KEY = `${APP_CONFIG.storagePrefix}sort_prefs_v1`;
const LAST_ADD_LISTS_STORAGE_KEY = `${APP_CONFIG.storagePrefix}last_add_lists_v1`;

const FIXED_SORT_SCOPES = new Set(['todo', 'favorites', 'catalog']);

export type UserSettingsPreferenceFields = Pick<
  UserSettings,
  'accentPreset' | 'sortPrefs' | 'lastAddListIds' | 'lastView'
>;

export const EMPTY_SETTINGS_PRESENCE: UserSettingsPresence = {
  accentPreset: false,
  sortPrefs: false,
  lastAddListIds: false,
  lastView: false,
};

export const EMPTY_SETTINGS_META: UserSettingsSnapshotMeta = {
  exists: false,
  hasLegacyDefaultSort: false,
  needsBackfill: false,
  present: EMPTY_SETTINGS_PRESENCE,
};

function isValidSafeId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= FIELD_LIMITS.ID_MAX &&
    FIELD_LIMITS.SAFE_ID_REGEX.test(value)
  );
}

/**
 * Returns the canonical default UserSettings shape with compatible values
 * for every standard preference field.
 */
export function buildDefaultUserSettings(seededDefaults = false): UserSettings {
  return {
    seededDefaults,
    accentPreset: getDefaultAccentPreset(),
    sortPrefs: {},
    lastAddListIds: [],
    lastView: { tab: 'todo' },
  };
}

/**
 * Validates and normalizes a `lastView` payload from either localStorage or Firestore.
 */
export function sanitizeLastView(value: unknown): PersistedView | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<PersistedView> & { listId?: unknown };
  if (candidate.tab === 'list' && isValidSafeId(candidate.listId)) {
    return { tab: 'list', listId: candidate.listId };
  }
  if (candidate.tab === 'favorites') {
    return { tab: 'favorites' };
  }
  if (candidate.tab === 'todo') {
    return { tab: 'todo' };
  }
  return null;
}

/**
 * Validates, deduplicates, optionally prunes deleted locations, and caps
 * `sortPrefs` strictly within Firestore rule boundaries (`<= 50` entries).
 */
export function sanitizeSortPrefs(
  value: unknown,
  validListIds?: ReadonlySet<string>
): SortPrefsMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: SortPrefsMap = {};
  let count = 0;

  for (const [key, rawMode] of Object.entries(value as Record<string, unknown>)) {
    if (count >= FIELD_LIMITS.SETTINGS_MAP_MAX) break;
    if (key === 'history') {
      if (rawMode === 'lastCheckedAt' || rawMode === 'updatedAt' || rawMode === 'alpha') {
        result[key] = rawMode;
        count += 1;
      }
      continue;
    }
    if (FIXED_SORT_SCOPES.has(key)) {
      if (rawMode === 'updatedAt' || rawMode === 'alpha') {
        result[key] = rawMode;
        count += 1;
      }
      continue;
    }
    if (key.startsWith('list:')) {
      const listId = key.slice(5);
      if (
        isValidSafeId(listId) &&
        (!validListIds || validListIds.has(listId)) &&
        (rawMode === 'updatedAt' || rawMode === 'alpha')
      ) {
        result[key] = rawMode;
        count += 1;
      }
    }
  }

  return result;
}

/**
 * Validates, deduplicates, optionally filters by active lists, and caps
 * `lastAddListIds` strictly within Firestore rule boundaries (`<= 50` IDs).
 */
export function sanitizeLastAddListIds(
  value: unknown,
  validListIds?: ReadonlySet<string>
): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of value) {
    if (clean.length >= FIELD_LIMITS.SETTINGS_LIST_MAX) break;
    if (!isValidSafeId(item)) continue;
    if (validListIds && !validListIds.has(item)) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    clean.push(item);
  }
  return clean;
}

/**
 * Normalizes any raw Firestore `appCompras_settings/{uid}` document into a complete,
 * compatible `UserSettings` object plus metadata indicating whether any standard
 * field was missing (e.g. legacy production documents) and needs backfill on write.
 */
export function normalizeUserSettingsDoc(
  data: Record<string, unknown> | null | undefined
): { settings: UserSettings; meta: UserSettingsSnapshotMeta } {
  if (!data) {
    return {
      settings: buildDefaultUserSettings(false),
      meta: EMPTY_SETTINGS_META,
    };
  }

  const parsedAccent = normalizeAccentPreset(data.accentPreset);
  const hasValidSortPrefs =
    data.sortPrefs !== undefined &&
    data.sortPrefs !== null &&
    typeof data.sortPrefs === 'object' &&
    !Array.isArray(data.sortPrefs);
  const hasValidAddListIds = Array.isArray(data.lastAddListIds);
  const parsedLastView = sanitizeLastView(data.lastView);
  const hasLegacyDefaultSort = 'defaultSort' in data;

  const present: UserSettingsPresence = {
    accentPreset: parsedAccent !== null,
    sortPrefs: hasValidSortPrefs,
    lastAddListIds: hasValidAddListIds,
    lastView: parsedLastView !== null,
  };

  const settings: UserSettings = {
    seededDefaults: Boolean(data.seededDefaults),
    accentPreset: parsedAccent ?? getDefaultAccentPreset(),
    sortPrefs: hasValidSortPrefs ? sanitizeSortPrefs(data.sortPrefs) : {},
    lastAddListIds: hasValidAddListIds ? sanitizeLastAddListIds(data.lastAddListIds) : [],
    lastView: parsedLastView ?? { tab: 'todo' },
  };

  const needsBackfill =
    !present.accentPreset ||
    !present.sortPrefs ||
    !present.lastAddListIds ||
    !present.lastView ||
    hasLegacyDefaultSort;

  return {
    settings,
    meta: {
      exists: true,
      hasLegacyDefaultSort,
      needsBackfill,
      present,
    },
  };
}

/**
 * Builds the 4 standard preference fields with guaranteed valid defaults
 * (optionally seeding from the device's local cache and applying an override patch).
 */
export function buildCompletePreferenceFields(params?: {
  base?: Partial<UserSettingsPreferenceFields>;
  patch?: Partial<UserSettingsPreferenceFields>;
  validListIds?: ReadonlySet<string>;
}): UserSettingsPreferenceFields {
  const base = params?.base;
  const patch = params?.patch;
  const validListIds = params?.validListIds;

  const accentPreset: AccentPresetId =
    normalizeAccentPreset(patch?.accentPreset) ??
    normalizeAccentPreset(base?.accentPreset) ??
    getDefaultAccentPreset();

  const sortPrefs = sanitizeSortPrefs(
    patch?.sortPrefs !== undefined ? patch.sortPrefs : (base?.sortPrefs ?? {}),
    validListIds
  );

  const lastAddListIds = sanitizeLastAddListIds(
    patch?.lastAddListIds !== undefined ? patch.lastAddListIds : (base?.lastAddListIds ?? []),
    validListIds
  );

  const candidateView =
    sanitizeLastView(patch?.lastView) ?? sanitizeLastView(base?.lastView) ?? { tab: 'todo' };
  const lastView: PersistedView =
    candidateView.tab === 'list' && validListIds && !validListIds.has(candidateView.listId)
      ? { tab: 'todo' }
      : candidateView;

  return {
    accentPreset,
    sortPrefs,
    lastAddListIds,
    lastView,
  };
}

export function arePersistedViewsEqual(
  a: PersistedView | null | undefined,
  b: PersistedView | null | undefined
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.tab !== b.tab) return false;
  if (a.tab === 'list' && b.tab === 'list') {
    return a.listId === b.listId;
  }
  return true;
}

export function areSortPrefsEqual(
  a: SortPrefsMap | undefined,
  b: SortPrefsMap | undefined
): boolean {
  const keysA = Object.keys(a ?? {});
  const keysB = Object.keys(b ?? {});
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => (a ?? {})[k] === (b ?? {})[k]);
}

export function areStringArraysEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined
): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  return listA.every((val, idx) => val === listB[idx]);
}

export function resolveSortMode(
  map: SortPrefsMap,
  scopeKey: string,
  fallback: SortMode = 'updatedAt'
): SortMode {
  const value = map[scopeKey];
  if (value === 'alpha' || value === 'updatedAt') {
    return value;
  }
  return fallback;
}

export function resolveHistorySortMode(map: SortPrefsMap): HistorySortMode {
  const value = map['history'];
  if (value === 'lastCheckedAt' || value === 'updatedAt' || value === 'alpha') {
    return value;
  }
  return 'lastCheckedAt';
}

// =========================================================================
// Synchronous localStorage mirror cache (instant boot & offline fallback)
// =========================================================================
export function loadLastView(): { tab: ViewTab; listId: string | null } {
  try {
    if (typeof localStorage === 'undefined') return { tab: 'todo', listId: null };
    const raw = localStorage.getItem(LAST_VIEW_STORAGE_KEY);
    if (!raw) return { tab: 'todo', listId: null };
    const parsed = sanitizeLastView(JSON.parse(raw));
    if (!parsed) return { tab: 'todo', listId: null };
    return parsed.tab === 'list'
      ? { tab: 'list', listId: parsed.listId }
      : { tab: parsed.tab, listId: null };
  } catch {
    return { tab: 'todo', listId: null };
  }
}

export function loadPersistedLastView(): PersistedView {
  const loaded = loadLastView();
  if (loaded.tab === 'list' && loaded.listId) {
    return { tab: 'list', listId: loaded.listId };
  }
  if (loaded.tab === 'favorites') {
    return { tab: 'favorites' };
  }
  return { tab: 'todo' };
}

export function saveLastView(view: PersistedView): void {
  const safe = sanitizeLastView(view);
  if (!safe) return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LAST_VIEW_STORAGE_KEY, JSON.stringify(safe));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadSortPrefsMap(): SortPrefsMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(SORT_PREFS_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeSortPrefs(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveSortPrefsMap(next: SortPrefsMap): void {
  const safe = sanitizeSortPrefs(next);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SORT_PREFS_STORAGE_KEY, JSON.stringify(safe));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function getSavedSort(scopeKey: string, fallback: SortMode = 'updatedAt'): SortMode {
  return resolveSortMode(loadSortPrefsMap(), scopeKey, fallback);
}

export function saveSort(scopeKey: string, mode: SortMode): void {
  const current = loadSortPrefsMap();
  current[scopeKey] = mode;
  saveSortPrefsMap(current);
}

export function getSavedHistorySort(): HistorySortMode {
  return resolveHistorySortMode(loadSortPrefsMap());
}

export function saveHistorySort(mode: HistorySortMode): void {
  const current = loadSortPrefsMap();
  current['history'] = mode;
  saveSortPrefsMap(current);
}

export function getSavedAddListIds(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LAST_ADD_LISTS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeLastAddListIds(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveAddListIds(listIds: readonly string[]): void {
  const clean = sanitizeLastAddListIds(listIds);
  if (clean.length === 0) return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LAST_ADD_LISTS_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Reads all 4 preference fields from the device's local cache with guaranteed
 * schema-compliant defaults for clean creation or legacy document backfill.
 */
export function loadLocalFallbackPreferences(
  validListIds?: ReadonlySet<string>
): UserSettingsPreferenceFields {
  return buildCompletePreferenceFields({
    base: {
      accentPreset: getStoredAccentPreset(),
      sortPrefs: loadSortPrefsMap(),
      lastAddListIds: getSavedAddListIds(),
      lastView: loadPersistedLastView(),
    },
    validListIds,
  });
}
