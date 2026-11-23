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
  auth,
  AUTHORIZED_EMAILS,
  COLLECTIONS,
  db,
  googleProvider,
  handleFirestoreError,
  isEmailAuthorized,
  isFirebaseConfigured,
  OperationType,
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
  type StorageMode,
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

const LOCAL_STORAGE_KEY = 'appCompras_local_state_v1';
const LOCAL_OWNER_ID = 'local_user';

interface LocalStoreState {
  lists: ShoppingList[];
  products: CatalogProduct[];
  entries: ListEntry[];
  settings: UserSettings;
}

function createInitialLocalState(): LocalStoreState {
  const now = Date.now();
  const lists: ShoppingList[] = DEFAULT_LOCATIONS.map((loc) => ({
    id: `lst_loc_${loc.slug}`,
    ownerId: LOCAL_OWNER_ID,
    name: loc.name,
    color: loc.color,
    order: loc.order,
    createdAt: now,
    updatedAt: now,
  }));
  return {
    lists,
    products: [],
    entries: [],
    settings: {
      defaultSort: 'updatedAt',
      seededDefaults: true,
    },
  };
}

function loadLocalState(): LocalStoreState {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      const initial = createInitialLocalState();
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<LocalStoreState>;
    const lists = Array.isArray(parsed.lists) ? parsed.lists : [];
    const products = Array.isArray(parsed.products) ? parsed.products : [];
    const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
    const settings: UserSettings = {
      defaultSort: parsed.settings?.defaultSort === 'alpha' ? 'alpha' : 'updatedAt',
      seededDefaults: parsed.settings?.seededDefaults ?? true,
    };
    if (lists.length === 0 && !settings.seededDefaults) {
      return createInitialLocalState();
    }
    return { lists, products, entries, settings };
  } catch {
    return createInitialLocalState();
  }
}

function saveLocalState(state: LocalStoreState) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Error guardando estado local:', err);
  }
}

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

export interface AddProductInput {
  name: string;
  existingProductId?: string;
  listIds: string[];
  quantity?: string;
  isFavorite?: boolean;
}

interface ShoppingContextValue {
  // Auth & storage state
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  storageMode: StorageMode;
  isFirebaseConfigured: boolean;
  hasPendingWrites: boolean;
  isFromCache: boolean;
  isLoadingData: boolean;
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

  // Local fallback state
  const [localState, setLocalState] = useState<LocalStoreState>(() => loadLocalState());

  // Cloud Firestore state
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
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [isFromCache, setIsFromCache] = useState(false);

  const seedingRef = useRef<boolean>(false);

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

  // Persist local state changes
  const updateLocalState = useCallback((updater: (prev: LocalStoreState) => LocalStoreState) => {
    setLocalState((prev) => {
      const next = updater(prev);
      saveLocalState(next);
      return next;
    });
  }, []);

  // Active storage mode: Firebase when configured AND user signed in, otherwise localStorage fallback
  const storageMode: StorageMode = isFirebaseConfigured && user && db ? 'firebase' : 'local';

