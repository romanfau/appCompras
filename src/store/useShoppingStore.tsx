import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import {
  auth,
  AUTHORIZED_EMAILS,
  COLLECTIONS,
  db,
  DEV_FIRESTORE_DATABASE_ID,
  firestoreDatabaseId,
  googleProvider,
  handleFirestoreError,
  isDevDatabase,
  isEmailAuthorized,
  isFirebaseConfigured,
  isTransientFirestoreUnavailable,
  migrationSourceDbs,
  OperationType,
  PROD_FIRESTORE_DATABASE_ID,
} from '../firebase/config';
import {
  APP_VERSION,
  DEFAULT_LOCATIONS,
  FIELD_LIMITS,
  type AppBackupPayload,
  type CatalogProduct,
  type ListEntry,
  type ShoppingList,
  type SortMode,
  type ToastMessage,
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

function toMillis(value: unknown, fallback = Date.now()): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'seconds' in value) {
    const secs = (value as { seconds: number }).seconds;
    return secs * 1000;
  }
  return fallback;
}

function toNullableMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'seconds' in value) {
    return (value as { seconds: number }).seconds * 1000;
  }
  return null;
}

/**
 * Fires a Firestore mutation that immediately persists to IndexedDB local cache.
 * When offline (or with poor signal), Firestore queues the write locally and syncs
 * automatically upon reconnection; we must not block the UI awaiting server ACK.
 * Delayed server errors are still caught and surfaced via handleFirestoreError.
 */
function commitFirestoreWrite(
  writePromise: Promise<void>,
  operationType: OperationType,
  path: string
): Promise<void> {
  const guarded = writePromise.catch((err) => {
    handleFirestoreError(err, operationType, path);
  });

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return Promise.resolve();
  }

  return Promise.race([
    guarded,
    new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
  ]);
}

export interface AddProductInput {
  name: string;
  existingProductId?: string;
  listIds: string[];
  quantity?: string;
  isFavorite?: boolean;
}

interface ShoppingContextValue {
  // Auth & sync state
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  isFirebaseConfigured: boolean;
  hasPendingWrites: boolean;
  isFromCache: boolean;
  isLoadingData: boolean;
  databaseRestoring: boolean;
  retryConnection: () => void;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;

  // Domain state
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

  // Settings & Maintenance
  updateDefaultSort: (sort: SortMode) => Promise<void>;
  exportBackupJson: () => string;
  importBackupJson: (jsonText: string) => Promise<{ ok: boolean; message: string }>;
  loadSampleData: () => Promise<void>;
  hasLegacyDatabase: boolean;
  isMigratingLegacy: boolean;
  migrateFromLegacyDatabase: () => Promise<{ ok: boolean; migrated: number; message: string }>;

  // Toasts
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>, durationMs?: number) => void;
}

const ShoppingContext = createContext<ShoppingContextValue | null>(null);

