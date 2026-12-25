import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  type DocumentData,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  db,
  handleFirestoreError,
  isFirebaseConfigured,
  isTransientFirestoreUnavailable,
  OperationType,
} from '../../../core/firebase/config';
import { toMillis, toNullableMillis } from '../../../core/firebase/firestoreHelpers';
import type { SyncMetaReport } from '../../../core/store/useAppCore';
import { normalizeAccentPreset } from '../../../core/theme/accentThemes';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import type { CatalogProduct, ListEntry, ShoppingList, UserSettings } from '../types/shopping';
import { normalizeProductName, sanitizeHexColor, sanitizeQuantity } from '../utils/normalize';
import {
  sanitizeLastAddListIds,
  sanitizeLastView,
  sanitizeSortPrefs,
} from '../utils/viewPrefs';

interface CollectionSyncFlags {
  lists: boolean;
  products: boolean;
  entries: boolean;
  settings: boolean;
}

const EMPTY_FLAGS: CollectionSyncFlags = {
  lists: false,
  products: false,
  entries: false,
  settings: false,
};

interface UseShoppingSubscriptionsParams {
  user: User | null;
  listenerEpoch: number;
  retryConnection: () => void;
  setDatabaseRestoring: (value: boolean) => void;
  reportSyncMeta: (key: string, meta: SyncMetaReport) => void;
  resetSyncMeta: () => void;
  onUserSignedOut?: () => void;
}

/**
 * Manages the 4 real-time Firestore listeners (`lists`, `products`, `entries`,
 * `settings`) with offline IndexedDB cache support, timestamp stabilization
 * across optimistic writes, and automatic retry on transient DB restore errors.
 */
export function useShoppingSubscriptions({
  user,
  listenerEpoch,
  retryConnection,
  setDatabaseRestoring,
  reportSyncMeta,
  resetSyncMeta,
  onUserSignedOut,
}: UseShoppingSubscriptionsParams) {
  const [cloudLists, setCloudLists] = useState<ShoppingList[]>([]);
  const [cloudProducts, setCloudProducts] = useState<CatalogProduct[]>([]);
  const [cloudEntries, setCloudEntries] = useState<ListEntry[]>([]);
  const [cloudSettings, setCloudSettings] = useState<UserSettings>({
    seededDefaults: false,
  });
  const [cloudSettingsExists, setCloudSettingsExists] = useState<boolean>(false);
  const [hasLegacyDefaultSort, setHasLegacyDefaultSort] = useState<boolean>(false);
  const [cloudLoadedFlags, setCloudLoadedFlags] = useState<CollectionSyncFlags>(EMPTY_FLAGS);
  const [serverSyncedFlags, setServerSyncedFlags] = useState<CollectionSyncFlags>(EMPTY_FLAGS);

  // Clear domain state whenever the user signs out
  useEffect(() => {
    if (!user) {
      setCloudLists([]);
      setCloudProducts([]);
      setCloudEntries([]);
      setCloudSettings({ seededDefaults: false });
      setCloudSettingsExists(false);
      setHasLegacyDefaultSort(false);
      setCloudLoadedFlags(EMPTY_FLAGS);
      setServerSyncedFlags(EMPTY_FLAGS);
      onUserSignedOut?.();
      resetSyncMeta();
    }
  }, [user, resetSyncMeta, onUserSignedOut]);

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

    setServerSyncedFlags(EMPTY_FLAGS);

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
          const accentPreset = normalizeAccentPreset(data.accentPreset) ?? undefined;
          const sortPrefs =
            data.sortPrefs !== undefined ? sanitizeSortPrefs(data.sortPrefs) : undefined;
          const lastAddListIds =
            data.lastAddListIds !== undefined
              ? sanitizeLastAddListIds(data.lastAddListIds)
              : undefined;
          const lastView =
            data.lastView !== undefined ? sanitizeLastView(data.lastView) ?? undefined : undefined;

          setCloudSettingsExists(true);
          setHasLegacyDefaultSort('defaultSort' in data);
          setCloudSettings({
            seededDefaults: Boolean(data.seededDefaults),
            ...(accentPreset ? { accentPreset } : {}),
            ...(sortPrefs ? { sortPrefs } : {}),
            ...(lastAddListIds ? { lastAddListIds } : {}),
            ...(lastView ? { lastView } : {}),
          });
        } else {
          setCloudSettingsExists(false);
          setHasLegacyDefaultSort(false);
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

  return {
    cloudLists,
    cloudProducts,
    cloudEntries,
    cloudSettings,
    cloudSettingsExists,
    hasLegacyDefaultSort,
    cloudLoadedFlags,
    serverSyncedFlags,
  };
}
