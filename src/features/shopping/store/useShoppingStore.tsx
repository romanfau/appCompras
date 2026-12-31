import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  doc,
  enableNetwork,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  firestoreDatabaseId,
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
  enqueueLwwMutation,
  readLwwQueue,
  subscribeCrossTabStorage,
} from '../../../core/sync/offlineLwwQueue';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import { useShoppingSubscriptions } from '../hooks/useShoppingSubscriptions';
import { useSyncedPreferences } from '../hooks/useSyncedPreferences';
import { importShoppingBackupToFirestore } from '../services/backupImportService';
import { buildBackupJson, inspectShoppingBackupJson } from '../services/backupService';
import { flushShoppingOfflineQueue } from '../services/offlineSyncService';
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
} from '../types/shopping';
import {
  makeEntryId,
  makeSafeId,
  normalizeProductName,
  sanitizeComment,
  sanitizeHexColor,
  sanitizeName,
  sanitizeQuantity,
} from '../utils/normalize';
import { planEntryLocationsUpdate } from '../utils/entryLocations';
import {
  applyOfflineMutationsToState,
  buildOfflineQueueLockKey,
  buildOfflineQueueStorageKey,
  compactShoppingQueue,
  createOfflineMutationId,
  type ShoppingOfflineMutation,
} from '../utils/offlineQueue';
import { buildCompletePreferenceFields, loadLocalFallbackPreferences } from '../utils/viewPrefs';

export interface AddProductInput {
  name: string;
  existingProductId?: string;
  listIds: string[];
  quantity?: string;
  comment?: string;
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
  updateEntryLocations: (params: {
    entryId: string;
    targetListIds: readonly string[];
    quantity: string;
    comment?: string;
  }) => Promise<boolean>;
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

  // Offline LWW queue status & manual sync
  offlinePendingCount: number;
  isSyncingOfflineQueue: boolean;
  syncOfflineQueueNow: () => Promise<void>;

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
  const [offlineQueue, setOfflineQueue] = useState<ShoppingOfflineMutation[]>([]);
  const [isSyncingOfflineQueue, setIsSyncingOfflineQueue] = useState(false);
  const [onlineSignalEpoch, setOnlineSignalEpoch] = useState(0);

  const seedingRef = useRef<boolean>(false);
  const syncRunningRef = useRef<boolean>(false);
  const flushingQueueRef = useRef<boolean>(false);
  const tabOwnerIdRef = useRef<string>(createOfflineMutationId());

  const offlineQueueKey = useMemo(
    () => (user ? buildOfflineQueueStorageKey(firestoreDatabaseId, user.uid) : null),
    [user]
  );
  const offlineLockKey = useMemo(
    () => (user ? buildOfflineQueueLockKey(firestoreDatabaseId, user.uid) : null),
    [user]
  );

  const isClientOffline = () => typeof navigator !== 'undefined' && !navigator.onLine;

  const enqueueOffline = useCallback(
    (mutation: ShoppingOfflineMutation) => {
      if (!offlineQueueKey) return;
      const updated = enqueueLwwMutation(offlineQueueKey, mutation, compactShoppingQueue);
      setOfflineQueue(updated);
    },
    [offlineQueueKey]
  );

  const handleUserSignedOut = useCallback(() => {
    seedingRef.current = false;
    setOfflineQueue([]);
  }, []);

  // Load persisted LWW offline queue & sync changes across open browser tabs via storage events
  useEffect(() => {
    if (!offlineQueueKey) {
      setOfflineQueue([]);
      return;
    }
    setOfflineQueue(readLwwQueue<ShoppingOfflineMutation>(offlineQueueKey));
    return subscribeCrossTabStorage([offlineQueueKey], () => {
      setOfflineQueue(readLwwQueue<ShoppingOfflineMutation>(offlineQueueKey));
    });
  }, [offlineQueueKey]);

  // Surface pending LWW offline queue writes to global connectivity status & sign-out guards
  useEffect(() => {
    reportSyncMeta('offline_lww_queue', {
      hasPendingWrites: offlineQueue.length > 0,
      isFromCache: offlineQueue.length > 0,
    });
  }, [offlineQueue.length, reportSyncMeta]);