export const ShoppingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isFirebaseConfigured);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Cloud Firestore state (backed by IndexedDB offline persistence)
  const [cloudLists, setCloudLists] = useState<ShoppingList[]>([]);
  const [cloudProducts, setCloudProducts] = useState<CatalogProduct[]>([]);
  const [cloudEntries, setCloudEntries] = useState<ListEntry[]>([]);
  const [cloudSettings, setCloudSettings] = useState<UserSettings>({
    defaultSort: 'updatedAt',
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
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [isFromCache, setIsFromCache] = useState(false);
  const [isMigratingLegacy, setIsMigratingLegacy] = useState(false);
  const [databaseRestoring, setDatabaseRestoring] = useState(false);
  const [listenerEpoch, setListenerEpoch] = useState(0);

  const seedingRef = useRef<boolean>(false);
  const migrationRunningRef = useRef<boolean>(false);

  const retryConnection = useCallback(() => {
    setListenerEpoch((prev) => prev + 1);
  }, []);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>, durationMs = 4200) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        toastTimersRef.current.delete(id);
      }, durationMs);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  // Auth listener (restores persisted user directly from IndexedDB even when offline)
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser) {
        if (!isEmailAuthorized(nextUser.email)) {
          setAuthError(
            `El correo ${nextUser.email ?? ''} no está autorizado en la configuración de appCompras.`
          );
          await firebaseSignOut(auth!);
          setUser(null);
          setAuthReady(true);
          return;
        }
        setAuthError(null);
        setUser(nextUser);
      } else {
        setUser(null);
        setCloudLists([]);
        setCloudProducts([]);
        setCloudEntries([]);
        setCloudSettings({ defaultSort: 'updatedAt', seededDefaults: false });
        setCloudLoadedFlags({ lists: false, products: false, entries: false, settings: false });
        setServerSyncedFlags({ lists: false, products: false, entries: false, settings: false });
        setHasPendingWrites(false);
        setIsFromCache(false);
        seedingRef.current = false;
      }
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  // Firestore real-time listeners (reads immediately from IndexedDB cache when offline)
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !db) return;

    const uid = user.uid;
    const firestore = db;

    const listsQuery = query(
      collection(firestore, COLLECTIONS.LISTS),
      where('ownerId', '==', uid)
    );
    const productsQuery = query(
      collection(firestore, COLLECTIONS.PRODUCTS),
      where('ownerId', '==', uid)
    );
    const entriesQuery = query(
      collection(firestore, COLLECTIONS.ENTRIES),
      where('ownerId', '==', uid)
    );
    const settingsRef = doc(firestore, COLLECTIONS.SETTINGS, uid);

    const pendingFlags = { lists: false, products: false, entries: false, settings: false };
    const cacheFlags = { lists: false, products: false, entries: false, settings: false };

    const syncMeta = () => {
      setHasPendingWrites(
        pendingFlags.lists || pendingFlags.products || pendingFlags.entries || pendingFlags.settings
      );
      setIsFromCache(
        cacheFlags.lists || cacheFlags.products || cacheFlags.entries || cacheFlags.settings
      );
    };

    let retryTimer: number | null = null;
    const scheduleTransientRetry = () => {
      setDatabaseRestoring(true);
      if (retryTimer === null) {
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          setListenerEpoch((prev) => prev + 1);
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

    const unsubLists = onSnapshot(
      listsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        setDatabaseRestoring(false);
        pendingFlags.lists = snapshot.metadata.hasPendingWrites;
        cacheFlags.lists = snapshot.metadata.fromCache;
        syncMeta();
        const items: ShoppingList[] = snapshot.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' }) as DocumentData;
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            name: String(data.name ?? ''),
            color: sanitizeHexColor(String(data.color ?? '#059669')),
            order: typeof data.order === 'number' ? data.order : 0,
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        items.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
        setCloudLists(items);
        setCloudLoadedFlags((prev) => ({ ...prev, lists: true }));
        if (!snapshot.metadata.fromCache) {
          setServerSyncedFlags((prev) => (prev.lists ? prev : { ...prev, lists: true }));
        }
      },
      (error) => {
        handleListenerError(error, OperationType.LIST, COLLECTIONS.LISTS);
      }
    );

    const unsubProducts = onSnapshot(
      productsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        setDatabaseRestoring(false);
        pendingFlags.products = snapshot.metadata.hasPendingWrites;
        cacheFlags.products = snapshot.metadata.fromCache;
        syncMeta();
        const items: CatalogProduct[] = snapshot.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' }) as DocumentData;
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            name: String(data.name ?? ''),
            normalizedName: String(data.normalizedName ?? normalizeProductName(String(data.name ?? ''))),
            isFavorite: Boolean(data.isFavorite),
            lastCheckedAt: toNullableMillis(data.lastCheckedAt),
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setCloudProducts(items);
        setCloudLoadedFlags((prev) => ({ ...prev, products: true }));
        if (!snapshot.metadata.fromCache) {
          setServerSyncedFlags((prev) => (prev.products ? prev : { ...prev, products: true }));
        }
      },
      (error) => {
        handleListenerError(error, OperationType.LIST, COLLECTIONS.PRODUCTS);
      }
    );

    const unsubEntries = onSnapshot(
      entriesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        setDatabaseRestoring(false);
        pendingFlags.entries = snapshot.metadata.hasPendingWrites;
        cacheFlags.entries = snapshot.metadata.fromCache;
        syncMeta();
        const items: ListEntry[] = snapshot.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' }) as DocumentData;
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            listId: String(data.listId ?? ''),
            productId: String(data.productId ?? ''),
            quantity: sanitizeQuantity(String(data.quantity ?? '1')),
            createdAt: toMillis(data.createdAt),
            updatedAt: toMillis(data.updatedAt),
          };
        });
        setCloudEntries(items);
        setCloudLoadedFlags((prev) => ({ ...prev, entries: true }));
        if (!snapshot.metadata.fromCache) {
          setServerSyncedFlags((prev) => (prev.entries ? prev : { ...prev, entries: true }));
        }
      },
      (error) => {
        handleListenerError(error, OperationType.LIST, COLLECTIONS.ENTRIES);
      }
    );

    const unsubSettings = onSnapshot(
      settingsRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        setDatabaseRestoring(false);
        pendingFlags.settings = snapshot.metadata.hasPendingWrites;
        cacheFlags.settings = snapshot.metadata.fromCache;
        syncMeta();
        if (snapshot.exists()) {
          const data = snapshot.data({ serverTimestamps: 'estimate' }) as DocumentData;
          setCloudSettings({
            defaultSort: data.defaultSort === 'alpha' ? 'alpha' : 'updatedAt',
            seededDefaults: Boolean(data.seededDefaults),
          });
        } else {
          setCloudSettings({
            defaultSort: 'updatedAt',
            seededDefaults: false,
          });
        }
        setCloudLoadedFlags((prev) => ({ ...prev, settings: true }));
        if (!snapshot.metadata.fromCache) {
          setServerSyncedFlags((prev) => (prev.settings ? prev : { ...prev, settings: true }));
        }
      },
      (error) => {
        handleListenerError(error, OperationType.GET, `${COLLECTIONS.SETTINGS}/${uid}`);
      }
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
  }, [user, listenerEpoch]);

  // Copy user data from source database (dbcompras -> dbcompras-dev, or previous -> active)
  const runLegacyMigration = useCallback(
    async (options?: {
      silentIfEmpty?: boolean;
      replaceTarget?: boolean;
      prodOnly?: boolean;
    }): Promise<{ ok: boolean; migrated: number; message: string }> => {
      if (!user || !db || migrationSourceDbs.length === 0) {
        return { ok: false, migrated: 0, message: 'No hay base de datos origen configurada.' };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const msg = 'Conéctate a internet para copiar los datos.';
        if (!options?.silentIfEmpty) pushToast({ message: msg, tone: 'warning' });
        return { ok: false, migrated: 0, message: msg };
      }
      if (migrationRunningRef.current) {
        return { ok: false, migrated: 0, message: 'Copia de datos ya en curso.' };
      }

      const shouldReplaceTarget = Boolean(
        options?.replaceTarget &&
          isDevDatabase &&
          firestoreDatabaseId === DEV_FIRESTORE_DATABASE_ID
      );

      const sourcesToInspect = options?.prodOnly
        ? migrationSourceDbs.filter((s) => s.id === PROD_FIRESTORE_DATABASE_ID)
        : migrationSourceDbs;

      if (sourcesToInspect.length === 0) {
        const msg = `No está configurada la base de origen (${PROD_FIRESTORE_DATABASE_ID}).`;
        if (!options?.silentIfEmpty) pushToast({ message: msg, tone: 'warning' });
        return { ok: false, migrated: 0, message: msg };
      }

      migrationRunningRef.current = true;
      setIsMigratingLegacy(true);
      const uid = user.uid;
      const migrationMarkerKey = `appCompras_migrated_v2_${firestoreDatabaseId}_${uid}`;
      const defaultNames = new Set(DEFAULT_LOCATIONS.map((d) => normalizeProductName(d.name)));

      interface SourceInspection {
        id: string;
        priority: number;
        ok: boolean;
        transientError: boolean;
        listsSnap: QuerySnapshot<DocumentData> | null;
        productsSnap: QuerySnapshot<DocumentData> | null;
        entriesSnap: QuerySnapshot<DocumentData> | null;
        settingsSnap: DocumentSnapshot<DocumentData> | null;
        listsCount: number;
        productsCount: number;
        entriesCount: number;
        hasCustomLists: boolean;
      }

      const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
        Promise.race([
          promise,
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error('timeout')), ms)
          ),
        ]);

      try {
        // Inspect candidate source database(s) in parallel BEFORE modifying anything in target
        const inspections: SourceInspection[] = await Promise.all(
          sourcesToInspect.map(async (source, priority): Promise<SourceInspection> => {
            try {
              const [lSnap, pSnap, eSnap, sSnap] = await withTimeout(
                Promise.all([
                  getDocs(query(collection(source.db, COLLECTIONS.LISTS), where('ownerId', '==', uid))),
                  getDocs(query(collection(source.db, COLLECTIONS.PRODUCTS), where('ownerId', '==', uid))),
                  getDocs(query(collection(source.db, COLLECTIONS.ENTRIES), where('ownerId', '==', uid))),
                  getDoc(doc(source.db, COLLECTIONS.SETTINGS, uid)).catch(() => null),
                ]),
                12000
              );

              const hasCustomLists = lSnap.docs.some((d) => {
                const name = normalizeProductName(String((d.data() as DocumentData).name ?? ''));
                return Boolean(name) && !defaultNames.has(name);
              });

              return {
                id: source.id,
                priority,
                ok: true,
                transientError: false,
                listsSnap: lSnap,
                productsSnap: pSnap,
                entriesSnap: eSnap,
                settingsSnap: sSnap,
                listsCount: lSnap.size,
                productsCount: pSnap.size,
                entriesCount: eSnap.size,
                hasCustomLists,
              };
            } catch (err) {
              return {
                id: source.id,
                priority,
                ok: false,
                transientError: isTransientFirestoreUnavailable(err),
                listsSnap: null,
                productsSnap: null,
                entriesSnap: null,
                settingsSnap: null,
                listsCount: 0,
                productsCount: 0,
                entriesCount: 0,
                hasCustomLists: false,
              };
            }
          })
        );

        let chosen: SourceInspection | null = null;

        if (options?.prodOnly) {
          const prodInspection = inspections[0];
          if (!prodInspection || !prodInspection.ok) {
            const msg = prodInspection?.transientError
              ? `La base de producción (${PROD_FIRESTORE_DATABASE_ID}) no responde en este momento. No se han borrado los datos de desarrollo.`
              : `No se pudo leer la base de producción (${PROD_FIRESTORE_DATABASE_ID}). No se han modificado los datos de desarrollo.`;
            if (!options?.silentIfEmpty) {
              pushToast({ message: msg, tone: 'warning' }, 6000);
            }
            return { ok: false, migrated: 0, message: msg };
          }
          if (
            prodInspection.listsCount + prodInspection.productsCount + prodInspection.entriesCount ===
            0
          ) {
            const msg = `La base de producción (${PROD_FIRESTORE_DATABASE_ID}) está vacía; no se han borrado los datos de desarrollo.`;
            if (!options?.silentIfEmpty) {
              pushToast({ message: msg, tone: 'neutral' }, 6000);
            }
            return { ok: true, migrated: 0, message: msg };
          }
          chosen = prodInspection;
        } else {
          // Selection priority for automatic first-run import:
          // 1. In dev (dbcompras-dev), if live production (dbcompras) already has real products/entries, prefer it.
          // 2. Otherwise pick the source with the most real products + pending entries.
          // 3. Fallback: pick a source with custom user lists (not just auto-seeded SanAgus/Sejas).
          const liveProdWithData = isDevDatabase
            ? inspections.find(
                (s) =>
                  s.ok &&
                  s.id === PROD_FIRESTORE_DATABASE_ID &&
                  (s.productsCount > 0 || s.entriesCount > 0)
              )
            : undefined;

          const sourcesWithProductsOrEntries = inspections
            .filter((s) => s.ok && (s.productsCount > 0 || s.entriesCount > 0))
            .sort(
              (a, b) =>
                b.productsCount + b.entriesCount - (a.productsCount + a.entriesCount) ||
                b.listsCount - a.listsCount ||
                a.priority - b.priority
            );

          const sourcesWithCustomLists = inspections
            .filter((s) => s.ok && s.hasCustomLists)
            .sort((a, b) => b.listsCount - a.listsCount || a.priority - b.priority);

          chosen =
            liveProdWithData ?? sourcesWithProductsOrEntries[0] ?? sourcesWithCustomLists[0] ?? null;
        }

        if (!chosen || !chosen.listsSnap || !chosen.productsSnap || !chosen.entriesSnap) {
          const allSourcesCheckedCleanly = inspections.every((s) => s.ok);
          const anyTransient = inspections.some((s) => s.transientError);
          if (allSourcesCheckedCleanly) {
            try {
              window.localStorage.setItem(migrationMarkerKey, '1');
            } catch {
              // ignore storage quota errors
            }
          }
          const checkedNames = inspections.map((s) => s.id).join(', ');
          const msg = anyTransient
            ? 'Alguna base de datos anterior todavía se está restaurando o no respondió. Vuelve a intentarlo en un momento.'
            : `No se encontraron productos ni listas con datos en las bases anteriores (${checkedNames}).`;
          if (!options?.silentIfEmpty) {
            pushToast({ message: msg, tone: anyTransient ? 'warning' : 'neutral' }, 6000);
          }
          return { ok: !anyTransient, migrated: 0, message: msg };
        }

        const chosenSourceId = chosen.id;
        const legacyListsSnap = chosen.listsSnap;
        const legacyProductsSnap = chosen.productsSnap;
        const legacyEntriesSnap = chosen.entriesSnap;
        const legacySettingsSnap = chosen.settingsSnap;

        const [
          targetListsSnap,
          targetProductsSnap,
          targetEntriesSnap,
          targetSettingsSnap,
        ] = await Promise.all([
          getDocs(query(collection(db, COLLECTIONS.LISTS), where('ownerId', '==', uid))),
          getDocs(query(collection(db, COLLECTIONS.PRODUCTS), where('ownerId', '==', uid))),
          getDocs(query(collection(db, COLLECTIONS.ENTRIES), where('ownerId', '==', uid))),
          getDoc(doc(db, COLLECTIONS.SETTINGS, uid)),
        ]);

        const commitChunked = async (
          writers: Array<(batch: ReturnType<typeof writeBatch>) => void>
        ) => {
          const CHUNK = 350;
          for (let i = 0; i < writers.length; i += CHUNK) {
            const batch = writeBatch(db!);
            writers.slice(i, i + CHUNK).forEach((fn) => fn(batch));
            await batch.commit();
          }
        };

        const safeIdPattern = /^[a-zA-Z0-9_-]{1,128}$/;

        // Index existing target documents (or wipe dev database cleanly first when replacing dev from prod)
        const existingListIds = new Set<string>();
        const existingListIdByNorm = new Map<string, string>();
        const existingProdIds = new Set<string>();
        const existingProdIdByNorm = new Map<string, string>();
        const existingEntryIds = new Set<string>();

        if (shouldReplaceTarget) {
          // Stage 0a: Delete all active entries in dbcompras-dev
          const deleteEntriesWriters: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          targetEntriesSnap.forEach((d) => {
            deleteEntriesWriters.push((batch) => batch.delete(doc(db!, COLLECTIONS.ENTRIES, d.id)));
          });
          await commitChunked(deleteEntriesWriters);

          // Stage 0b: Delete all products and lists in dbcompras-dev
          const deleteCatalogWriters: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          targetProductsSnap.forEach((d) => {
            deleteCatalogWriters.push((batch) => batch.delete(doc(db!, COLLECTIONS.PRODUCTS, d.id)));
          });
          targetListsSnap.forEach((d) => {
            deleteCatalogWriters.push((batch) => batch.delete(doc(db!, COLLECTIONS.LISTS, d.id)));
          });
          await commitChunked(deleteCatalogWriters);
        } else {
          targetListsSnap.forEach((d) => {
            const data = d.data() as DocumentData;
            existingListIds.add(d.id);
            const norm = normalizeProductName(String(data.name ?? ''));
            if (norm) existingListIdByNorm.set(norm, d.id);
          });

          targetProductsSnap.forEach((d) => {
            const data = d.data() as DocumentData;
            existingProdIds.add(d.id);
            const norm = String(
              data.normalizedName ?? normalizeProductName(String(data.name ?? ''))
            );
            if (norm) existingProdIdByNorm.set(norm, d.id);
          });

          targetEntriesSnap.forEach((d) => {
            existingEntryIds.add(d.id);
          });
        }

        const listIdMap = new Map<string, string>();
        const stage1Writers: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        let migratedListsCount = 0;

        legacyListsSnap.docs.forEach((d, idx) => {
          const data = d.data() as DocumentData;
          const name = sanitizeName(String(data.name ?? ''), FIELD_LIMITS.LIST_NAME_MAX);
          const norm = normalizeProductName(name);
          if (!name || !norm) return;
          const color = sanitizeHexColor(String(data.color ?? '#059669'));
          const order =
            typeof data.order === 'number' && Number.isFinite(data.order)
              ? Math.max(0, Math.min(10000, Math.floor(data.order)))
              : idx;

          const matchedTargetId = existingListIds.has(d.id)
            ? d.id
            : existingListIdByNorm.get(norm);
          const targetId =
            matchedTargetId ?? (safeIdPattern.test(d.id) ? d.id : makeSafeId('lst', uid));
          listIdMap.set(d.id, targetId);
          migratedListsCount += 1;

          if (existingListIds.has(targetId)) {
            stage1Writers.push((batch) =>
              batch.update(doc(db!, COLLECTIONS.LISTS, targetId), {
                name,
                color,
                order,
                updatedAt: serverTimestamp(),
              })
            );
          } else {
            existingListIds.add(targetId);
            existingListIdByNorm.set(norm, targetId);
            stage1Writers.push((batch) =>
              batch.set(doc(db!, COLLECTIONS.LISTS, targetId), {
                id: targetId,
                ownerId: uid,
                name,
                color,
                order,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
        });

        const productIdMap = new Map<string, string>();
        let migratedProductsCount = 0;
        // 60s safety margin so minor client clock skew never fails `lastCheckedAt <= request.time`
        const safeMaxCheckedMs = Date.now() - 60_000;

        legacyProductsSnap.forEach((d) => {
          const data = d.data() as DocumentData;
          const name = sanitizeName(String(data.name ?? ''), FIELD_LIMITS.PRODUCT_NAME_MAX);
          const norm = normalizeProductName(name);
          if (!name || !norm) return;
          const isFavorite = Boolean(data.isFavorite);
          const rawLastChecked = toNullableMillis(data.lastCheckedAt);
          const safeLastChecked =
            rawLastChecked !== null
              ? Timestamp.fromMillis(Math.min(rawLastChecked, safeMaxCheckedMs))
              : null;

          const matchedTargetId = existingProdIds.has(d.id)
            ? d.id
            : existingProdIdByNorm.get(norm);
          const targetId =
            matchedTargetId ?? (safeIdPattern.test(d.id) ? d.id : makeSafeId('prd', uid));
          productIdMap.set(d.id, targetId);
          migratedProductsCount += 1;

          if (existingProdIds.has(targetId)) {
            stage1Writers.push((batch) =>
              batch.update(doc(db!, COLLECTIONS.PRODUCTS, targetId), {
                name,
                normalizedName: norm,
                isFavorite,
                updatedAt: serverTimestamp(),
              })
            );
          } else {
            existingProdIds.add(targetId);
            existingProdIdByNorm.set(norm, targetId);
            stage1Writers.push((batch) =>
              batch.set(doc(db!, COLLECTIONS.PRODUCTS, targetId), {
                id: targetId,
                ownerId: uid,
                name,
                normalizedName: norm,
                isFavorite,
                lastCheckedAt: safeLastChecked,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
        });

        const stage2Writers: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        const queuedEntryIds = new Set<string>();
        let migratedEntriesCount = 0;

        legacyEntriesSnap.forEach((d) => {
          const data = d.data() as DocumentData;
          const mappedListId = listIdMap.get(String(data.listId ?? ''));
          const mappedProdId = productIdMap.get(String(data.productId ?? ''));
          if (!mappedListId || !mappedProdId) return;

          const targetEntryId = makeEntryId(mappedListId, mappedProdId);
          if (queuedEntryIds.has(targetEntryId)) return;
          queuedEntryIds.add(targetEntryId);
          const quantity = sanitizeQuantity(String(data.quantity ?? '1'));
          migratedEntriesCount += 1;

          if (existingEntryIds.has(targetEntryId)) {
            stage2Writers.push((batch) =>
              batch.update(doc(db!, COLLECTIONS.ENTRIES, targetEntryId), {
                quantity,
                updatedAt: serverTimestamp(),
              })
            );
          } else {
            existingEntryIds.add(targetEntryId);
            stage2Writers.push((batch) =>
              batch.set(doc(db!, COLLECTIONS.ENTRIES, targetEntryId), {
                id: targetEntryId,
                ownerId: uid,
                listId: mappedListId,
                productId: mappedProdId,
                quantity,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          }
        });

        // Stage 1: Lists & Products must commit to server before Entries (rules check existsAfter)
        await commitChunked(stage1Writers);
        // Stage 2: Active pending entries
        await commitChunked(stage2Writers);
        // Stage 3: User settings
        const legacySettingsData = legacySettingsSnap?.exists()
          ? (legacySettingsSnap.data() as DocumentData | undefined)
          : undefined;
        const legacySort: SortMode =
          legacySettingsData?.defaultSort === 'alpha' ? 'alpha' : 'updatedAt';
        const settingsRef = doc(db, COLLECTIONS.SETTINGS, uid);
        if (targetSettingsSnap.exists()) {
          await updateDoc(settingsRef, {
            defaultSort: legacySort,
            seededDefaults: true,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(settingsRef, {
            ownerId: uid,
            defaultSort: legacySort,
            seededDefaults: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        try {
          window.localStorage.setItem(migrationMarkerKey, '1');
        } catch {
          // ignore storage quota errors
        }

        const totalMigrated = migratedListsCount + migratedProductsCount + migratedEntriesCount;
        const summary = shouldReplaceTarget
          ? `Base ${firestoreDatabaseId} limpiada y copiada desde ${chosenSourceId}: ${migratedListsCount} ubicaciones, ${migratedProductsCount} productos y ${migratedEntriesCount} pendientes.`
          : `Datos copiados desde ${chosenSourceId} a ${firestoreDatabaseId}: ${migratedListsCount} ubicaciones, ${migratedProductsCount} productos y ${migratedEntriesCount} pendientes.`;
        pushToast({ message: summary, tone: 'success' }, 6000);
        return { ok: true, migrated: totalMigrated, message: summary };
      } catch (err) {
        const transient = isTransientFirestoreUnavailable(err);
        if (transient) {
          setDatabaseRestoring(true);
        }
        const msg = transient
          ? `La base de datos ${firestoreDatabaseId} está completando una restauración en Firebase. Inténtalo en un par de minutos.`
          : 'No se pudieron copiar los datos desde la base de origen.';
        if (!options?.silentIfEmpty) {
          pushToast({ message: msg, tone: transient ? 'warning' : 'error' });
        } else if (!transient) {
          console.error('Legacy migration error:', err);
        }
        return { ok: false, migrated: 0, message: msg };
      } finally {
        migrationRunningRef.current = false;
        setIsMigratingLegacy(false);
      }
    },
    [user, pushToast]
  );

  // Automatic first-run migration into active database, or seed defaults if brand new
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !db || databaseRestoring) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    // Wait until all 4 listeners confirm real server state (never race against empty local cache)
    if (
      !serverSyncedFlags.lists ||
      !serverSyncedFlags.products ||
      !serverSyncedFlags.entries ||
      !serverSyncedFlags.settings
    ) {
      return;
    }
    if (seedingRef.current || migrationRunningRef.current) return;

    const uid = user.uid;
    const migrationMarkerKey = `appCompras_migrated_v2_${firestoreDatabaseId}_${uid}`;
    let alreadyMigrated = false;
    try {
      alreadyMigrated = window.localStorage.getItem(migrationMarkerKey) === '1';
    } catch {
      alreadyMigrated = false;
    }

    const shouldTryLegacyMigration =
      migrationSourceDbs.length > 0 &&
      !alreadyMigrated &&
      cloudProducts.length === 0 &&
      cloudEntries.length === 0;

    const shouldSeedDefaults = !cloudSettings.seededDefaults && cloudLists.length === 0;

    if (!shouldTryLegacyMigration && !shouldSeedDefaults) return;

    seedingRef.current = true;
    const uidPrefix = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'usr';

    (async () => {
      try {
        if (shouldTryLegacyMigration) {
          const result = await runLegacyMigration({ silentIfEmpty: true });
          if (!result.ok) {
            seedingRef.current = false;
            return;
          }
          if (result.migrated > 0) {
            return;
          }
        }

        if (!shouldSeedDefaults) return;

        const batch = writeBatch(db!);
        const settingsDocRef = doc(db!, COLLECTIONS.SETTINGS, uid);
        batch.set(settingsDocRef, {
          ownerId: uid,
          defaultSort: 'updatedAt',
          seededDefaults: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        for (const def of DEFAULT_LOCATIONS) {
          const listId = `lst_${uidPrefix}_${def.slug}`;
          const listRef = doc(db!, COLLECTIONS.LISTS, listId);
          batch.set(listRef, {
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
          setDatabaseRestoring(true);
          return;
        }
        handleFirestoreError(err, OperationType.WRITE, COLLECTIONS.LISTS);
      }
    })();
  }, [
    user,
    databaseRestoring,
    serverSyncedFlags.lists,
    serverSyncedFlags.products,
    serverSyncedFlags.entries,
    serverSyncedFlags.settings,
    cloudSettings.seededDefaults,
    cloudLists.length,
    cloudProducts.length,
    cloudEntries.length,
    runLegacyMigration,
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
  // Auth Actions
  // =========================================================================
  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      setAuthError('Firebase no está configurado en esta aplicación.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAuthError('Necesitas conexión a internet para iniciar sesión por primera vez.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (!isEmailAuthorized(result.user.email)) {
        await firebaseSignOut(auth);
        setAuthError(
          `Acceso restringido: ${result.user.email ?? 'esta cuenta'} no está autorizada (${AUTHORIZED_EMAILS.length} correos en lista blanca).`
        );
        return;
      }
      pushToast({
        message: `Sesión iniciada como ${result.user.displayName || result.user.email}`,
        tone: 'success',
      });
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // Silent cancel
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'El navegador bloqueó la ventana de Google. Permite ventanas emergentes e inténtalo de nuevo.'
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Sin conexión a internet. Conéctate para iniciar sesión por primera vez.');
      } else {
        setAuthError('No se pudo iniciar sesión con Google. Revisa tu conexión e inténtalo de nuevo.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, [pushToast]);

  const signOut = useCallback(async () => {
    if (!auth) return;
    setAuthBusy(true);
    try {
      await firebaseSignOut(auth);
      pushToast({
        message: 'Sesión cerrada.',
        tone: 'neutral',
      });
    } finally {
      setAuthBusy(false);
    }
  }, [pushToast]);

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
        setDoc(doc(db, COLLECTIONS.LISTS, listId), {
          id: listId,
          ownerId: user.uid,
          name,
          color,
          order: Math.floor(nextOrder),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        OperationType.CREATE,
        `${COLLECTIONS.LISTS}/${listId}`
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
    [lists, user, pushToast]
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
        updateDoc(doc(db, COLLECTIONS.LISTS, listId), {
          name: nextName,
          color: nextColor,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${COLLECTIONS.LISTS}/${listId}`
      );
      pushToast({ message: `Ubicación "${nextName}" actualizada.`, tone: 'success' });
      return true;
    },
    [lists, user, pushToast]
  );

  const reorderList = useCallback(
    async (listId: string, direction: 'up' | 'down') => {
      if (!user || !db) return;
      const idx = lists.findIndex((l) => l.id === listId);
      if (idx === -1) return;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= lists.length) return;

      const reordered = [...lists];
      const temp = reordered[idx];
      reordered[idx] = reordered[swapIdx];
      reordered[swapIdx] = temp;

      const batch = writeBatch(db);
      reordered.forEach((item, index) => {
        if (item.order !== index) {
          batch.update(doc(db!, COLLECTIONS.LISTS, item.id), {
            order: index,
            updatedAt: serverTimestamp(),
          });
        }
      });
      await commitFirestoreWrite(batch.commit(), OperationType.UPDATE, COLLECTIONS.LISTS);
    },
    [lists, user]
  );

  const deleteList = useCallback(
    async (listId: string) => {
      if (!user || !db) return;
      const target = lists.find((l) => l.id === listId);
      if (!target) return;
      const affectedEntries = entries.filter((e) => e.listId === listId);

      const batch = writeBatch(db);
      for (const e of affectedEntries) {
        batch.delete(doc(db, COLLECTIONS.ENTRIES, e.id));
      }
      batch.delete(doc(db, COLLECTIONS.LISTS, listId));
      await commitFirestoreWrite(
        batch.commit(),
        OperationType.DELETE,
        `${COLLECTIONS.LISTS}/${listId}`
      );
      pushToast({ message: `Ubicación "${target.name}" eliminada.`, tone: 'neutral' });
    },
    [lists, entries, user, pushToast]
  );

  // =========================================================================
  // Products & Active Entries Actions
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

      // Anti-duplicate catalog lookup (by explicit ID or normalizedName)
      const existingProduct =
        (input.existingProductId
          ? products.find((p) => p.id === input.existingProductId)
          : undefined) || products.find((p) => p.normalizedName === normalized);

      const resolvedProductId = existingProduct?.id ?? makeSafeId('prd', user.uid);
      const resolvedProductName = existingProduct?.name ?? cleanedName;

      // Classify each target list into: new entry vs already pending (update qty or keep)
      const toCreateListIds: string[] = [];
      const toUpdateEntries: ListEntry[] = [];
      const alreadySameListNames: string[] = [];
      const updatedListNames: string[] = [];
      const addedListNames: string[] = [];

      for (const listId of validListIds) {
        const listObj = lists.find((l) => l.id === listId);
        const listName = listObj?.name ?? listId;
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
        batch.set(doc(db, COLLECTIONS.PRODUCTS, resolvedProductId), {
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
        batch.update(doc(db, COLLECTIONS.PRODUCTS, resolvedProductId), {
          isFavorite: input.isFavorite,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      for (const listId of toCreateListIds) {
        const entryId = makeEntryId(listId, resolvedProductId);
        batch.set(doc(db, COLLECTIONS.ENTRIES, entryId), {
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
        batch.update(doc(db, COLLECTIONS.ENTRIES, existingEntry.id), {
          quantity,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      if (hasWrites) {
        await commitFirestoreWrite(batch.commit(), OperationType.WRITE, COLLECTIONS.ENTRIES);
      }

      // Informative user feedback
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
        pushToast({
          message: `"${resolvedProductName}": ${parts.join(' · ')}.`,
          tone: 'neutral',
        });
      }

      return { ok: true, productId: resolvedProductId };
    },
    [lists, products, entries, user, pushToast]
  );

  const undoCheckOff = useCallback(
    async (snapshotEntry: ListEntry, previousLastCheckedAt: number | null) => {
      if (!user || !db) return;
      const batch = writeBatch(db);
      batch.set(doc(db, COLLECTIONS.ENTRIES, snapshotEntry.id), {
        id: snapshotEntry.id,
        ownerId: user.uid,
        listId: snapshotEntry.listId,
        productId: snapshotEntry.productId,
        quantity: sanitizeQuantity(snapshotEntry.quantity),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, COLLECTIONS.PRODUCTS, snapshotEntry.productId), {
        lastCheckedAt:
          previousLastCheckedAt !== null
            ? Timestamp.fromMillis(Math.min(previousLastCheckedAt, Date.now() - 1000))
            : null,
        updatedAt: serverTimestamp(),
      });
      await commitFirestoreWrite(
        batch.commit(),
        OperationType.WRITE,
        `${COLLECTIONS.ENTRIES}/${snapshotEntry.id}`
      );
    },
    [user]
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
      batch.delete(doc(db, COLLECTIONS.ENTRIES, entryId));
      if (product) {
        batch.update(doc(db, COLLECTIONS.PRODUCTS, product.id), {
          lastCheckedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await commitFirestoreWrite(
        batch.commit(),
        OperationType.DELETE,
        `${COLLECTIONS.ENTRIES}/${entryId}`
      );

      pushToast(
        {
          message: `Comprado "${product?.name ?? 'Producto'}"${list ? ` (${list.name})` : ''}`,
          tone: 'neutral',
          undoLabel: 'Deshacer',
          onUndo: () => {
            void undoCheckOff(targetEntry, previousLastCheckedAt);
          },
        },
        4500
      );
    },
    [entries, products, lists, user, pushToast, undoCheckOff]
  );

  const updateEntryQuantity = useCallback(
    async (entryId: string, rawQuantity: string) => {
      if (!user || !db) return;
      const target = entries.find((e) => e.id === entryId);
      if (!target) return;
      const quantity = sanitizeQuantity(rawQuantity);
      if (quantity === target.quantity) return;

      await commitFirestoreWrite(
        updateDoc(doc(db, COLLECTIONS.ENTRIES, entryId), {
          quantity,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${COLLECTIONS.ENTRIES}/${entryId}`
      );
    },
    [entries, user]
  );

  const toggleFavorite = useCallback(
    async (productId: string) => {
      if (!user || !db) return;
      const product = products.find((p) => p.id === productId);
      if (!product) return;
      const nextFav = !product.isFavorite;

      await commitFirestoreWrite(
        updateDoc(doc(db, COLLECTIONS.PRODUCTS, productId), {
          isFavorite: nextFav,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${COLLECTIONS.PRODUCTS}/${productId}`
      );
    },
    [products, user]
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
        updateDoc(doc(db, COLLECTIONS.PRODUCTS, productId), {
          name: cleanedName,
          normalizedName,
          updatedAt: serverTimestamp(),
        }),
        OperationType.UPDATE,
        `${COLLECTIONS.PRODUCTS}/${productId}`
      );
      pushToast({ message: `Producto renombrado a "${cleanedName}".`, tone: 'success' });
      return true;
    },
    [products, user, pushToast]
  );

  const deleteProductPermanently = useCallback(
    async (productId: string) => {
      if (!user || !db) return;
      const product = products.find((p) => p.id === productId);
      if (!product) return;
      const relatedEntries = entries.filter((e) => e.productId === productId);

      const batch = writeBatch(db);
      for (const e of relatedEntries) {
        batch.delete(doc(db, COLLECTIONS.ENTRIES, e.id));
      }
      batch.delete(doc(db, COLLECTIONS.PRODUCTS, productId));
      await commitFirestoreWrite(
        batch.commit(),
        OperationType.DELETE,
        `${COLLECTIONS.PRODUCTS}/${productId}`
      );
      pushToast({
        message: `"${product.name}" eliminado definitivamente del catálogo y listas.`,
        tone: 'neutral',
      });
    },
    [products, entries, user, pushToast]
  );

  // =========================================================================
  // Settings, Backup & Sample Data
  // =========================================================================
  const updateDefaultSort = useCallback(
    async (sort: SortMode) => {
      if (!user || !db) return;
      const settingsRef = doc(db, COLLECTIONS.SETTINGS, user.uid);
      const writePromise =
        cloudSettings.seededDefaults || lists.length > 0
          ? updateDoc(settingsRef, {
              defaultSort: sort,
              updatedAt: serverTimestamp(),
            }).catch(() =>
              setDoc(settingsRef, {
                ownerId: user.uid,
                defaultSort: sort,
                seededDefaults: true,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            )
          : setDoc(settingsRef, {
              ownerId: user.uid,
              defaultSort: sort,
              seededDefaults: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

      await commitFirestoreWrite(
        writePromise,
        OperationType.WRITE,
        `${COLLECTIONS.SETTINGS}/${user.uid}`
      );
      pushToast({
        message: `Orden predeterminado: ${sort === 'alpha' ? 'Alfabético (A–Z)' : 'Última modificación'}.`,
        tone: 'success',
      });
    },
    [user, cloudSettings.seededDefaults, lists.length, pushToast]
  );

  const exportBackupJson = useCallback((): string => {
    const payload: AppBackupPayload = {
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      settings: { defaultSort: settings.defaultSort },
      lists: lists.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
        order: l.order,
        createdAt: l.createdAt,
        updatedAt: l.updatedAt,
      })),
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        normalizedName: p.normalizedName,
        isFavorite: p.isFavorite,
        lastCheckedAt: p.lastCheckedAt,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
      entries: entries.map((e) => ({
        id: e.id,
        listId: e.listId,
        productId: e.productId,
        quantity: e.quantity,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      })),
    };
    return JSON.stringify(payload, null, 2);
  }, [settings.defaultSort, lists, products, entries]);

  const importBackupJson = useCallback(
    async (jsonText: string): Promise<{ ok: boolean; message: string }> => {
      if (!user || !db) {
        return { ok: false, message: 'Debes iniciar sesión para importar datos.' };
      }

      let parsed: Partial<AppBackupPayload>;
      try {
        parsed = JSON.parse(jsonText) as Partial<AppBackupPayload>;
      } catch {
        return { ok: false, message: 'El archivo JSON no tiene un formato válido.' };
      }

      if (
        !Array.isArray(parsed.lists) ||
        !Array.isArray(parsed.products) ||
        !Array.isArray(parsed.entries)
      ) {
        return {
          ok: false,
          message: 'El archivo no contiene las secciones esperadas (lists, products, entries).',
        };
      }

      const safeSort: SortMode = parsed.settings?.defaultSort === 'alpha' ? 'alpha' : 'updatedAt';
      const scope = user.uid;
      const ownerId = user.uid;
      const now = Date.now();

      // Map old IDs to fresh safe IDs, deduplicating by normalized name
      const listIdMap = new Map<string, string>();
      const importedLists: ShoppingList[] = [];
      const seenListNames = new Set<string>();

      parsed.lists.forEach((rawList, idx) => {
        const name = sanitizeName(String(rawList.name ?? ''), FIELD_LIMITS.LIST_NAME_MAX);
        const norm = normalizeProductName(name);
        if (!name || !norm || seenListNames.has(norm)) return;
        seenListNames.add(norm);
        const existingList = lists.find((l) => normalizeProductName(l.name) === norm);
        const newId = existingList ? existingList.id : makeSafeId('lst', scope);
        listIdMap.set(String(rawList.id), newId);
        importedLists.push({
          id: newId,
          ownerId,
          name,
          color: sanitizeHexColor(String(rawList.color ?? '#059669')),
          order:
            typeof rawList.order === 'number'
              ? Math.max(0, Math.min(10000, Math.floor(rawList.order)))
              : idx,
          createdAt: typeof rawList.createdAt === 'number' ? rawList.createdAt : now,
          updatedAt: now,
        });
      });

      const productIdMap = new Map<string, string>();
      const importedProducts: CatalogProduct[] = [];
      const seenProductNorms = new Set<string>();

      parsed.products.forEach((rawProd) => {
        const name = sanitizeName(String(rawProd.name ?? ''), FIELD_LIMITS.PRODUCT_NAME_MAX);
        const norm = normalizeProductName(name);
        if (!name || !norm || seenProductNorms.has(norm)) return;
        seenProductNorms.add(norm);
        const existingProd = products.find((p) => p.normalizedName === norm);
        const newId = existingProd ? existingProd.id : makeSafeId('prd', scope);
        productIdMap.set(String(rawProd.id), newId);
        importedProducts.push({
          id: newId,
          ownerId,
          name,
          normalizedName: norm,
          isFavorite: Boolean(rawProd.isFavorite),
          lastCheckedAt:
            typeof rawProd.lastCheckedAt === 'number' && Number.isFinite(rawProd.lastCheckedAt)
              ? Math.min(rawProd.lastCheckedAt, now - 5000)
              : null,
          createdAt: typeof rawProd.createdAt === 'number' ? rawProd.createdAt : now,
          updatedAt: now,
        });
      });

      const importedEntries: ListEntry[] = [];
      const seenEntryIds = new Set<string>();
      parsed.entries.forEach((rawEntry) => {
        const mappedListId = listIdMap.get(String(rawEntry.listId));
        const mappedProductId = productIdMap.get(String(rawEntry.productId));
        if (!mappedListId || !mappedProductId) return;
        const entryId = makeEntryId(mappedListId, mappedProductId);
        if (seenEntryIds.has(entryId)) return;
        seenEntryIds.add(entryId);
        importedEntries.push({
          id: entryId,
          ownerId,
          listId: mappedListId,
          productId: mappedProductId,
          quantity: sanitizeQuantity(String(rawEntry.quantity ?? '1')),
          createdAt: typeof rawEntry.createdAt === 'number' ? rawEntry.createdAt : now,
          updatedAt: now,
        });
      });

      // Commit lists and products first (chunked <= 350 ops), then entries so rules existsAfter / exists succeed
      const existingListIds = new Set(lists.map((l) => l.id));
      const existingProdIds = new Set(products.map((p) => p.id));
      const existingEntryIds = new Set(entries.map((e) => e.id));

      const runChunkedBatches = async (
        items: Array<(batch: ReturnType<typeof writeBatch>) => void>
      ) => {
        const CHUNK = 350;
        for (let i = 0; i < items.length; i += CHUNK) {
          const batch = writeBatch(db!);
          items.slice(i, i + CHUNK).forEach((fn) => fn(batch));
          await commitFirestoreWrite(batch.commit(), OperationType.WRITE, COLLECTIONS.PRODUCTS);
        }
      };

      const stage1Writers: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      for (const l of importedLists) {
        if (existingListIds.has(l.id)) {
          stage1Writers.push((batch) =>
            batch.update(doc(db!, COLLECTIONS.LISTS, l.id), {
              name: l.name,
              color: l.color,
              order: l.order,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          stage1Writers.push((batch) =>
            batch.set(doc(db!, COLLECTIONS.LISTS, l.id), {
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

      for (const p of importedProducts) {
        if (existingProdIds.has(p.id)) {
          stage1Writers.push((batch) =>
            batch.update(doc(db!, COLLECTIONS.PRODUCTS, p.id), {
              name: p.name,
              normalizedName: p.normalizedName,
              isFavorite: p.isFavorite,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          stage1Writers.push((batch) =>
            batch.set(doc(db!, COLLECTIONS.PRODUCTS, p.id), {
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

      const stage2Writers: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      for (const e of importedEntries) {
        if (existingEntryIds.has(e.id)) {
          stage2Writers.push((batch) =>
            batch.update(doc(db!, COLLECTIONS.ENTRIES, e.id), {
              quantity: e.quantity,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          stage2Writers.push((batch) =>
            batch.set(doc(db!, COLLECTIONS.ENTRIES, e.id), {
              id: e.id,
              ownerId: user.uid,
              listId: e.listId,
              productId: e.productId,
              quantity: e.quantity,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      await runChunkedBatches(stage1Writers);
      await runChunkedBatches(stage2Writers);
      await updateDefaultSort(safeSort);

      const summary = `Importados ${importedLists.length} ubicaciones, ${importedProducts.length} productos y ${importedEntries.length} pendientes.`;
      pushToast({ message: summary, tone: 'success' });
      return { ok: true, message: summary };
    },
    [lists, products, entries, user, pushToast, updateDefaultSort]
  );

  const loadSampleData = useCallback(async () => {
    if (!user || !db) return;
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

    const scope = user.uid;
    const ownerId = user.uid;
    const now = Date.now();

    const batch = writeBatch(db);
    const existingNormMap = new Map(products.map((p) => [p.normalizedName, p]));
    const existingEntrySet = new Set(entries.map((e) => e.id));

    for (const item of sampleItems) {
      const norm = normalizeProductName(item.name);
      let productId = existingNormMap.get(norm)?.id;
      if (!productId) {
        productId = makeSafeId('prd', scope);
        const checkedMs = item.boughtAgoHours
          ? now - item.boughtAgoHours * 3600 * 1000
          : null;
        batch.set(doc(db, COLLECTIONS.PRODUCTS, productId), {
          id: productId,
          ownerId,
          name: item.name,
          normalizedName: norm,
          isFavorite: item.isFavorite,
          lastCheckedAt: checkedMs ? Timestamp.fromMillis(checkedMs) : null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const uniqueLists = Array.from(new Set(item.listIds));
      for (const lid of uniqueLists) {
        const entryId = makeEntryId(lid, productId);
        if (!existingEntrySet.has(entryId)) {
          batch.set(doc(db, COLLECTIONS.ENTRIES, entryId), {
            id: entryId,
            ownerId,
            listId: lid,
            productId,
            quantity: sanitizeQuantity(item.quantity),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await commitFirestoreWrite(batch.commit(), OperationType.WRITE, COLLECTIONS.PRODUCTS);
    pushToast({ message: 'Datos de ejemplo cargados.', tone: 'success' });
  }, [lists, products, entries, user, pushToast]);

  const value: ShoppingContextValue = {
    user,
    authReady,
    authBusy,
    authError,
    isFirebaseConfigured,
    hasPendingWrites,
    isFromCache,
    isLoadingData,
    databaseRestoring,
    retryConnection,
    signInWithGoogle,
    signOut,
    clearAuthError: () => setAuthError(null),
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
    updateDefaultSort,
    exportBackupJson,
    importBackupJson,
    loadSampleData,
    hasLegacyDatabase: migrationSourceDbs.length > 0,
    isMigratingLegacy,
    migrateFromLegacyDatabase: () =>
      runLegacyMigration({
        silentIfEmpty: false,
        replaceTarget: isDevDatabase,
        prodOnly: isDevDatabase,
      }),
    toasts,
    dismissToast,
    pushToast,
  };

  return <ShoppingContext.Provider value={value}>{children}</ShoppingContext.Provider>;
};

export function useShoppingStore(): ShoppingContextValue {
  const ctx = useContext(ShoppingContext);
  if (!ctx) {
    throw new Error('useShoppingStore debe usarse dentro de ShoppingProvider');
  }
  return ctx;
}