  // Auth listener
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
        seedingRef.current = false;
      }
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, []);

  // Firestore real-time listeners (ONLY when auth is ready and user is authenticated)
  useEffect(() => {
    if (storageMode !== 'firebase' || !user || !db) return;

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

    const unsubLists = onSnapshot(
      listsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        pendingFlags.lists = snapshot.metadata.hasPendingWrites;
        cacheFlags.lists = snapshot.metadata.fromCache;
        syncMeta();
        const items: ShoppingList[] = snapshot.docs.map((d) => {
          const data = d.data() as DocumentData;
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
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.LISTS);
      }
    );

    const unsubProducts = onSnapshot(
      productsQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        pendingFlags.products = snapshot.metadata.hasPendingWrites;
        cacheFlags.products = snapshot.metadata.fromCache;
        syncMeta();
        const items: CatalogProduct[] = snapshot.docs.map((d) => {
          const data = d.data() as DocumentData;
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
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.PRODUCTS);
      }
    );

    const unsubEntries = onSnapshot(
      entriesQuery,
      { includeMetadataChanges: true },
      (snapshot) => {
        pendingFlags.entries = snapshot.metadata.hasPendingWrites;
        cacheFlags.entries = snapshot.metadata.fromCache;
        syncMeta();
        const items: ListEntry[] = snapshot.docs.map((d) => {
          const data = d.data() as DocumentData;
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
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTIONS.ENTRIES);
      }
    );

    const unsubSettings = onSnapshot(
      settingsRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        pendingFlags.settings = snapshot.metadata.hasPendingWrites;
        cacheFlags.settings = snapshot.metadata.fromCache;
        syncMeta();
        if (snapshot.exists()) {
          const data = snapshot.data() as DocumentData;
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
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `${COLLECTIONS.SETTINGS}/${uid}`);
      }
    );

    return () => {
      unsubLists();
      unsubProducts();
      unsubEntries();
      unsubSettings();
    };
  }, [storageMode, user]);

  // Seed default locations (SanAgus, Sejas) ONCE when a brand-new authenticated user connects
  useEffect(() => {
    if (storageMode !== 'firebase' || !user || !db) return;
    if (!cloudLoadedFlags.lists || !cloudLoadedFlags.settings) return;
    if (cloudSettings.seededDefaults || cloudLists.length > 0 || seedingRef.current) return;

    seedingRef.current = true;
    const uid = user.uid;
    const uidPrefix = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'usr';

    (async () => {
      try {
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
        handleFirestoreError(err, OperationType.WRITE, COLLECTIONS.LISTS);
      }
    })();
  }, [storageMode, user, cloudLoadedFlags.lists, cloudLoadedFlags.settings, cloudSettings.seededDefaults, cloudLists.length]);

  const lists = useMemo(() => {
    const source = storageMode === 'firebase' ? cloudLists : localState.lists;
    return [...source].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  }, [storageMode, cloudLists, localState.lists]);

  const products = storageMode === 'firebase' ? cloudProducts : localState.products;
  const entries = storageMode === 'firebase' ? cloudEntries : localState.entries;
  const settings = storageMode === 'firebase' ? cloudSettings : localState.settings;
  const isLoadingData =
    storageMode === 'firebase' &&
    (!cloudLoadedFlags.lists || !cloudLoadedFlags.products || !cloudLoadedFlags.entries);

  // =========================================================================
  // Auth Actions
  // =========================================================================
  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      pushToast({
        message: 'Firebase no está configurado. Usando modo local.',
        tone: 'warning',
      });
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
        setAuthError('El navegador bloqueó la ventana de Google. Permite ventanas emergentes e inténtalo de nuevo.');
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
        message: 'Sesión cerrada. Ahora estás en modo local.',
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
      const nextOrder = lists.length > 0 ? Math.min(10000, Math.max(...lists.map((l) => l.order)) + 1) : 0;

      if (storageMode === 'firebase' && user && db) {
        const listId = makeSafeId('lst', user.uid);
        const now = Date.now();
        try {
          await setDoc(doc(db, COLLECTIONS.LISTS, listId), {
            id: listId,
            ownerId: user.uid,
            name,
            color,
            order: Math.floor(nextOrder),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          pushToast({ message: `Ubicación "${name}" creada.`, tone: 'success' });
          return { id: listId, ownerId: user.uid, name, color, order: nextOrder, createdAt: now, updatedAt: now };
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `${COLLECTIONS.LISTS}/${listId}`);
        }
      } else {
        const listId = makeSafeId('lst', 'loc');
        const now = Date.now();
        const created: ShoppingList = {
          id: listId,
          ownerId: LOCAL_OWNER_ID,
          name,
          color,
          order: nextOrder,
          createdAt: now,
          updatedAt: now,
        };
        updateLocalState((prev) => ({
          ...prev,
          lists: [...prev.lists, created],
        }));
        pushToast({ message: `Ubicación "${name}" creada.`, tone: 'success' });
        return created;
      }
    },
    [lists, storageMode, user, pushToast, updateLocalState]
  );

  const updateList = useCallback(
    async (listId: string, updates: { name?: string; color?: string }): Promise<boolean> => {
      const target = lists.find((l) => l.id === listId);
      if (!target) return false;

      const nextName =
        updates.name !== undefined ? sanitizeName(updates.name, FIELD_LIMITS.LIST_NAME_MAX) : target.name;
      if (!nextName) {
        pushToast({ message: 'El nombre de la ubicación no puede estar vacío.', tone: 'warning' });
        return false;
      }
      const norm = normalizeProductName(nextName);
      if (lists.some((l) => l.id !== listId && normalizeProductName(l.name) === norm)) {
        pushToast({ message: `Ya existe otra ubicación llamada "${nextName}".`, tone: 'warning' });
        return false;
      }
      const nextColor = updates.color !== undefined ? sanitizeHexColor(updates.color) : target.color;

      if (storageMode === 'firebase' && user && db) {
        try {
          await updateDoc(doc(db, COLLECTIONS.LISTS, listId), {
            name: nextName,
            color: nextColor,
            updatedAt: serverTimestamp(),
          });
          pushToast({ message: `Ubicación "${nextName}" actualizada.`, tone: 'success' });
          return true;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `${COLLECTIONS.LISTS}/${listId}`);
        }
      } else {
        const now = Date.now();
        updateLocalState((prev) => ({
          ...prev,
          lists: prev.lists.map((l) =>
            l.id === listId ? { ...l, name: nextName, color: nextColor, updatedAt: now } : l
          ),
        }));
        pushToast({ message: `Ubicación "${nextName}" actualizada.`, tone: 'success' });
        return true;
      }
    },
    [lists, storageMode, user, pushToast, updateLocalState]
  );

  const reorderList = useCallback(
    async (listId: string, direction: 'up' | 'down') => {
      const idx = lists.findIndex((l) => l.id === listId);
      if (idx === -1) return;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= lists.length) return;

      const reordered = [...lists];
      const temp = reordered[idx];
      reordered[idx] = reordered[swapIdx];
      reordered[swapIdx] = temp;

      if (storageMode === 'firebase' && user && db) {
        try {
          const batch = writeBatch(db);
          reordered.forEach((item, index) => {
            if (item.order !== index) {
              batch.update(doc(db!, COLLECTIONS.LISTS, item.id), {
                order: index,
                updatedAt: serverTimestamp(),
              });
            }
          });
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, COLLECTIONS.LISTS);
        }
      } else {
        const now = Date.now();
        updateLocalState((prev) => ({
          ...prev,
          lists: reordered.map((item, index) => ({
            ...item,
            order: index,
            updatedAt: now,
          })),
        }));
      }
    },
    [lists, storageMode, user, updateLocalState]
  );

  const deleteList = useCallback(
    async (listId: string) => {
      const target = lists.find((l) => l.id === listId);
      if (!target) return;
      const affectedEntries = entries.filter((e) => e.listId === listId);

      if (storageMode === 'firebase' && user && db) {
        try {
          const batch = writeBatch(db);
          for (const e of affectedEntries) {
            batch.delete(doc(db, COLLECTIONS.ENTRIES, e.id));
          }
          batch.delete(doc(db, COLLECTIONS.LISTS, listId));
          await batch.commit();
          pushToast({ message: `Ubicación "${target.name}" eliminada.`, tone: 'neutral' });
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `${COLLECTIONS.LISTS}/${listId}`);
        }
      } else {
        updateLocalState((prev) => ({
          ...prev,
          lists: prev.lists.filter((l) => l.id !== listId),
          entries: prev.entries.filter((e) => e.listId !== listId),
        }));
        pushToast({ message: `Ubicación "${target.name}" eliminada.`, tone: 'neutral' });
      }
    },
    [lists, entries, storageMode, user, pushToast, updateLocalState]
  );

  // =========================================================================
  // Products & Active Entries Actions
  // =========================================================================
  const addProductToLists = useCallback(
    async (input: AddProductInput): Promise<{ ok: boolean; productId?: string }> => {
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

      const resolvedProductId =
        existingProduct?.id ?? makeSafeId('prd', storageMode === 'firebase' ? user?.uid : 'loc');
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
          if (existingEntry.quantity !== quantity && input.quantity !== undefined && input.quantity.trim() !== '') {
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

      if (storageMode === 'firebase' && user && db) {
        try {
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
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, COLLECTIONS.ENTRIES);
        }
      } else {
        const now = Date.now();
        updateLocalState((prev) => {
          let nextProducts = prev.products;
          if (!existingProduct) {
            nextProducts = [
              ...prev.products,
              {
                id: resolvedProductId,
                ownerId: LOCAL_OWNER_ID,
                name: cleanedName,
                normalizedName: normalized,
                isFavorite: Boolean(input.isFavorite),
                lastCheckedAt: null,
                createdAt: now,
                updatedAt: now,
              },
            ];
          } else if (
            input.isFavorite !== undefined &&
            input.isFavorite !== existingProduct.isFavorite
          ) {
            nextProducts = prev.products.map((p) =>
              p.id === resolvedProductId
                ? { ...p, isFavorite: Boolean(input.isFavorite), updatedAt: now }
                : p
            );
          }

          let nextEntries = prev.entries.map((e) => {
            if (toUpdateEntries.some((u) => u.id === e.id)) {
              return { ...e, quantity, updatedAt: now };
            }
            return e;
          });

          for (const listId of toCreateListIds) {
            const entryId = makeEntryId(listId, resolvedProductId);
            if (!nextEntries.some((e) => e.id === entryId)) {
              nextEntries = [
                ...nextEntries,
                {
                  id: entryId,
                  ownerId: LOCAL_OWNER_ID,
                  listId,
                  productId: resolvedProductId,
                  quantity,
                  createdAt: now,
                  updatedAt: now,
                },
              ];
            }
          }

          return {
            ...prev,
            products: nextProducts,
            entries: nextEntries,
          };
        });
      }

      // Informative user feedback (especially on active list duplicate handling)
      if (addedListNames.length > 0 && updatedListNames.length === 0 && alreadySameListNames.length === 0) {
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
    [lists, products, entries, storageMode, user, pushToast, updateLocalState]
  );

  const undoCheckOff = useCallback(
    async (snapshotEntry: ListEntry, previousLastCheckedAt: number | null) => {
      if (storageMode === 'firebase' && user && db) {
        try {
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
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `${COLLECTIONS.ENTRIES}/${snapshotEntry.id}`);
        }
      } else {
        const now = Date.now();
        updateLocalState((prev) => {
          const exists = prev.entries.some((e) => e.id === snapshotEntry.id);
          return {
            ...prev,
            entries: exists ? prev.entries : [...prev.entries, { ...snapshotEntry, updatedAt: now }],
            products: prev.products.map((p) =>
              p.id === snapshotEntry.productId
                ? { ...p, lastCheckedAt: previousLastCheckedAt, updatedAt: now }
                : p
            ),
          };
        });
      }
    },
    [storageMode, user, updateLocalState]
  );

  const checkOffEntry = useCallback(
    async (entryId: string) => {
      const targetEntry = entries.find((e) => e.id === entryId);
      if (!targetEntry) return;

      const product = products.find((p) => p.id === targetEntry.productId);
      const list = lists.find((l) => l.id === targetEntry.listId);
      const previousLastCheckedAt = product?.lastCheckedAt ?? null;

      if (storageMode === 'firebase' && user && db) {
        try {
          const batch = writeBatch(db);
          batch.delete(doc(db, COLLECTIONS.ENTRIES, entryId));
          if (product) {
            batch.update(doc(db, COLLECTIONS.PRODUCTS, product.id), {
              lastCheckedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `${COLLECTIONS.ENTRIES}/${entryId}`);
        }
      } else {
        const now = Date.now();
        updateLocalState((prev) => ({
          ...prev,
          entries: prev.entries.filter((e) => e.id !== entryId),
          products: prev.products.map((p) =>
            p.id === targetEntry.productId
              ? { ...p, lastCheckedAt: now, updatedAt: now }
              : p
          ),
        }));
      }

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
    [entries, products, lists, storageMode, user, updateLocalState, pushToast, undoCheckOff]
  );

  const updateEntryQuantity = useCallback(
    async (entryId: string, rawQuantity: string) => {
      const target = entries.find((e) => e.id === entryId);
      if (!target) return;
      const quantity = sanitizeQuantity(rawQuantity);
      if (quantity === target.quantity) return;

      if (storageMode === 'firebase' && user && db) {
        try {
          await updateDoc(doc(db, COLLECTIONS.ENTRIES, entryId), {
            quantity,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `${COLLECTIONS.ENTRIES}/${entryId}`);
        }
      } else {
        const now = Date.now();
        updateLocalState((prev) => ({
          ...prev,
          entries: prev.entries.map((e) =>
            e.id === entryId ? { ...e, quantity, updatedAt: now } : e
          ),
        }));
      }
    },
    [entries, storageMode, user, updateLocalState]
  );

  const toggleFavorite = useCallback(
    async (productId: string) => {
      const product = products.find((p) => p.id === productId);
      if (!product) return;
      const nextFav = !product.isFavorite;

      if (storageMode === 'firebase' && user && db) {
        try {
          await updateDoc(doc(db, COLLECTIONS.PRODUCTS, productId), {
            isFavorite: nextFav,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `${COLLECTIONS.PRODUCTS}/${productId}`);
        }
      } else {
        const now = Date.now();
        updateLocalState((prev) => ({
          ...prev,
          products: prev.products.map((p) =>
            p.id === productId ? { ...p, isFavorite: nextFav, updatedAt: now } : p
          ),
        }));
      }
    },
    [products, storageMode, user, updateLocalState]
  );

  const renameProduct = useCallback(
    async (productId: string, rawNewName: string): Promise<boolean> => {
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

      if (storageMode === 'firebase' && user && db) {
        try {
          await updateDoc(doc(db, COLLECTIONS.PRODUCTS, productId), {
            name: cleanedName,
            normalizedName,
            updatedAt: serverTimestamp(),
          });
          pushToast({ message: `Producto renombrado a "${cleanedName}".`, tone: 'success' });
          return true;
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `${COLLECTIONS.PRODUCTS}/${productId}`);
        }
      } else {
        const now = Date.now();
        updateLocalState((prev) => ({
          ...prev,
          products: prev.products.map((p) =>
            p.id === productId
              ? { ...p, name: cleanedName, normalizedName, updatedAt: now }
              : p
          ),
        }));
        pushToast({ message: `Producto renombrado a "${cleanedName}".`, tone: 'success' });
        return true;
      }
    },
    [products, storageMode, user, pushToast, updateLocalState]
  );

  const deleteProductPermanently = useCallback(
    async (productId: string) => {
      const product = products.find((p) => p.id === productId);
      if (!product) return;
      const relatedEntries = entries.filter((e) => e.productId === productId);

      if (storageMode === 'firebase' && user && db) {
        try {
          const batch = writeBatch(db);
          for (const e of relatedEntries) {
            batch.delete(doc(db, COLLECTIONS.ENTRIES, e.id));
          }
          batch.delete(doc(db, COLLECTIONS.PRODUCTS, productId));
          await batch.commit();
          pushToast({
            message: `"${product.name}" eliminado definitivamente del catálogo y listas.`,
            tone: 'neutral',
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `${COLLECTIONS.PRODUCTS}/${productId}`);
        }
      } else {
        updateLocalState((prev) => ({
          ...prev,
          products: prev.products.filter((p) => p.id !== productId),
          entries: prev.entries.filter((e) => e.productId !== productId),
        }));
        pushToast({
          message: `"${product.name}" eliminado definitivamente del catálogo y listas.`,
          tone: 'neutral',
        });
      }
    },
    [products, entries, storageMode, user, pushToast, updateLocalState]
  );

  // =========================================================================
  // Settings, Backup & Sample Data
  // =========================================================================
  const updateDefaultSort = useCallback(
    async (sort: SortMode) => {
      if (storageMode === 'firebase' && user && db) {
        const settingsRef = doc(db, COLLECTIONS.SETTINGS, user.uid);
        try {
          if (cloudSettings.seededDefaults || lists.length > 0) {
            await updateDoc(settingsRef, {
              defaultSort: sort,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(settingsRef, {
              ownerId: user.uid,
              defaultSort: sort,
              seededDefaults: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          pushToast({
            message: `Orden predeterminado: ${sort === 'alpha' ? 'Alfabético (A–Z)' : 'Última modificación'}.`,
            tone: 'success',
          });
        } catch (err) {
          // If settings doc didn't exist yet, create it cleanly
          try {
            await setDoc(settingsRef, {
              ownerId: user.uid,
              defaultSort: sort,
              seededDefaults: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (innerErr) {
            handleFirestoreError(innerErr, OperationType.WRITE, `${COLLECTIONS.SETTINGS}/${user.uid}`);
          }
        }
      } else {
        updateLocalState((prev) => ({
          ...prev,
          settings: { ...prev.settings, defaultSort: sort },
        }));
        pushToast({
          message: `Orden predeterminado: ${sort === 'alpha' ? 'Alfabético (A–Z)' : 'Última modificación'}.`,
          tone: 'success',
        });
      }
    },
    [storageMode, user, cloudSettings.seededDefaults, lists.length, pushToast, updateLocalState]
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
      const scope = storageMode === 'firebase' && user ? user.uid : 'loc';
      const ownerId = storageMode === 'firebase' && user ? user.uid : LOCAL_OWNER_ID;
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
          order: typeof rawList.order === 'number' ? Math.max(0, Math.min(10000, Math.floor(rawList.order))) : idx,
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

      if (storageMode === 'firebase' && user && db) {
        try {
          // Commit lists and products first (chunked <= 400 ops), then entries so existsAfter / exists succeed
          const existingListIds = new Set(lists.map((l) => l.id));
          const existingProdIds = new Set(products.map((p) => p.id));
          const existingEntryIds = new Set(entries.map((e) => e.id));

          const stage1Ops: Array<() => void> = [];
          const stage2Ops: Array<() => void> = [];

          // Helper to commit arrays of batch writers in chunks
          const runChunkedBatches = async (
            items: Array<(batch: ReturnType<typeof writeBatch>) => void>
          ) => {
            const CHUNK = 350;
            for (let i = 0; i < items.length; i += CHUNK) {
              const batch = writeBatch(db!);
              items.slice(i, i + CHUNK).forEach((fn) => fn(batch));
              await batch.commit();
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

          void stage1Ops;
          void stage2Ops;
          await runChunkedBatches(stage1Writers);
          await runChunkedBatches(stage2Writers);
          await updateDefaultSort(safeSort);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, COLLECTIONS.PRODUCTS);
        }
      } else {
        updateLocalState((prev) => {
          const listMap = new Map(prev.lists.map((l) => [l.id, l]));
          importedLists.forEach((l) => listMap.set(l.id, l));

          const prodMap = new Map(prev.products.map((p) => [p.id, p]));
          importedProducts.forEach((p) => prodMap.set(p.id, p));

          const entryMap = new Map(prev.entries.map((e) => [e.id, e]));
          importedEntries.forEach((e) => entryMap.set(e.id, e));

          return {
            lists: Array.from(listMap.values()),
            products: Array.from(prodMap.values()),
            entries: Array.from(entryMap.values()),
            settings: { defaultSort: safeSort, seededDefaults: true },
          };
        });
      }

      const summary = `Importados ${importedLists.length} ubicaciones, ${importedProducts.length} productos y ${importedEntries.length} pendientes.`;
      pushToast({ message: summary, tone: 'success' });
      return { ok: true, message: summary };
    },
    [lists, products, entries, storageMode, user, pushToast, updateLocalState, updateDefaultSort]
  );

  const loadSampleData = useCallback(async () => {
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

    const scope = storageMode === 'firebase' && user ? user.uid : 'loc';
    const ownerId = storageMode === 'firebase' && user ? user.uid : LOCAL_OWNER_ID;
    const now = Date.now();

    if (storageMode === 'firebase' && user && db) {
      try {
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
        await batch.commit();
        pushToast({ message: 'Datos de ejemplo cargados.', tone: 'success' });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, COLLECTIONS.PRODUCTS);
      }
    } else {
      updateLocalState((prev) => {
        const nextProducts = [...prev.products];
        const nextEntries = [...prev.entries];
        const normMap = new Map(nextProducts.map((p) => [p.normalizedName, p]));
        const entrySet = new Set(nextEntries.map((e) => e.id));

        sampleItems.forEach((item, index) => {
          const norm = normalizeProductName(item.name);
          let product = normMap.get(norm);
          if (!product) {
            const id = makeSafeId('prd', 'loc');
            const checkedMs = item.boughtAgoHours
              ? now - item.boughtAgoHours * 3600 * 1000
              : null;
            product = {
              id,
              ownerId: LOCAL_OWNER_ID,
              name: item.name,
              normalizedName: norm,
              isFavorite: item.isFavorite,
              lastCheckedAt: checkedMs,
              createdAt: now - (sampleItems.length - index) * 60000,
              updatedAt: now - (sampleItems.length - index) * 60000,
            };
            nextProducts.push(product);
            normMap.set(norm, product);
          }

          const uniqueLists = Array.from(new Set(item.listIds));
          uniqueLists.forEach((lid) => {
            const entryId = makeEntryId(lid, product!.id);
            if (!entrySet.has(entryId)) {
              nextEntries.push({
                id: entryId,
                ownerId: LOCAL_OWNER_ID,
                listId: lid,
                productId: product!.id,
                quantity: sanitizeQuantity(item.quantity),
                createdAt: now - (sampleItems.length - index) * 30000,
                updatedAt: now - (sampleItems.length - index) * 30000,
              });
              entrySet.add(entryId);
            }
          });
        });

        return {
          ...prev,
          products: nextProducts,
          entries: nextEntries,
        };
      });
      pushToast({ message: 'Datos de ejemplo cargados.', tone: 'success' });
    }
  }, [lists, products, entries, storageMode, user, pushToast, updateLocalState]);

  const value: ShoppingContextValue = {
    user,
    authReady,
    authBusy,
    authError,
    storageMode,
    isFirebaseConfigured,
    hasPendingWrites,
    isFromCache,
    isLoadingData,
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
