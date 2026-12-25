import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isDevDatabase,
  isFirebaseConfigured,
  isTransientFirestoreUnavailable,
  OperationType,
  prodSyncSourceDb,
} from '../../../core/firebase/config';
import {
  clampPastTimestampMillis,
  commitChunkedBatches,
  commitFirestoreWrite,
  type BatchWriteOp,
} from '../../../core/firebase/firestoreHelpers';
import { useAppCore } from '../../../core/store/useAppCore';
import {
  registerAccentPersistenceHandler,
  syncAccentPresetFromCloud,
} from '../../../core/theme/accentThemes';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import { useShoppingSubscriptions } from '../hooks/useShoppingSubscriptions';
import { importShoppingBackupToFirestore } from '../services/backupImportService';
import { buildBackupJson, inspectShoppingBackupJson } from '../services/backupService';
import { syncProductionToDevelopment } from '../services/prodToDevSync';
import { seedShoppingSampleData } from '../services/sampleDataService';
import {
  DEFAULT_LOCATIONS,
  FIELD_LIMITS,
  type CatalogProduct,
  type HistorySortMode,
  type ListEntry,
  type PersistedView,
  type ShoppingList,
  type SortMode,
  type SortPrefsMap,
  type UserSettings,
} from '../types/shopping';
import {
  makeEntryId,
  makeSafeId,
  normalizeProductName,
  sanitizeHexColor,
  sanitizeName,
  sanitizeQuantity,
} from '../utils/normalize';
import {
  arePersistedViewsEqual,
  areSortPrefsEqual,
  areStringArraysEqual,
  getSavedAddListIds,
  loadSortPrefsMap,
  resolveHistorySortMode,
  resolveSortMode,
  sanitizeLastAddListIds,
  sanitizeLastView,
  sanitizeSortPrefs,
  saveAddListIds,
  saveLastView,
  saveSortPrefsMap,
} from '../utils/viewPrefs';

export interface AddProductInput {
  name: string;
  existingProductId?: string;
  listIds: string[];
  quantity?: string;
  isFavorite?: boolean;
}

interface ShoppingContextValue {
  // Domain loading & state
  isLoadingData: boolean;
  lists: ShoppingList[];
  products: CatalogProduct[];
  entries: ListEntry[];

  // Product & Entry actions
  addProductToLists: (input: AddProductInput) => Promise<{ ok: boolean; productId?: string }>;
  checkOffEntry: (entryId: string) => Promise<void>;
  updateEntryQuantity: (entryId: string, quantity: string) => Promise<void>;
  toggleFavorite: (productId: string) => Promise<void>;
  renameProduct: (productId: string, newName: string) => Promise<boolean>;
  deleteProductPermanently: (productId: string) => Promise<void>;

  // Location / List actions
  createList: (name: string, color: string) => Promise<ShoppingList | null>;
  updateList: (listId: string, updates: { name?: string; color?: string }) => Promise<boolean>;
  reorderList: (listId: string, direction: 'up' | 'down') => Promise<void>;
  deleteList: (listId: string) => Promise<void>;

  // Synced user preferences (Firestore + synchronous localStorage mirror cache)
  getSortMode: (scopeKey: string, fallback?: SortMode) => SortMode;
  setSortMode: (scopeKey: string, mode: SortMode) => void;
  historySortMode: HistorySortMode;
  setHistorySortMode: (mode: HistorySortMode) => void;
  lastAddListIds: string[];
  saveLastAddListIds: (listIds: readonly string[]) => void;
  cloudLastView: PersistedView | null;
  isInitialCloudViewReady: boolean;
  saveLastViewPreference: (view: PersistedView) => void;

  // Backup & Dev-only tools
  exportBackupJson: () => string;
  inspectBackupJson: typeof inspectShoppingBackupJson;
  importBackupJson: (jsonText: string) => Promise<{ ok: boolean; message: string }>;
  loadSampleData: () => Promise<void>;
  canSyncProdToDev: boolean;
  isSyncingProdToDev: boolean;
  syncProdToDev: () => Promise<{ ok: boolean; migrated: number; message: string }>;
}