  // Trigger reconnection replay immediately when browser regains connectivity
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setOnlineSignalEpoch((prev) => prev + 1);
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  const {
    cloudLists,
    cloudProducts,
    cloudEntries,
    cloudSettings,
    cloudSettingsMeta,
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

  // Flush queued LWW offline mutations against fresh server state once online
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !db || !offlineQueueKey || !offlineLockKey) return;
    if (offlineQueue.length === 0) return;
    if (databaseRestoring || syncRunningRef.current || flushingQueueRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (
      !serverSyncedFlags.lists ||
      !serverSyncedFlags.products ||
      !serverSyncedFlags.entries
    ) {
      return;
    }

    let cancelled = false;
    flushingQueueRef.current = true;
    setIsSyncingOfflineQueue(true);

    void flushShoppingOfflineQueue({
      db,
      uid: user.uid,
      storageKey: offlineQueueKey,
      lockKey: offlineLockKey,
      ownerId: tabOwnerIdRef.current,
      onQueueChanged: (remaining) => {
        if (!cancelled) {
          setOfflineQueue(remaining);
        }
      },
    })
      .then((summary) => {
        if (cancelled) return;
        if (summary.skippedStale > 0) {
          pushToast(
            {
              message:
                summary.skippedStale === 1
                  ? 'Resolución LWW: 1 cambio sin conexión se omitió porque existía una edición más reciente en la nube.'
                  : `Resolución LWW: ${summary.skippedStale} cambios sin conexión se omitieron por existir ediciones más recientes en la nube.`,
              tone: 'warning',
            },
            5500
          );
        }
      })
      .finally(() => {
        flushingQueueRef.current = false;
        setIsSyncingOfflineQueue(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    user,
    offlineQueueKey,
    offlineLockKey,
    offlineQueue.length,
    databaseRestoring,
    onlineSignalEpoch,
    serverSyncedFlags.lists,
    serverSyncedFlags.products,
    serverSyncedFlags.entries,
    pushToast,
  ]);

  const syncOfflineQueueNow = useCallback(async () => {
    if (!isFirebaseConfigured || !user || !db || !offlineQueueKey || !offlineLockKey) return;
    if (isClientOffline()) {
      pushToast({
        message: 'Sin conexión a internet. Los cambios se sincronizarán al recuperar cobertura.',
        tone: 'warning',
      });
      return;
    }
    if (flushingQueueRef.current) return;

    const currentQueue = readLwwQueue<ShoppingOfflineMutation>(offlineQueueKey);
    setOfflineQueue(currentQueue);

    flushingQueueRef.current = true;
    setIsSyncingOfflineQueue(true);
    try {
      await enableNetwork(db).catch(() => {
        // Ignore if network is already active
      });

      if (currentQueue.length === 0) {
        if (databaseRestoring) {
          retryConnection();
        }
        pushToast({
          message: 'Cola offline Last-Write-Wins al día. No hay cambios pendientes.',
          tone: 'neutral',
        });
        return;
      }

      const summary = await flushShoppingOfflineQueue({
        db,
        uid: user.uid,
        storageKey: offlineQueueKey,
        lockKey: offlineLockKey,
        ownerId: tabOwnerIdRef.current,
        onQueueChanged: (remaining) => setOfflineQueue(remaining),
      });

      if (summary.abortedOffline) {
        pushToast({
          message: 'No se pudo completar la sincronización por falta de conexión.',
          tone: 'warning',
        });
      } else if (!summary.acquiredLock) {
        pushToast({
          message: 'Otra pestaña ya está sincronizando la cola offline.',
          tone: 'neutral',
        });
      } else if (summary.skippedStale > 0) {
        pushToast(
          {
            message: `Sincronización LWW completada: ${summary.applied} aplicado(s) y ${summary.skippedStale} omitido(s) por edición más reciente en la nube.`,
            tone: 'warning',
          },
          5500
        );
      } else if (summary.applied > 0) {
        pushToast({
          message:
            summary.applied === 1
              ? 'Sincronizado 1 cambio pendiente con Firebase.'
              : `Sincronizados ${summary.applied} cambios pendientes con Firebase.`,
          tone: 'success',
        });
      } else {
        pushToast({
          message: 'Cola offline Last-Write-Wins verificada y al día.',
          tone: 'neutral',
        });
      }
    } finally {
      flushingQueueRef.current = false;
      setIsSyncingOfflineQueue(false);
    }
  }, [user, offlineQueueKey, offlineLockKey, databaseRestoring, retryConnection, pushToast]);

  const cloudSettingsRef = useRef(cloudSettings);
  cloudSettingsRef.current = cloudSettings;
  const cloudSettingsMetaRef = useRef(cloudSettingsMeta);
  cloudSettingsMetaRef.current = cloudSettingsMeta;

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
    const seededListIds = DEFAULT_LOCATIONS.map((def) => `lst_${uidPrefix}_${def.slug}`);
    const seededListIdSet = new Set(seededListIds);

    (async () => {
      try {
        const batch = writeBatch(db!);
        const configRef = doc(db!, SHOPPING_COLLECTIONS.CONFIG, uid);
        const meta = cloudSettingsMetaRef.current;
        const current = cloudSettingsRef.current;
        const localFallback = loadLocalFallbackPreferences(seededListIdSet);

        if (meta.exists) {
          const backfillFields = meta.needsBackfill
            ? buildCompletePreferenceFields({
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
                validListIds: seededListIdSet,
              })
            : {};

          batch.update(configRef, {
            seededDefaults: true,
            ...backfillFields,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(configRef, {
            ownerId: uid,
            seededDefaults: true,
            ...localFallback,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        DEFAULT_LOCATIONS.forEach((def, idx) => {
          const listId = seededListIds[idx];
          batch.set(doc(db!, SHOPPING_COLLECTIONS.LISTS, listId), {
            id: listId,
            ownerId: uid,
            name: def.name,
            color: def.color,
            order: def.order,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });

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

  const effectiveState = useMemo(
    () =>
      applyOfflineMutationsToState(
        { lists: cloudLists, products: cloudProducts, entries: cloudEntries },
        offlineQueue,
        user?.uid ?? ''
      ),
    [cloudLists, cloudProducts, cloudEntries, offlineQueue, user?.uid]
  );

  const lists = useMemo(
    () => [...effectiveState.lists].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
    [effectiveState.lists]
  );

  const products = effectiveState.products;
  const entries = effectiveState.entries;
  const isLoadingData =
    Boolean(user) &&
    (!cloudLoadedFlags.lists || !cloudLoadedFlags.products || !cloudLoadedFlags.entries);

  // =========================================================================
  // Synced User Preferences (Firestore + synchronous localStorage mirror cache)
  // =========================================================================
  const {
    getSortMode,
    setSortMode,
    historySortMode,
    setHistorySortMode,
    lastAddListIds,
    saveLastAddListIds,
    cloudLastView,
    isInitialCloudViewReady,
    saveLastViewPreference,
  } = useSyncedPreferences({
    user,
    lists,
    listsLoaded: cloudLoadedFlags.lists,
    settingsLoaded: cloudLoadedFlags.settings,
    serverSettingsSynced: serverSyncedFlags.settings,
    serverListsSynced: serverSyncedFlags.lists,
    cloudSettings,
    cloudSettingsMeta,
  });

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
      const orderInt = Math.floor(nextOrder);

      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `list:${listId}`,
          clientTimestamp: now,
          type: 'create_list',
          listId,
          name,
          color,
          order: orderInt,
        });
      } else {
        await commitFirestoreWrite(
          setDoc(doc(db, SHOPPING_COLLECTIONS.LISTS, listId), {
            id: listId,
            ownerId: user.uid,
            name,
            color,
            order: orderInt,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
          OperationType.CREATE,
          `${SHOPPING_COLLECTIONS.LISTS}/${listId}`,
          handleAsyncSyncError
        );
      }

      pushToast({ message: `Ubicación "${name}" creada.`, tone: 'success' });
      return {
        id: listId,
        ownerId: user.uid,
        name,
        color,
        order: orderInt,
        createdAt: now,
        updatedAt: now,
      };
    },
    [lists, user, enqueueOffline, pushToast, handleAsyncSyncError]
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

      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `list:${listId}`,
          clientTimestamp: Date.now(),
          type: 'update_list',
          listId,
          name: nextName,
          color: nextColor,
        });
      } else {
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
      }
      pushToast({ message: `Ubicación "${nextName}" actualizada.`, tone: 'success' });
      return true;
    },
    [lists, user, enqueueOffline, pushToast, handleAsyncSyncError]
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

      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: 'lists:order',
          clientTimestamp: Date.now(),
          type: 'reorder_lists',
          orders: reordered.map((item, index) => ({ listId: item.id, order: index })),
        });
        return;
      }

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
    [lists, user, enqueueOffline, handleAsyncSyncError]
  );

  const deleteList = useCallback(
    async (listId: string) => {
      if (!user || !db) return;
      const target = lists.find((l) => l.id === listId);
      if (!target) return;

      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `list:${listId}`,
          clientTimestamp: Date.now(),
          type: 'delete_list',
          listId,
        });
      } else {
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
      }
      pushToast({ message: `Ubicación "${target.name}" eliminada.`, tone: 'neutral' });
    },
    [lists, entries, user, enqueueOffline, pushToast, handleAsyncSyncError]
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
      const comment = sanitizeComment(input.comment);

