import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  db,
  isFirebaseConfigured,
  isTransientFirestoreUnavailable,
} from '../../../core/firebase/config';
import {
  registerAccentPersistenceHandler,
  syncAccentPresetFromCloud,
} from '../../../core/theme/accentThemes';
import { subscribeCrossTabStorage } from '../../../core/sync/offlineLwwQueue';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import type {
  HistorySortMode,
  PersistedView,
  ShoppingList,
  SortMode,
  SortPrefsMap,
  UserSettings,
  UserSettingsSnapshotMeta,
} from '../types/shopping';
import {
  arePersistedViewsEqual,
  areSortPrefsEqual,
  areStringArraysEqual,
  buildCompletePreferenceFields,
  getSavedAddListIds,
  LAST_ADD_LISTS_STORAGE_KEY,
  loadLocalFallbackPreferences,
  loadSortPrefsMap,
  resolveHistorySortMode,
  resolveSortMode,
  sanitizeLastAddListIds,
  sanitizeLastView,
  sanitizeSortPrefs,
  saveAddListIds,
  saveLastView,
  saveSortPrefsMap,
  SORT_PREFS_STORAGE_KEY,
  type UserSettingsPreferenceFields,
} from '../utils/viewPrefs';

interface UseSyncedPreferencesParams {
  user: User | null;
  lists: ShoppingList[];
  listsLoaded: boolean;
  settingsLoaded: boolean;
  serverSettingsSynced: boolean;
  serverListsSynced: boolean;
  cloudSettings: UserSettings;
  cloudSettingsMeta: UserSettingsSnapshotMeta;
}

/**
 * Manages the 4 cross-device synced user preferences (`accentPreset`, `sortPrefs`,
 * `lastAddListIds`, and startup-only `lastView`) backed by Firestore + synchronous
 * `localStorage` mirror cache.
 *
 * Automatically backfills any missing standard fields whenever writing to a
 * partial config document so every write satisfies strict `isValidSettings`
 * rules in both `dbcompras-dev` and `dbcompras`.
 */