const ShoppingContext = createContext<ShoppingContextValue | null>(null);

/**
 * Layer-2 domain store for the Shopping feature.
 * Consumes Layer-1 `useAppCore()` for authenticated user identity, toasts,
 * reconnection epoch, and global offline sync metadata reporting.
 */
export const ShoppingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    hasPendingWrites,
    databaseRestoring,
    listenerEpoch,
    retryConnection,
    setDatabaseRestoring,
    reportSyncMeta,
    resetSyncMeta,
    handleAsyncSyncError,
    pushToast,
  } = useAppCore();

  const [isSyncingProdToDev, setIsSyncingProdToDev] = useState(false);
  const [sortPrefsState, setSortPrefsState] = useState<SortPrefsMap>(() => loadSortPrefsMap());
  const [lastAddListIdsState, setLastAddListIdsState] = useState<string[]>(() =>
    getSavedAddListIds()
  );

  const seedingRef = useRef<boolean>(false);
  const syncRunningRef = useRef<boolean>(false);

  const handleUserSignedOut = useCallback(() => {
    seedingRef.current = false;
  }, []);

  const {
    cloudLists,
    cloudProducts,
    cloudEntries,
    cloudSettings,
    cloudSettingsExists,
    hasLegacyDefaultSort,
    cloudLoadedFlags,
    serverSyncedFlags,
  } = useShoppingSubscriptions({
    user,
    listenerEpoch,
    retryConnection,
    setDatabaseRestoring,
    reportSyncMeta,
    resetSyncMeta,
    onUserSignedOut: handleUserSignedOut,
  });

  // Live refs so preference write helpers stay stable and never write stale data
  const cloudSettingsRef = useRef(cloudSettings);
  cloudSettingsRef.current = cloudSettings;
  const cloudSettingsExistsRef = useRef(cloudSettingsExists);
  cloudSettingsExistsRef.current = cloudSettingsExists;
  const hasLegacyDefaultSortRef = useRef(hasLegacyDefaultSort);
  hasLegacyDefaultSortRef.current = hasLegacyDefaultSort;
  const cloudSettingsLoadedRef = useRef(cloudLoadedFlags.settings);
  cloudSettingsLoadedRef.current = cloudLoadedFlags.settings;
  const sortPrefsRef = useRef(sortPrefsState);
  sortPrefsRef.current = sortPrefsState;

  // =========================================================================
  // First-Run Default Locations Seeding (only after server state confirms empty)
  // =========================================================================
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !db || databaseRestoring) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (hasPendingWrites) return;
    if (
      !serverSyncedFlags.lists ||
      !serverSyncedFlags.products ||
      !serverSyncedFlags.entries ||
      !serverSyncedFlags.settings
    ) {
      return;
    }
    if (seedingRef.current || syncRunningRef.current) return;

    const shouldSeedDefaults = !cloudSettings.seededDefaults && cloudLists.length === 0;
    if (!shouldSeedDefaults) return;

    const uid = user.uid;
    seedingRef.current = true;
    const uidPrefix = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'usr';

    (async () => {
      try {
        const batch = writeBatch(db!);
        const settingsRef = doc(db!, SHOPPING_COLLECTIONS.SETTINGS, uid);
        if (cloudSettingsExistsRef.current) {
          batch.update(settingsRef, {
            seededDefaults: true,
            ...(hasLegacyDefaultSortRef.current ? { defaultSort: deleteField() } : {}),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(settingsRef, {
            ownerId: uid,
            seededDefaults: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        for (const def of DEFAULT_LOCATIONS) {
          const listId = `lst_${uidPrefix}_${def.slug}`;
          batch.set(doc(db!, SHOPPING_COLLECTIONS.LISTS, listId), {
            id: listId,
            ownerId: uid,
            name: def.name,
            color: def.color,
            order: def.order,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
      } catch (err) {
        seedingRef.current = false;
        if (isTransientFirestoreUnavailable(err)) {
          if (typeof navigator === 'undefined' || navigator.onLine) {
            setDatabaseRestoring(true);
          }
          return;
        }
        handleFirestoreError(err, OperationType.WRITE, SHOPPING_COLLECTIONS.LISTS);
      }
    })();
  }, [
    user,
    databaseRestoring,
    hasPendingWrites,
    serverSyncedFlags.lists,
    serverSyncedFlags.products,
    serverSyncedFlags.entries,
    serverSyncedFlags.settings,
    cloudSettings.seededDefaults,
    cloudLists.length,
    setDatabaseRestoring,
  ]);

  const lists = useMemo(
    () => [...cloudLists].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
    [cloudLists]
  );
  const listsRef = useRef(lists);
  listsRef.current = lists;
  const listsLoadedRef = useRef(cloudLoadedFlags.lists);
  listsLoadedRef.current = cloudLoadedFlags.lists;

  const products = cloudProducts;
  const entries = cloudEntries;
  const isLoadingData =
    Boolean(user) &&
    (!cloudLoadedFlags.lists || !cloudLoadedFlags.products || !cloudLoadedFlags.entries);

  // =========================================================================
  // Synced User Preferences (Firestore + synchronous localStorage mirror cache)
  // =========================================================================
  const persistSettingsPatch = useCallback(
    (
      patch: Partial<
        Pick<UserSettings, 'accentPreset' | 'sortPrefs' | 'lastAddListIds' | 'lastView'>
      >
    ) => {
      if (!isFirebaseConfigured || !user || !db) return;
      if (!cloudSettingsLoadedRef.current) return;

      const current = cloudSettingsRef.current;
      const filtered: Record<string, unknown> = {};

      if (patch.accentPreset !== undefined && patch.accentPreset !== current.accentPreset) {
        filtered.accentPreset = patch.accentPreset;
      }
      if (patch.sortPrefs !== undefined && !areSortPrefsEqual(patch.sortPrefs, current.sortPrefs)) {
        filtered.sortPrefs = patch.sortPrefs;
      }
      if (
        patch.lastAddListIds !== undefined &&
        !areStringArraysEqual(patch.lastAddListIds, current.lastAddListIds)
      ) {
        filtered.lastAddListIds = patch.lastAddListIds;
      }
      if (
        patch.lastView !== undefined &&
        !arePersistedViewsEqual(patch.lastView, current.lastView)
      ) {
        filtered.lastView = patch.lastView;
      }

      if (Object.keys(filtered).length === 0) return;

      const settingsRef = doc(db, SHOPPING_COLLECTIONS.SETTINGS, user.uid);
      const writePromise = cloudSettingsExistsRef.current
        ? updateDoc(settingsRef, {
            ...filtered,
            ...(hasLegacyDefaultSortRef.current ? { defaultSort: deleteField() } : {}),
            updatedAt: serverTimestamp(),
          })
        : setDoc(settingsRef, {
            ownerId: user.uid,
            seededDefaults: listsRef.current.length > 0,
            ...filtered,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

      // Fire-and-forget: localStorage mirror already updated synchronously,
      // IndexedDB queues offline writes, and rolling-deploy rule mismatches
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

  // 1. Accent theme bidirectional sync (only applies cloud value if present)
  useEffect(() => {
    if (!user) return;
    return registerAccentPersistenceHandler((preset) => {
      persistSettingsPatch({ accentPreset: preset });
    });
  }, [user, persistSettingsPatch]);

  useEffect(() => {
    if (!cloudSettings.accentPreset) return;
    syncAccentPresetFromCloud(cloudSettings.accentPreset);
  }, [cloudSettings.accentPreset]);

  // 2. Per-view sort preferences live sync
  useEffect(() => {
    if (!cloudSettings.sortPrefs) return;
    setSortPrefsState((prev) => {
      if (areSortPrefsEqual(prev, cloudSettings.sortPrefs)) return prev;
      saveSortPrefsMap(cloudSettings.sortPrefs!);
      return cloudSettings.sortPrefs!;
    });
  }, [cloudSettings.sortPrefs]);

  // 3. Last add locations live sync (saved only when pressing Añadir)
  useEffect(() => {
    if (!cloudSettings.lastAddListIds) return;
    setLastAddListIdsState((prev) => {
      if (areStringArraysEqual(prev, cloudSettings.lastAddListIds)) return prev;
      if (cloudSettings.lastAddListIds!.length > 0) {
        saveAddListIds(cloudSettings.lastAddListIds!);
      }
      return cloudSettings.lastAddListIds!;
    });
  }, [cloudSettings.lastAddListIds]);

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

  const historySortMode = useMemo(
    () => resolveHistorySortMode(sortPrefsState),
    [sortPrefsState]
  );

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

  const cloudLastView = cloudSettings.lastView ?? null;
  const isInitialCloudViewReady = Boolean(
    user && serverSyncedFlags.settings && serverSyncedFlags.lists
  );

  // =========================================================================
  // Locations (Lists) CRUD
  // =========================================================================
  const createList = useCallback(
    async (rawName: string, rawColor: string): Promise<ShoppingList | null> => {
      if (!user || !db) return null;
      const name = sanitizeName(rawName, FIELD_LIMITS.LIST_NAME_MAX);
      if (!name) {
        pushToast({ message: 'Escribe un nombre para la ubicación.', tone: 'warning' });
        return null;
      }
      const norm = normalizeProductName(name);
      if (lists.some((l) => normalizeProductName(l.name) === norm)) {
        pushToast({ message: `Ya existe una ubicación llamada "${name}".`, tone: 'warning' });
        return null;
      }
      const color = sanitizeHexColor(rawColor);
      const nextOrder =
        lists.length > 0 ? Math.min(10000, Math.max(...lists.map((l) => l.order)) + 1) : 0;

      const listId = makeSafeId('lst', user.uid);
      const now = Date.now();
      await commitFirestoreWrite(
        setDoc(doc(db, SHOPPING_COLLECTIONS.LISTS, listId), {
          id: listId,
          ownerId: user.uid,
          name,
          color,
          order: Math.floor(nextOrder),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        OperationType.CREATE,
        `${SHOPPING_COLLECTIONS.LISTS}/${listId}`,
        handleAsyncSyncError
      );
      pushToast({ message: `Ubicación "${name}" creada.`, tone: 'success' });
      return {
        id: listId,
        ownerId: user.uid,
        name,
        color,
        order: nextOrder,
        createdAt: now,
        updatedAt: now,
      };
    },
    [lists, user, pushToast, handleAsyncSyncError]
  );

  const updateList = useCallback(
    async (listId: string, updates: { name?: string; color?: string }): Promise<boolean> => {
      if (!user || !db) return false;
      const target = lists.find((l) => l.id === listId);
      if (!target) return false;

      const nextName =
        updates.name !== undefined
          ? sanitizeName(updates.name, FIELD_LIMITS.LIST_NAME_MAX)
          : target.name;
      if (!nextName) {
        pushToast({ message: 'El nombre de la ubicación no puede estar vacío.', tone: 'warning' });
        return false;
      }
      const norm = normalizeProductName(nextName);
      if (lists.some((l) => l.id !== listId && normalizeProductName(l.name) === norm)) {
        pushToast({ message: `Ya existe otra ubicación llamada "${nextName}".`, tone: 'warning' });
        return false;
      }
      const nextColor =
        updates.color !== undefined ? sanitizeHexColor(updates.color) : target.color;

      await commitFirestoreWrite(
        updateDoc(doc(db, SHOPPING_COLLECTIONS.LISTS, listId), {
          name: nextName,
          color: nextColor,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${SHOPPING_COLLECTIONS.LISTS}/${listId}`,
        handleAsyncSyncError
      );
      pushToast({ message: `Ubicación "${nextName}" actualizada.`, tone: 'success' });
      return true;
    },
    [lists, user, pushToast, handleAsyncSyncError]
  );

  const reorderList = useCallback(
    async (listId: string, direction: 'up' | 'down') => {
      if (!user || !db) return;
      const idx = lists.findIndex((l) => l.id === listId);
      if (idx === -1) return;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= lists.length) return;

      const reordered = [...lists];
      [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];

      const ops: BatchWriteOp[] = [];
      reordered.forEach((item, index) => {
        if (item.order !== index) {
          ops.push((batch) =>
            batch.update(doc(db!, SHOPPING_COLLECTIONS.LISTS, item.id), {
              order: index,
              updatedAt: serverTimestamp(),
            })
          );
        }
      });
      await commitChunkedBatches(db, ops, {
        operationType: OperationType.UPDATE,
        path: SHOPPING_COLLECTIONS.LISTS,
        onAsyncError: handleAsyncSyncError,
      });
    },
    [lists, user, handleAsyncSyncError]
  );

  const deleteList = useCallback(
    async (listId: string) => {
      if (!user || !db) return;
      const target = lists.find((l) => l.id === listId);
      if (!target) return;

      const ops: BatchWriteOp[] = [
        ...entries
          .filter((e) => e.listId === listId)
          .map(
            (e): BatchWriteOp =>
              (batch) => batch.delete(doc(db!, SHOPPING_COLLECTIONS.ENTRIES, e.id))
          ),
        (batch) => batch.delete(doc(db!, SHOPPING_COLLECTIONS.LISTS, listId)),
      ];

      await commitChunkedBatches(db, ops, {
        operationType: OperationType.DELETE,
        path: `${SHOPPING_COLLECTIONS.LISTS}/${listId}`,
        onAsyncError: handleAsyncSyncError,
      });
      pushToast({ message: `Ubicación "${target.name}" eliminada.`, tone: 'neutral' });
    },
    [lists, entries, user, pushToast, handleAsyncSyncError]
  );

  // =========================================================================
  // Products & Active Entries CRUD
  // =========================================================================
  const addProductToLists = useCallback(
    async (input: AddProductInput): Promise<{ ok: boolean; productId?: string }> => {
      if (!user || !db) return { ok: false };
      const validListIds = Array.from(
        new Set(input.listIds.filter((id) => lists.some((l) => l.id === id)))
      );
      if (validListIds.length === 0) {
        pushToast({
          message: 'Selecciona al menos una ubicación real (no puede quedar solo en Todo).',
          tone: 'warning',
        });
        return { ok: false };
      }

      const cleanedName = sanitizeName(input.name, FIELD_LIMITS.PRODUCT_NAME_MAX);
      const normalized = normalizeProductName(cleanedName);
      if (!cleanedName || !normalized) {
        pushToast({ message: 'Escribe el nombre del producto.', tone: 'warning' });
        return { ok: false };
      }

      const quantity = sanitizeQuantity(input.quantity);

      const existingProduct =
        (input.existingProductId
          ? products.find((p) => p.id === input.existingProductId)
          : undefined) || products.find((p) => p.normalizedName === normalized);

      const resolvedProductId = existingProduct?.id ?? makeSafeId('prd', user.uid);
      const resolvedProductName = existingProduct?.name ?? cleanedName;

      const toCreateListIds: string[] = [];
      const toUpdateEntries: ListEntry[] = [];
      const alreadySameListNames: string[] = [];
      const updatedListNames: string[] = [];
      const addedListNames: string[] = [];

      for (const listId of validListIds) {
        const listName = lists.find((l) => l.id === listId)?.name ?? listId;
        const existingEntry = entries.find(
          (e) => e.listId === listId && e.productId === resolvedProductId
        );
        if (existingEntry) {
          if (
            existingEntry.quantity !== quantity &&
            input.quantity !== undefined &&
            input.quantity.trim() !== ''
          ) {
            toUpdateEntries.push(existingEntry);
            updatedListNames.push(listName);
          } else {
            alreadySameListNames.push(listName);
          }
        } else {
          toCreateListIds.push(listId);
          addedListNames.push(listName);
        }
      }

      const batch = writeBatch(db);
      let hasWrites = false;

      if (!existingProduct) {
        batch.set(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, resolvedProductId), {
          id: resolvedProductId,
          ownerId: user.uid,
          name: cleanedName,
          normalizedName: normalized,
          isFavorite: Boolean(input.isFavorite),
          lastCheckedAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      } else if (
        input.isFavorite !== undefined &&
        input.isFavorite !== existingProduct.isFavorite
      ) {
        batch.update(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, resolvedProductId), {
          isFavorite: input.isFavorite,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      for (const listId of toCreateListIds) {
        const entryId = makeEntryId(listId, resolvedProductId);
        batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, entryId), {
          id: entryId,
          ownerId: user.uid,
          listId,
          productId: resolvedProductId,
          quantity,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      for (const existingEntry of toUpdateEntries) {
        batch.update(doc(db, SHOPPING_COLLECTIONS.ENTRIES, existingEntry.id), {
          quantity,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      if (hasWrites) {
        await commitFirestoreWrite(
          batch.commit(),
          OperationType.WRITE,
          SHOPPING_COLLECTIONS.ENTRIES,
          handleAsyncSyncError
        );
      }

      if (
        addedListNames.length > 0 &&
        updatedListNames.length === 0 &&
        alreadySameListNames.length === 0
      ) {
        pushToast({
          message: `"${resolvedProductName}" añadido a ${addedListNames.join(', ')}.`,
          tone: 'success',
        });
      } else if (addedListNames.length === 0 && updatedListNames.length > 0) {
        pushToast({
          message: `"${resolvedProductName}" ya estaba en ${updatedListNames.join(', ')} — cantidad actualizada a ${quantity}.`,
          tone: 'neutral',
        });
      } else if (addedListNames.length === 0 && alreadySameListNames.length > 0) {
        pushToast({
          message: `"${resolvedProductName}" ya estaba pendiente en ${alreadySameListNames.join(', ')}.`,
          tone: 'warning',
        });
      } else {
        const parts: string[] = [];
        if (addedListNames.length > 0) parts.push(`añadido a ${addedListNames.join(', ')}`);
        if (updatedListNames.length > 0) parts.push(`actualizado en ${updatedListNames.join(', ')}`);
        if (alreadySameListNames.length > 0) parts.push(`ya en ${alreadySameListNames.join(', ')}`);
        pushToast({ message: `"${resolvedProductName}": ${parts.join(' · ')}.`, tone: 'neutral' });
      }

      return { ok: true, productId: resolvedProductId };
    },
    [lists, products, entries, user, pushToast, handleAsyncSyncError]
  );

  const undoCheckOff = useCallback(
    async (snapshotEntry: ListEntry, previousLastCheckedAt: number | null) => {
      if (!user || !db) return;
      const batch = writeBatch(db);
      batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, snapshotEntry.id), {
        id: snapshotEntry.id,
        ownerId: user.uid,
        listId: snapshotEntry.listId,
        productId: snapshotEntry.productId,
        quantity: sanitizeQuantity(snapshotEntry.quantity),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, snapshotEntry.productId), {
        lastCheckedAt:
          previousLastCheckedAt !== null
            ? Timestamp.fromMillis(clampPastTimestampMillis(previousLastCheckedAt))
            : null,
        updatedAt: serverTimestamp(),
      });
      await commitFirestoreWrite(
        batch.commit(),
        OperationType.WRITE,
        `${SHOPPING_COLLECTIONS.ENTRIES}/${snapshotEntry.id}`,
        handleAsyncSyncError
      );
    },
    [user, handleAsyncSyncError]
  );

  const checkOffEntry = useCallback(
    async (entryId: string) => {
      if (!user || !db) return;
      const targetEntry = entries.find((e) => e.id === entryId);
      if (!targetEntry) return;

      const product = products.find((p) => p.id === targetEntry.productId);
      const list = lists.find((l) => l.id === targetEntry.listId);
      const previousLastCheckedAt = product?.lastCheckedAt ?? null;

      const batch = writeBatch(db);
      batch.delete(doc(db, SHOPPING_COLLECTIONS.ENTRIES, entryId));
      if (product) {
        batch.update(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, product.id), {
          lastCheckedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await commitFirestoreWrite(
        batch.commit(),
        OperationType.DELETE,
        `${SHOPPING_COLLECTIONS.ENTRIES}/${entryId}`,
        handleAsyncSyncError
      );

      pushToast(
        {
          message: `Comprado "${product?.name ?? 'Producto'}"${list ? ` (${list.name})` : ''}`,
          tone: 'neutral',
          undoLabel: 'Deshacer',
          onUndo: () => void undoCheckOff(targetEntry, previousLastCheckedAt),
        },
        4500
      );
    },
    [entries, products, lists, user, pushToast, undoCheckOff, handleAsyncSyncError]
  );

  const updateEntryQuantity = useCallback(
    async (entryId: string, rawQuantity: string) => {
      if (!user || !db) return;
      const target = entries.find((e) => e.id === entryId);
      if (!target) return;
      const quantity = sanitizeQuantity(rawQuantity);
      if (quantity === target.quantity) return;

      await commitFirestoreWrite(
        updateDoc(doc(db, SHOPPING_COLLECTIONS.ENTRIES, entryId), {
          quantity,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${SHOPPING_COLLECTIONS.ENTRIES}/${entryId}`,
        handleAsyncSyncError
      );
    },
    [entries, user, handleAsyncSyncError]
  );

  const toggleFavorite = useCallback(
    async (productId: string) => {
      if (!user || !db) return;
      const product = products.find((p) => p.id === productId);
      if (!product) return;

      await commitFirestoreWrite(
        updateDoc(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, productId), {
          isFavorite: !product.isFavorite,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${SHOPPING_COLLECTIONS.PRODUCTS}/${productId}`,
        handleAsyncSyncError
      );
    },
    [products, user, handleAsyncSyncError]
  );

  const renameProduct = useCallback(
    async (productId: string, rawNewName: string): Promise<boolean> => {
      if (!user || !db) return false;
      const product = products.find((p) => p.id === productId);
      if (!product) return false;
      const cleanedName = sanitizeName(rawNewName, FIELD_LIMITS.PRODUCT_NAME_MAX);
      const normalizedName = normalizeProductName(cleanedName);
      if (!cleanedName || !normalizedName) {
        pushToast({ message: 'El nombre del producto no puede quedar vacío.', tone: 'warning' });
        return false;
      }
      const duplicate = products.find(
        (p) => p.id !== productId && p.normalizedName === normalizedName
      );
      if (duplicate) {
        pushToast({
          message: `Ya existe "${duplicate.name}" en el catálogo. Evitamos duplicados.`,
          tone: 'warning',
        });
        return false;
      }

      await commitFirestoreWrite(
        updateDoc(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, productId), {
          name: cleanedName,
          normalizedName,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${SHOPPING_COLLECTIONS.PRODUCTS}/${productId}`,
        handleAsyncSyncError
      );
      pushToast({ message: `Producto renombrado a "${cleanedName}".`, tone: 'success' });
      return true;
    },
    [products, user, pushToast, handleAsyncSyncError]
  );

  const deleteProductPermanently = useCallback(
    async (productId: string) => {
      if (!user || !db) return;
      const product = products.find((p) => p.id === productId);
      if (!product) return;

      const ops: BatchWriteOp[] = [
        ...entries
          .filter((e) => e.productId === productId)
          .map(
            (e): BatchWriteOp =>
              (batch) => batch.delete(doc(db!, SHOPPING_COLLECTIONS.ENTRIES, e.id))
          ),
        (batch) => batch.delete(doc(db!, SHOPPING_COLLECTIONS.PRODUCTS, productId)),
      ];

      await commitChunkedBatches(db, ops, {
        operationType: OperationType.DELETE,
        path: `${SHOPPING_COLLECTIONS.PRODUCTS}/${productId}`,
        onAsyncError: handleAsyncSyncError,
      });
      pushToast({
        message: `"${product.name}" eliminado definitivamente del catálogo y listas.`,
        tone: 'neutral',
      });
    },
    [products, entries, user, pushToast, handleAsyncSyncError]
  );

  // =========================================================================
  // Backup & Dev-Only Maintenance Tools
  // =========================================================================
  const exportBackupJson = useCallback(
    (): string => buildBackupJson({ lists, products, entries }),
    [lists, products, entries]
  );

  const importBackupJson = useCallback(
    async (jsonText: string): Promise<{ ok: boolean; message: string }> => {
      if (!user || !db) {
        return { ok: false, message: 'Debes iniciar sesión para importar datos.' };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return {
          ok: false,
          message: 'Conéctate a internet para importar una copia de seguridad.',
        };
      }

      const result = await importShoppingBackupToFirestore({
        db,
        uid: user.uid,
        jsonText,
        existingLists: lists,
        existingProducts: products,
        existingEntries: entries,
      });
      if (result.ok) {
        pushToast({ message: result.message, tone: 'success' });
      }
      return result;
    },
    [lists, products, entries, user, pushToast]
  );

  const syncProdToDev = useCallback(async () => {
    if (!user || !db || !prodSyncSourceDb) {
      return { ok: false, migrated: 0, message: 'No hay base de producción origen configurada.' };
    }
    if (syncRunningRef.current) {
      return { ok: false, migrated: 0, message: 'Copia de datos ya en curso.' };
    }

    syncRunningRef.current = true;
    setIsSyncingProdToDev(true);
    try {
      const result = await syncProductionToDevelopment({
        uid: user.uid,
        targetDb: db,
        source: prodSyncSourceDb,
      });
      if (result.transientError && (typeof navigator === 'undefined' || navigator.onLine)) {
        setDatabaseRestoring(true);
      }
      pushToast(
        {
          message: result.message,
          tone: result.ok
            ? result.migrated > 0
              ? 'success'
              : 'neutral'
            : result.transientError
              ? 'warning'
              : 'error',
        },
        6000
      );
      return { ok: result.ok, migrated: result.migrated, message: result.message };
    } finally {
      syncRunningRef.current = false;
      setIsSyncingProdToDev(false);
    }
  }, [user, pushToast, setDatabaseRestoring]);

  const loadSampleData = useCallback(async () => {
    if (!isDevDatabase || !user || !db) return;
    const res = await seedShoppingSampleData({
      db,
      uid: user.uid,
      lists,
      products,
      entries,
      onAsyncError: handleAsyncSyncError,
    });
    if (res.reason === 'no-lists') {
      pushToast({ message: 'Crea al menos una ubicación primero.', tone: 'warning' });
    } else if (res.ok) {
      pushToast({ message: 'Datos de ejemplo cargados.', tone: 'success' });
    }
  }, [lists, products, entries, user, pushToast, handleAsyncSyncError]);

  const value = useMemo<ShoppingContextValue>(
    () => ({
      isLoadingData,
      lists,
      products,
      entries,
      addProductToLists,
      checkOffEntry,
      updateEntryQuantity,
      toggleFavorite,
      renameProduct,
      deleteProductPermanently,
      createList,
      updateList,
      reorderList,
      deleteList,
      getSortMode,
      setSortMode,
      historySortMode,
      setHistorySortMode,
      lastAddListIds: lastAddListIdsState,
      saveLastAddListIds,
      cloudLastView,
      isInitialCloudViewReady,
      saveLastViewPreference,
      exportBackupJson,
      inspectBackupJson: inspectShoppingBackupJson,
      importBackupJson,
      loadSampleData,
      canSyncProdToDev: Boolean(isDevDatabase && prodSyncSourceDb),
      isSyncingProdToDev,
      syncProdToDev,
    }),
    [
      isLoadingData,
      lists,
      products,
      entries,
      addProductToLists,
      checkOffEntry,
      updateEntryQuantity,
      toggleFavorite,
      renameProduct,
      deleteProductPermanently,
      createList,
      updateList,
      reorderList,
      deleteList,
      getSortMode,
      setSortMode,
      historySortMode,
      setHistorySortMode,
      lastAddListIdsState,
      saveLastAddListIds,
      cloudLastView,
      isInitialCloudViewReady,
      saveLastViewPreference,
      exportBackupJson,
      importBackupJson,
      loadSampleData,
      isSyncingProdToDev,
      syncProdToDev,
    ]
  );

  return <ShoppingContext.Provider value={value}>{children}</ShoppingContext.Provider>;
};

export function useShoppingStore(): ShoppingContextValue {
  const ctx = useContext(ShoppingContext);
  if (!ctx) {
    throw new Error('useShoppingStore debe usarse dentro de ShoppingProvider');
  }
  return ctx;
}