      const existingProduct =
        (input.existingProductId
          ? products.find((p) => p.id === input.existingProductId)
          : undefined) || products.find((p) => p.normalizedName === normalized);

      const resolvedProductId = existingProduct?.id ?? makeSafeId('prd', user.uid);
      const resolvedProductName = existingProduct?.name ?? cleanedName;

      const toCreateListIds: string[] = [];
      const alreadySameListNames: string[] = [];
      const addedListNames: string[] = [];

      for (const listId of validListIds) {
        const listName = lists.find((l) => l.id === listId)?.name ?? listId;
        const existingEntry = entries.find(
          (e) => e.listId === listId && e.productId === resolvedProductId
        );
        if (existingEntry) {
          // Never overwrite an existing location's independent quantity/comment from Add
          alreadySameListNames.push(listName);
        } else {
          toCreateListIds.push(listId);
          addedListNames.push(listName);
        }
      }

      const shouldCreateProduct = !existingProduct;
      const shouldUpdateFavorite =
        Boolean(existingProduct) &&
        input.isFavorite !== undefined &&
        input.isFavorite !== existingProduct?.isFavorite;
      const hasAnyMutation = shouldCreateProduct || shouldUpdateFavorite || toCreateListIds.length > 0;

      if (hasAnyMutation) {
        if (isClientOffline()) {
          enqueueOffline({
            id: createOfflineMutationId(),
            entityKey: `product:${resolvedProductId}`,
            clientTimestamp: Date.now(),
            type: 'add_product_entries',
            productId: resolvedProductId,
            productName: resolvedProductName,
            normalizedName: normalized,
            isFavorite:
              shouldCreateProduct
                ? Boolean(input.isFavorite)
                : shouldUpdateFavorite
                  ? input.isFavorite
                  : undefined,
            createProductIfMissing: shouldCreateProduct,
            listIds: toCreateListIds,
            quantity,
            comment,
          });
        } else {
          const batch = writeBatch(db);
          if (shouldCreateProduct) {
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
          } else if (shouldUpdateFavorite) {
            batch.update(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, resolvedProductId), {
              isFavorite: input.isFavorite,
              updatedAt: serverTimestamp(),
            });
          }

          for (const listId of toCreateListIds) {
            const entryId = makeEntryId(listId, resolvedProductId);
            batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, entryId), {
              id: entryId,
              ownerId: user.uid,
              listId,
              productId: resolvedProductId,
              quantity,
              comment,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          await commitFirestoreWrite(
            batch.commit(),
            OperationType.WRITE,
            SHOPPING_COLLECTIONS.ENTRIES,
            handleAsyncSyncError
          );
        }
      }