export function useSyncedPreferences({
  user,
  lists,
  listsLoaded,
  settingsLoaded,
  serverSettingsSynced,
  serverListsSynced,
  cloudSettings,
  cloudSettingsMeta,
}: UseSyncedPreferencesParams) {
  const [sortPrefsState, setSortPrefsState] = useState<SortPrefsMap>(() => loadSortPrefsMap());
  const [lastAddListIdsState, setLastAddListIdsState] = useState<string[]>(() =>
    getSavedAddListIds()
  );

  const cloudSettingsRef = useRef(cloudSettings);
  cloudSettingsRef.current = cloudSettings;
  const cloudSettingsMetaRef = useRef(cloudSettingsMeta);
  cloudSettingsMetaRef.current = cloudSettingsMeta;
  const settingsLoadedRef = useRef(settingsLoaded);
  settingsLoadedRef.current = settingsLoaded;
  const listsRef = useRef(lists);
  listsRef.current = lists;
  const listsLoadedRef = useRef(listsLoaded);
  listsLoadedRef.current = listsLoaded;
  const sortPrefsRef = useRef(sortPrefsState);
  sortPrefsRef.current = sortPrefsState;

  const persistSettingsPatch = useCallback(
    (patch: Partial<UserSettingsPreferenceFields>) => {
      if (!isFirebaseConfigured || !user || !db) return;
      if (!settingsLoadedRef.current) return;

      const current = cloudSettingsRef.current;
      const meta = cloudSettingsMetaRef.current;
      const validListIds = listsLoadedRef.current
        ? new Set(listsRef.current.map((l) => l.id))
        : undefined;

      // Determine which fields actually changed compared to the synced server document
      const changed: Partial<UserSettingsPreferenceFields> = {};
      if (
        patch.accentPreset !== undefined &&
        (!meta.present.accentPreset || patch.accentPreset !== current.accentPreset)
      ) {
        changed.accentPreset = patch.accentPreset;
      }
      if (
        patch.sortPrefs !== undefined &&
        (!meta.present.sortPrefs || !areSortPrefsEqual(patch.sortPrefs, current.sortPrefs))
      ) {
        changed.sortPrefs = patch.sortPrefs;
      }
      if (
        patch.lastAddListIds !== undefined &&
        (!meta.present.lastAddListIds ||
          !areStringArraysEqual(patch.lastAddListIds, current.lastAddListIds))
      ) {
        changed.lastAddListIds = patch.lastAddListIds;
      }
      if (
        patch.lastView !== undefined &&
        (!meta.present.lastView || !arePersistedViewsEqual(patch.lastView, current.lastView))
      ) {
        changed.lastView = patch.lastView;
      }

      if (Object.keys(changed).length === 0) return;

      const configRef = doc(db, SHOPPING_COLLECTIONS.CONFIG, user.uid);
      const localFallback = loadLocalFallbackPreferences(validListIds);

      let writePromise: Promise<void>;
      if (!meta.exists) {
        const complete = buildCompletePreferenceFields({
          base: localFallback,
          patch: changed,
          validListIds,
        });
        writePromise = setDoc(configRef, {
          ownerId: user.uid,
          seededDefaults: listsRef.current.length > 0,
          ...complete,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (meta.needsBackfill) {
        // Backfill any missing standard fields in the same update so incoming()
        // satisfies strict 8-field isValidSettings rules on both databases.
        const complete = buildCompletePreferenceFields({
          base: {
            accentPreset: meta.present.accentPreset
              ? current.accentPreset
              : localFallback.accentPreset,
            sortPrefs: meta.present.sortPrefs ? current.sortPrefs : localFallback.sortPrefs,
            lastAddListIds: meta.present.lastAddListIds
              ? current.lastAddListIds
              : localFallback.lastAddListIds,
            lastView: meta.present.lastView ? current.lastView : localFallback.lastView,
          },
          patch: changed,
          validListIds,
        });
        writePromise = updateDoc(configRef, {
          ...complete,
          updatedAt: serverTimestamp(),
        });
      } else {
        writePromise = updateDoc(configRef, {
          ...changed,
          updatedAt: serverTimestamp(),
        });
      }

      // Fire-and-forget: localStorage mirror already updated synchronously,
      // IndexedDB queues offline writes, and rolling-deploy rule windows
      // never crash or block the shopping workspace.
      void writePromise.catch((err) => {
        if (!isTransientFirestoreUnavailable(err)) {
          console.warn(
            'User preference sync skipped (local cache remains active):',
            err instanceof Error ? err.message : String(err)
          );
        }
      });
    },
    [user]
  );

  // 1. Accent theme bidirectional sync (only overrides local cache if cloud has explicit value)
  useEffect(() => {
    if (!user) return;
    return registerAccentPersistenceHandler((preset) => {
      persistSettingsPatch({ accentPreset: preset });
    });
  }, [user, persistSettingsPatch]);

  useEffect(() => {
    if (!cloudSettingsMeta.present.accentPreset) return;
    syncAccentPresetFromCloud(cloudSettings.accentPreset);
  }, [cloudSettingsMeta.present.accentPreset, cloudSettings.accentPreset]);

  // 2. Per-view sort preferences live sync
  useEffect(() => {
    if (!cloudSettingsMeta.present.sortPrefs) return;
    setSortPrefsState((prev) => {
      if (areSortPrefsEqual(prev, cloudSettings.sortPrefs)) return prev;
      saveSortPrefsMap(cloudSettings.sortPrefs);
      return cloudSettings.sortPrefs;
    });
  }, [cloudSettingsMeta.present.sortPrefs, cloudSettings.sortPrefs]);

  // 3. Last add locations live sync (saved only when pressing Añadir)
  useEffect(() => {
    if (!cloudSettingsMeta.present.lastAddListIds) return;
    setLastAddListIdsState((prev) => {
      if (areStringArraysEqual(prev, cloudSettings.lastAddListIds)) return prev;
      if (cloudSettings.lastAddListIds.length > 0) {
        saveAddListIds(cloudSettings.lastAddListIds);
      }
      return cloudSettings.lastAddListIds;
    });
  }, [cloudSettingsMeta.present.lastAddListIds, cloudSettings.lastAddListIds]);

  // 4. Cross-tab storage sync for sort preferences & last-add locations
  useEffect(() => {
    return subscribeCrossTabStorage(
      [SORT_PREFS_STORAGE_KEY, LAST_ADD_LISTS_STORAGE_KEY],
      (changedKey) => {
        if (changedKey === null || changedKey === SORT_PREFS_STORAGE_KEY) {
          const nextSortPrefs = loadSortPrefsMap();
          setSortPrefsState((prev) => {
            if (areSortPrefsEqual(prev, nextSortPrefs)) return prev;
            sortPrefsRef.current = nextSortPrefs;
            return nextSortPrefs;
          });
        }
        if (changedKey === null || changedKey === LAST_ADD_LISTS_STORAGE_KEY) {
          const nextAddLists = getSavedAddListIds();
          setLastAddListIdsState((prev) =>
            areStringArraysEqual(prev, nextAddLists) ? prev : nextAddLists
          );
        }
      }
    );
  }, []);

  const getSortMode = useCallback(
    (scopeKey: string, fallback: SortMode = 'updatedAt'): SortMode =>
      resolveSortMode(sortPrefsState, scopeKey, fallback),
    [sortPrefsState]
  );

  const setSortMode = useCallback(
    (scopeKey: string, mode: SortMode) => {
      const validListIds = listsLoadedRef.current
        ? new Set(listsRef.current.map((l) => l.id))
        : undefined;
      const next = sanitizeSortPrefs({ ...sortPrefsRef.current, [scopeKey]: mode }, validListIds);
      sortPrefsRef.current = next;
      setSortPrefsState(next);
      saveSortPrefsMap(next);
      persistSettingsPatch({ sortPrefs: next });
    },
    [persistSettingsPatch]
  );

  const historySortMode = useMemo(() => resolveHistorySortMode(sortPrefsState), [sortPrefsState]);

  const setHistorySortMode = useCallback(
    (mode: HistorySortMode) => {
      const validListIds = listsLoadedRef.current
        ? new Set(listsRef.current.map((l) => l.id))
        : undefined;
      const next = sanitizeSortPrefs({ ...sortPrefsRef.current, history: mode }, validListIds);
      sortPrefsRef.current = next;
      setSortPrefsState(next);
      saveSortPrefsMap(next);
      persistSettingsPatch({ sortPrefs: next });
    },
    [persistSettingsPatch]
  );

  const saveLastAddListIds = useCallback(
    (listIds: readonly string[]) => {
      const validListIds = listsLoadedRef.current
        ? new Set(listsRef.current.map((l) => l.id))
        : undefined;
      const clean = sanitizeLastAddListIds(listIds, validListIds);
      if (clean.length === 0) return;
      setLastAddListIdsState(clean);
      saveAddListIds(clean);
      persistSettingsPatch({ lastAddListIds: clean });
    },
    [persistSettingsPatch]
  );

  const saveLastViewPreference = useCallback(
    (view: PersistedView) => {
      const safe = sanitizeLastView(view);
      if (!safe) return;
      saveLastView(safe);
      persistSettingsPatch({ lastView: safe });
    },
    [persistSettingsPatch]
  );

  // Only expose cloudLastView for startup hydration when Firestore explicitly had a valid lastView
  const cloudLastView: PersistedView | null = cloudSettingsMeta.present.lastView
    ? cloudSettings.lastView
    : null;
  const isInitialCloudViewReady = Boolean(user && serverSettingsSynced && serverListsSynced);

  return {
    getSortMode,
    setSortMode,
    historySortMode,
    setHistorySortMode,
    lastAddListIds: lastAddListIdsState,
    saveLastAddListIds,
    cloudLastView,
    isInitialCloudViewReady,
    saveLastViewPreference,
  };
}
