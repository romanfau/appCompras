import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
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
  toMillis,
  toNullableMillis,
  type BatchWriteOp,
} from '../../../core/firebase/firestoreHelpers';
import { useAppCore } from '../../../core/store/useAppCore';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import {
  buildBackupJson,
  inspectShoppingBackupJson,
  parseAndSanitizeBackupJson,
} from '../services/backupService';
import { syncProductionToDevelopment } from '../services/prodToDevSync';
import {
  DEFAULT_LOCATIONS,
  FIELD_LIMITS,
  type CatalogProduct,
  type ListEntry,
  type ShoppingList,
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
  settings: UserSettings;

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

  const [cloudLists, setCloudLists] = useState<ShoppingList[]>([]);
  const [cloudProducts, setCloudProducts] = useState<CatalogProduct[]>([]);
  const [cloudEntries, setCloudEntries] = useState<ListEntry[]>([]);
  const [cloudSettings, setCloudSettings] = useState<UserSettings>({
    seededDefaults: false,
  });
  const [cloudLoadedFlags, setCloudLoadedFlags] = useState({
    lists: false,
    products: false,
    entries: false,
    settings: false,
  });
  const [serverSyncedFlags, setServerSyncedFlags] = useState({
    lists: false,
    products: false,
    entries: false,
    settings: false,
  });
  const [isSyncingProdToDev, setIsSyncingProdToDev] = useState(false);

  const seedingRef = useRef<boolean>(false);
  const syncRunningRef = useRef<boolean>(false);

  // Clear shopping domain state whenever the user signs out
  useEffect(() => {
    if (!user) {
      setCloudLists([]);
      setCloudProducts([]);
      setCloudEntries([]);
      setCloudSettings({ seededDefaults: false });
      setCloudLoadedFlags({ lists: false, products: false, entries: false, settings: false });
      setServerSyncedFlags({ lists: false, products: false, entries: false, settings: false });
      seedingRef.current = false;
      resetSyncMeta();
    }
  }, [user, resetSyncMeta]);

  // =========================================================================
  // Firestore Real-time Listeners (with IndexedDB offline cache & auto-retry)
  // =========================================================================
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !db) return;

    const uid = user.uid;
    const firestore = db;

    const listsQuery = query(
      collection(firestore, SHOPPING_COLLECTIONS.LISTS),
      where('ownerId', '==', uid)
    );
    const productsQuery = query(
      collection(firestore, SHOPPING_COLLECTIONS.PRODUCTS),
      where('ownerId', '==', uid)
    );
    const entriesQuery = query(
      collection(firestore, SHOPPING_COLLECTIONS.ENTRIES),
      where('ownerId', '==', uid)
    );
    const settingsRef = doc(firestore, SHOPPING_COLLECTIONS.SETTINGS, uid);

    let retryTimer: number | null = null;
    const scheduleTransientRetry = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      setDatabaseRestoring(true);
      if (retryTimer === null) {
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          retryConnection();
        }, 6000);
      }
    };

    const handleListenerError = (error: unknown, op: OperationType, path: string) => {
      if (isTransientFirestoreUnavailable(error)) {
        scheduleTransientRetry();
        return;
      }
      handleFirestoreError(error, op, path);
    };

    setServerSyncedFlags({ lists: false, products: false, entries: false, settings: false });

    // Preserve known timestamps across cache snapshots so pending writes never reshuffle order
    const listTimeCache = new Map<string, { createdAt: number; updatedAt: number }>();
    const productTimeCache = new Map<string, { createdAt: number; updatedAt: number }>();
    const entryTimeCache = new Map<string, { createdAt: number; updatedAt: number }>();

    const unsubLists = onSnapshot(
      listsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        setDatabaseRestoring(false);
        reportSyncMeta('shopping_lists', {
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
          isFromCache: snapshot.metadata.fromCache,
        });
        const fallbackNow = Date.now();
        const items: ShoppingList[] = snapshot.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' }) as DocumentData;
          const prev = listTimeCache.get(d.id);
          const createdAt = toMillis(data.createdAt, prev?.createdAt ?? fallbackNow);
          const updatedAt = toMillis(data.updatedAt, prev?.updatedAt ?? createdAt);
          listTimeCache.set(d.id, { createdAt, updatedAt });
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            name: String(data.name ?? ''),
            color: sanitizeHexColor(String(data.color ?? '#059669')),
            order: typeof data.order === 'number' ? data.order : 0,
            createdAt,
            updatedAt,
          };
        });
        items.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
        setCloudLists(items);
        setCloudLoadedFlags((prev) => ({ ...prev, lists: true }));
        if (!snapshot.metadata.fromCache) {
          setServerSyncedFlags((prev) => (prev.lists ? prev : { ...prev, lists: true }));
        }
      },
      (error) => handleListenerError(error, OperationType.LIST, SHOPPING_COLLECTIONS.LISTS)
    );

    const unsubProducts = onSnapshot(
      productsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        setDatabaseRestoring(false);
        reportSyncMeta('shopping_products', {
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
          isFromCache: snapshot.metadata.fromCache,
        });
        const fallbackNow = Date.now();
        const items: CatalogProduct[] = snapshot.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' }) as DocumentData;
          const prev = productTimeCache.get(d.id);
          const createdAt = toMillis(data.createdAt, prev?.createdAt ?? fallbackNow);
          const updatedAt = toMillis(data.updatedAt, prev?.updatedAt ?? createdAt);
          productTimeCache.set(d.id, { createdAt, updatedAt });
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            name: String(data.name ?? ''),
            normalizedName: String(
              data.normalizedName ?? normalizeProductName(String(data.name ?? ''))
            ),
            isFavorite: Boolean(data.isFavorite),
            lastCheckedAt: toNullableMillis(data.lastCheckedAt),
            createdAt,
            updatedAt,
          };
        });
        setCloudProducts(items);
        setCloudLoadedFlags((prev) => ({ ...prev, products: true }));
        if (!snapshot.metadata.fromCache) {
          setServerSyncedFlags((prev) => (prev.products ? prev : { ...prev, products: true }));
        }
      },
      (error) => handleListenerError(error, OperationType.LIST, SHOPPING_COLLECTIONS.PRODUCTS)
    );

    const unsubEntries = onSnapshot(
      entriesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        setDatabaseRestoring(false);
        reportSyncMeta('shopping_entries', {
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
          isFromCache: snapshot.metadata.fromCache,
        });
        const fallbackNow = Date.now();
        const items: ListEntry[] = snapshot.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' }) as DocumentData;
          const prev = entryTimeCache.get(d.id);
          const createdAt = toMillis(data.createdAt, prev?.createdAt ?? fallbackNow);
          const updatedAt = toMillis(data.updatedAt, prev?.updatedAt ?? createdAt);
          entryTimeCache.set(d.id, { createdAt, updatedAt });
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            listId: String(data.listId ?? ''),
            productId: String(data.productId ?? ''),
            quantity: sanitizeQuantity(String(data.quantity ?? '1')),
            createdAt,
            updatedAt,
          };
        });
        setCloudEntries(items);
        setCloudLoadedFlags((prev) => ({ ...prev, entries: true }));
        if (!snapshot.metadata.fromCache) {
          setServerSyncedFlags((prev) => (prev.entries ? prev : { ...prev, entries: true }));
        }
      },
      (error) => handleListenerError(error, OperationType.LIST, SHOPPING_COLLECTIONS.ENTRIES)
    );

    const unsubSettings = onSnapshot(
      settingsRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        setDatabaseRestoring(false);
        reportSyncMeta('shopping_settings', {
          hasPendingWrites: snapshot.metadata.hasPendingWrites,
          isFromCache: snapshot.metadata.fromCache,
        });
        if (snapshot.exists()) {
          const data = snapshot.data({ serverTimestamps: 'estimate' }) as DocumentData;
          setCloudSettings({
            seededDefaults: Boolean(data.seededDefaults),
          });
        } else {
          setCloudSettings({ seededDefaults: false });
        }
        setCloudLoadedFlags((prev) => ({ ...prev, settings: true }));
        if (!snapshot.metadata.fromCache) {
          setServerSyncedFlags((prev) => (prev.settings ? prev : { ...prev, settings: true }));
        }
      },
      (error) =>
        handleListenerError(error, OperationType.GET, `${SHOPPING_COLLECTIONS.SETTINGS}/${uid}`)
    );

    return () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      unsubLists();
      unsubProducts();
      unsubEntries();
      unsubSettings();
    };
  }, [user, listenerEpoch, retryConnection, setDatabaseRestoring, reportSyncMeta]);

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
        batch.set(doc(db!, SHOPPING_COLLECTIONS.SETTINGS, uid), {
          ownerId: uid,
          seededDefaults: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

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

  const products = cloudProducts;
  const entries = cloudEntries;
  const settings = cloudSettings;
  const isLoadingData =
    Boolean(user) &&
    (!cloudLoadedFlags.lists || !cloudLoadedFlags.products || !cloudLoadedFlags.entries);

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
    (): string =>
      buildBackupJson({
        lists,
        products,
        entries,
      }),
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

      const parsed = parseAndSanitizeBackupJson({
        jsonText,
        uid: user.uid,
        existingLists: lists,
        existingProducts: products,
      });

      if (!parsed.ok) {
        return { ok: false, message: parsed.message };
      }

      const existingListIds = new Set(lists.map((l) => l.id));
      const existingProdIds = new Set(products.map((p) => p.id));
      const existingEntryIds = new Set(entries.map((e) => e.id));

      const stage1Ops: BatchWriteOp[] = [];
      for (const l of parsed.lists) {
        if (existingListIds.has(l.id)) {
          stage1Ops.push((batch) =>
            batch.update(doc(db!, SHOPPING_COLLECTIONS.LISTS, l.id), {
              name: l.name,
              color: l.color,
              order: l.order,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          stage1Ops.push((batch) =>
            batch.set(doc(db!, SHOPPING_COLLECTIONS.LISTS, l.id), {
              id: l.id,
              ownerId: user.uid,
              name: l.name,
              color: l.color,
              order: l.order,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      for (const p of parsed.products) {
        if (existingProdIds.has(p.id)) {
          stage1Ops.push((batch) =>
            batch.update(doc(db!, SHOPPING_COLLECTIONS.PRODUCTS, p.id), {
              name: p.name,
              normalizedName: p.normalizedName,
              isFavorite: p.isFavorite,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          stage1Ops.push((batch) =>
            batch.set(doc(db!, SHOPPING_COLLECTIONS.PRODUCTS, p.id), {
              id: p.id,
              ownerId: user.uid,
              name: p.name,
              normalizedName: p.normalizedName,
              isFavorite: p.isFavorite,
              lastCheckedAt:
                p.lastCheckedAt !== null ? Timestamp.fromMillis(p.lastCheckedAt) : null,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      const stage2Ops: BatchWriteOp[] = parsed.entries.map((e) =>
        existingEntryIds.has(e.id)
          ? (batch) =>
              batch.update(doc(db!, SHOPPING_COLLECTIONS.ENTRIES, e.id), {
                quantity: e.quantity,
                updatedAt: serverTimestamp(),
              })
          : (batch) =>
              batch.set(doc(db!, SHOPPING_COLLECTIONS.ENTRIES, e.id), {
                id: e.id,
                ownerId: user.uid,
                listId: e.listId,
                productId: e.productId,
                quantity: e.quantity,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
      );

      try {
        await commitChunkedBatches(db, stage1Ops, {
          operationType: OperationType.WRITE,
          path: SHOPPING_COLLECTIONS.PRODUCTS,
          awaitServerAck: true,
        });
        await commitChunkedBatches(db, stage2Ops, {
          operationType: OperationType.WRITE,
          path: SHOPPING_COLLECTIONS.ENTRIES,
          awaitServerAck: true,
        });
      } catch (err) {
        const transient = isTransientFirestoreUnavailable(err);
        return {
          ok: false,
          message: transient
            ? 'Se perdió la conexión con Firebase durante la importación. Inténtalo de nuevo.'
            : 'No se pudo completar la importación en Firebase.',
        };
      }

      const summary = `Importados ${parsed.lists.length} ubicaciones, ${parsed.products.length} productos y ${parsed.entries.length} pendientes.`;
      pushToast({ message: summary, tone: 'success' });
      return { ok: true, message: summary };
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
    // Defense-in-depth: never seed sample data into production
    if (!isDevDatabase || !user || !db) return;

    const sanAgus = lists.find((l) => normalizeProductName(l.name) === 'sanagus') ?? lists[0];
    const sejas =
      lists.find((l) => normalizeProductName(l.name) === 'sejas') ?? lists[1] ?? lists[0];

    if (!sanAgus) {
      pushToast({ message: 'Crea al menos una ubicación primero.', tone: 'warning' });
      return;
    }

    const sampleItems: Array<{
      name: string;
      quantity: string;
      listIds: string[];
      isFavorite: boolean;
      boughtAgoHours?: number;
    }> = [
      { name: 'Leche entera', quantity: '2 litros', listIds: [sanAgus.id], isFavorite: true },
      { name: 'Pan de masa madre', quantity: '1', listIds: [sanAgus.id], isFavorite: true },
      { name: 'Huevos camperos', quantity: '12', listIds: [sanAgus.id, sejas.id], isFavorite: true },
      { name: 'Tomates de rama', quantity: '1 kg', listIds: [sejas.id], isFavorite: false },
      { name: 'Aceite de oliva virgen extra', quantity: '1', listIds: [sejas.id], isFavorite: true },
      { name: 'Carne picada mixta', quantity: '500g', listIds: [sanAgus.id], isFavorite: false },
      { name: 'Yogur natural', quantity: '4', listIds: [sejas.id], isFavorite: true },
      { name: 'Café en grano', quantity: '1', listIds: [], isFavorite: true, boughtAgoHours: 3 },
      { name: 'Detergente lavadora', quantity: '1', listIds: [], isFavorite: false, boughtAgoHours: 18 },
      { name: 'Plátanos de Canarias', quantity: '1 kg', listIds: [], isFavorite: true, boughtAgoHours: 48 },
    ];

    const uid = user.uid;
    const now = Date.now();
    const batch = writeBatch(db);
    const existingNormMap = new Map(products.map((p) => [p.normalizedName, p]));
    const existingEntrySet = new Set(entries.map((e) => e.id));

    for (const item of sampleItems) {
      const norm = normalizeProductName(item.name);
      let productId = existingNormMap.get(norm)?.id;
      if (!productId) {
        productId = makeSafeId('prd', uid);
        const checkedMs = item.boughtAgoHours ? now - item.boughtAgoHours * 3600 * 1000 : null;
        batch.set(doc(db, SHOPPING_COLLECTIONS.PRODUCTS, productId), {
          id: productId,
          ownerId: uid,
          name: item.name,
          normalizedName: norm,
          isFavorite: item.isFavorite,
          lastCheckedAt: checkedMs ? Timestamp.fromMillis(checkedMs) : null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const lid of Array.from(new Set(item.listIds))) {
        const entryId = makeEntryId(lid, productId);
        if (!existingEntrySet.has(entryId)) {
          batch.set(doc(db, SHOPPING_COLLECTIONS.ENTRIES, entryId), {
            id: entryId,
            ownerId: uid,
            listId: lid,
            productId,
            quantity: sanitizeQuantity(item.quantity),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await commitFirestoreWrite(
      batch.commit(),
      OperationType.WRITE,
      SHOPPING_COLLECTIONS.PRODUCTS,
      handleAsyncSyncError
    );
    pushToast({ message: 'Datos de ejemplo cargados.', tone: 'success' });
  }, [lists, products, entries, user, pushToast, handleAsyncSyncError]);

  const value = useMemo<ShoppingContextValue>(
    () => ({
      isLoadingData,
      lists,
      products,
      entries,
      settings,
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
      settings,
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