      if (addedListNames.length > 0 && alreadySameListNames.length === 0) {
        pushToast({
          message: `"${resolvedProductName}" añadido a ${addedListNames.join(', ')}.`,
          tone: 'success',
        });
      } else if (addedListNames.length === 0 && alreadySameListNames.length > 0) {
        pushToast({
          message: `"${resolvedProductName}" ya estaba pendiente en ${alreadySameListNames.join(', ')}.`,
          tone: 'warning',
        });
      } else {
        const parts: string[] = [];
        if (addedListNames.length > 0) parts.push(`añadido a ${addedListNames.join(', ')}`);
        if (alreadySameListNames.length > 0) parts.push(`ya en ${alreadySameListNames.join(', ')}`);
        pushToast({ message: `"${resolvedProductName}": ${parts.join(' · ')}.`, tone: 'neutral' });
      }

      return { ok: true, productId: resolvedProductId };
    },
    [lists, products, entries, user, enqueueOffline, pushToast, handleAsyncSyncError]
  );

  const undoCheckOff = useCallback(
    async (snapshotEntry: ListEntry, previousLastCheckedAt: number | null) => {
      if (!user || !db) return;
      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `entry:${snapshotEntry.id}`,
          clientTimestamp: Date.now(),
          type: 'undo_check_off',
          entry: snapshotEntry,
          previousLastCheckedAt,
        });
        return;
      }

      const batch = writeBatch(db);
      batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, snapshotEntry.id), {
        id: snapshotEntry.id,
        ownerId: user.uid,
        listId: snapshotEntry.listId,
        productId: snapshotEntry.productId,
        quantity: sanitizeQuantity(snapshotEntry.quantity),
        comment: sanitizeComment(snapshotEntry.comment),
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
    [user, enqueueOffline, handleAsyncSyncError]
  );

  const checkOffEntry = useCallback(
    async (entryId: string) => {
      if (!user || !db) return;
      const targetEntry = entries.find((e) => e.id === entryId);
      if (!targetEntry) return;

      const product = products.find((p) => p.id === targetEntry.productId);
      const list = lists.find((l) => l.id === targetEntry.listId);
      const previousLastCheckedAt = product?.lastCheckedAt ?? null;

      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `entry:${entryId}`,
          clientTimestamp: Date.now(),
          type: 'check_off_entry',
          entryId,
          listId: targetEntry.listId,
          productId: targetEntry.productId,
        });
      } else {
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
      }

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
    [entries, products, lists, user, enqueueOffline, pushToast, undoCheckOff, handleAsyncSyncError]
  );

  const updateEntryLocations = useCallback(
    async (params: {
      entryId: string;
      targetListIds: readonly string[];
      quantity: string;
      comment?: string;
    }): Promise<boolean> => {
      if (!user || !db) return false;
      const sourceEntry = entries.find((e) => e.id === params.entryId);
      if (!sourceEntry) return false;

      const productEntries = entries.filter((e) => e.productId === sourceEntry.productId);
      const plan = planEntryLocationsUpdate({
        sourceEntry,
        productEntries,
        lists,
        targetListIds: params.targetListIds,
        rawQuantity: params.quantity,
        rawComment: params.comment,
      });

      if (!plan.valid) {
        pushToast({
          message: 'Selecciona al menos una ubicación real (no puede quedar solo en Todo).',
          tone: 'warning',
        });
        return false;
      }

      if (!plan.hasWrites) return true;

      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `entry:${sourceEntry.id}`,
          clientTimestamp: Date.now(),
          type: 'update_entry_locations',
          entryId: sourceEntry.id,
          productId: sourceEntry.productId,
          sourceListId: sourceEntry.listId,
          targetListIds: [...params.targetListIds],
          quantity: params.quantity,
          comment: params.comment ?? '',
        });
      } else {
        const batch = writeBatch(db);
        for (const del of plan.toDelete) {
          batch.delete(doc(db, SHOPPING_COLLECTIONS.ENTRIES, del.entryId));
        }
        for (const upd of plan.toUpdate) {
          batch.update(doc(db, SHOPPING_COLLECTIONS.ENTRIES, upd.entryId), {
            quantity: upd.quantity,
            comment: upd.comment,
            updatedAt: serverTimestamp(),
          });
        }
        for (const crt of plan.toCreate) {
          batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, crt.entryId), {
            id: crt.entryId,
            ownerId: user.uid,
            listId: crt.listId,
            productId: sourceEntry.productId,
            quantity: crt.quantity,
            comment: crt.comment,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await commitFirestoreWrite(
          batch.commit(),
          OperationType.WRITE,
          `${SHOPPING_COLLECTIONS.ENTRIES}/${sourceEntry.id}`,
          handleAsyncSyncError
        );
      }

      const productName = products.find((p) => p.id === sourceEntry.productId)?.name ?? 'Producto';
      const nameOf = (id: string) => lists.find((l) => l.id === id)?.name ?? id;
      const addedNames = plan.addedListIds.map(nameOf);
      const removedNames = plan.removedListIds.map(nameOf);

      if (addedNames.length === 1 && removedNames.length === 1) {
        pushToast({
          message: `"${productName}" movido de ${removedNames[0]} a ${addedNames[0]}.`,
          tone: 'success',
        });
      } else if (addedNames.length > 0 && removedNames.length === 0) {
        pushToast({
          message: `"${productName}" añadido también a ${addedNames.join(', ')}.`,
          tone: 'success',
        });
      } else if (removedNames.length > 0 && addedNames.length === 0) {
        pushToast({
          message: `"${productName}" quitado de ${removedNames.join(', ')}.`,
          tone: 'neutral',
        });
      } else if (addedNames.length > 1 && removedNames.length === 1) {
        pushToast({
          message: `"${productName}" movido de ${removedNames[0]} a ${addedNames.join(', ')}.`,
          tone: 'success',
        });
      } else if (addedNames.length > 0 && removedNames.length > 0) {
        pushToast({
          message: `"${productName}" actualizado en tus ubicaciones.`,
          tone: 'success',
        });
      }

      return true;
    },
    [entries, lists, products, user, enqueueOffline, pushToast, handleAsyncSyncError]
  );

  const toggleFavorite = useCallback(
    async (productId: string) => {
      if (!user || !db) return;
      const product = products.find((p) => p.id === productId);
      if (!product) return;

      const nextFavorite = !product.isFavorite;
      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `product:${productId}`,
          clientTimestamp: Date.now(),
          type: 'toggle_favorite',
          productId,
          isFavorite: nextFavorite,
        });
        return;
      }

      await commitFirestoreWrite(
        updateDoc(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, productId), {
          isFavorite: nextFavorite,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${SHOPPING_COLLECTIONS.PRODUCTS}/${productId}`,
        handleAsyncSyncError
      );
    },
    [products, user, enqueueOffline, handleAsyncSyncError]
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

      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `product:${productId}`,
          clientTimestamp: Date.now(),
          type: 'rename_product',
          productId,
          name: cleanedName,
          normalizedName,
        });
      } else {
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
      }
      pushToast({ message: `Producto renombrado a "${cleanedName}".`, tone: 'success' });
      return true;
    },
    [products, user, enqueueOffline, pushToast, handleAsyncSyncError]
  );

  const deleteProductPermanently = useCallback(
    async (productId: string) => {
      if (!user || !db) return;
      const product = products.find((p) => p.id === productId);
      if (!product) return;

      if (isClientOffline()) {
        enqueueOffline({
          id: createOfflineMutationId(),
          entityKey: `product:${productId}`,
          clientTimestamp: Date.now(),
          type: 'delete_product',
          productId,
        });
      } else {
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
      }
      pushToast({
        message: `"${product.name}" eliminado definitivamente del catálogo y listas.`,
        tone: 'neutral',
      });
    },
    [products, entries, user, enqueueOffline, pushToast, handleAsyncSyncError]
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
      updateEntryLocations,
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
      lastAddListIds,
      saveLastAddListIds,
      cloudLastView,
      isInitialCloudViewReady,
      saveLastViewPreference,
      offlinePendingCount: offlineQueue.length,
      isSyncingOfflineQueue,
      syncOfflineQueueNow,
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
      updateEntryLocations,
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
      lastAddListIds,
      saveLastAddListIds,
      cloudLastView,
      isInitialCloudViewReady,
      saveLastViewPreference,
      offlineQueue.length,
      isSyncingOfflineQueue,
      syncOfflineQueueNow,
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
