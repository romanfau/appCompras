import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Database,
  Download,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  FIELD_LIMITS,
  LOCATION_COLORS,
  type CatalogProduct,
  type ShoppingList,
  type SortMode,
} from '../types/shopping';
import {
  AUTHORIZED_EMAILS,
  COLLECTIONS,
  firebaseProjectId,
  firestoreDatabaseId,
  isDevDatabase,
  offlinePersistenceEnabled,
  PROD_FIRESTORE_DATABASE_ID,
} from '../firebase/config';
import { useShoppingStore } from '../store/useShoppingStore';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { compareAlphaEs, formatRelativeTimeEs, normalizeProductName } from '../utils/normalize';
import { SortControl } from './SortControl';
import { ConfirmDialog } from './ConfirmDialog';
import { PWAInstallButton } from './PWAInstallButton';

export const SettingsView: React.FC = () => {
  const {
    user,
    authBusy,
    authError,
    hasPendingWrites,
    signOut,
    clearAuthError,
    lists,
    products,
    entries,
    settings,
    createList,
    updateList,
    reorderList,
    deleteList,
    renameProduct,
    toggleFavorite,
    deleteProductPermanently,
    updateDefaultSort,
    exportBackupJson,
    importBackupJson,
    loadSampleData,
    hasLegacyDatabase,
    isMigratingLegacy,
    migrateFromLegacyDatabase,
    pushToast,
  } = useShoppingStore();

  const isOnline = useOnlineStatus();
  const { isInstalled, swStatus } = usePWAInstall();

  // Location creation & inline edit state
  const [newLocName, setNewLocName] = useState('');
  const [newLocColor, setNewLocColor] = useState(LOCATION_COLORS[2].hex);
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [editLocName, setEditLocName] = useState('');
  const [editLocColor, setEditLocColor] = useState(LOCATION_COLORS[0].hex);
  const [deletingLoc, setDeletingLoc] = useState<ShoppingList | null>(null);

  // Catalog manager state
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogSort, setCatalogSort] = useState<SortMode>(settings.defaultSort);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [editProdName, setEditProdName] = useState('');
  const [deletingProd, setDeletingProd] = useState<CatalogProduct | null>(null);
  const [confirmOfflineSignOut, setConfirmOfflineSignOut] = useState(false);
  const [confirmSyncProdToDev, setConfirmSyncProdToDev] = useState(false);
  const [migrationFeedback, setMigrationFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Backup import ref
  const fileInputRef = useRef<HTMLInputElement>(null);

  const entryCountByList = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      map.set(e.listId, (map.get(e.listId) ?? 0) + 1);
    }
    return map;
  }, [entries]);

  const activeListNamesByProduct = useMemo(() => {
    const listMap = new Map(lists.map((l) => [l.id, l.name]));
    const map = new Map<string, string[]>();
    for (const e of entries) {
      const name = listMap.get(e.listId);
      if (!name) continue;
      const arr = map.get(e.productId) ?? [];
      arr.push(name);
      map.set(e.productId, arr);
    }
    return map;
  }, [entries, lists]);

  const filteredCatalog = useMemo(() => {
    const norm = normalizeProductName(catalogSearch);
    const items = norm
      ? products.filter((p) => p.normalizedName.includes(norm))
      : products;
    return [...items].sort((a, b) =>
      catalogSort === 'alpha' ? compareAlphaEs(a.name, b.name) : b.updatedAt - a.updatedAt
    );
  }, [products, catalogSearch, catalogSort]);

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLocName.trim()) return;
    const created = await createList(newLocName, newLocColor);
    if (created) {
      setNewLocName('');
      const nextColor = LOCATION_COLORS[(lists.length + 2) % LOCATION_COLORS.length].hex;
      setNewLocColor(nextColor);
    }
  };

  const handleExport = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `appCompras-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    pushToast({ message: 'Copia de seguridad JSON descargada.', tone: 'success' });
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importBackupJson(text);
      if (!res.ok) {
        pushToast({ message: res.message, tone: 'error' });
      }
    } finally {
      e.target.value = '';
    }
  };

  const userInitials = (user?.displayName || user?.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="space-y-8 max-w-5xl pb-8">
      {/* =================================================================== */}
      {/* 1. CUENTA, SINCRONIZACIÓN Y APLICACIÓN                              */}
      {/* =================================================================== */}
      <section aria-labelledby="settings-auth-heading" className="space-y-3">
        <div>
          <h2 id="settings-auth-heading" className="text-base font-bold text-zinc-900">
            1. Cuenta, Sincronización y Aplicación
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Acceso con Google, estado de la PWA y detalles del proyecto Firebase.
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-zinc-200/80 overflow-hidden">
          {/* Account Row */}
          <div className="p-5 space-y-4">
            {authError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-sm text-red-800 flex items-start justify-between gap-3">
                <span>{authError}</span>
                <button
                  type="button"
                  onClick={clearAuthError}
                  aria-label="Cerrar error"
                  className="p-1 text-red-500 hover:text-red-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName ?? 'Usuario'}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-full object-cover border border-zinc-200 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-emerald-700 text-white font-bold text-sm flex items-center justify-center shrink-0">
                    {userInitials}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-bold text-zinc-900 truncate">
                    {user?.displayName || 'Cuenta de Google'}
                  </p>
                  <p className="text-xs text-zinc-500 truncate">{user?.email}</p>
                </div>
              </div>

              <div className="shrink-0">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => {
                    if (!isOnline || hasPendingWrites) {
                      setConfirmOfflineSignOut(true);
                    } else {
                      void signOut();
                    }
                  }}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full sm:w-auto rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-4 py-2 text-sm font-semibold text-zinc-700 transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Cerrar sesión</span>
                </button>
              </div>
            </div>
          </div>

          {/* App & Connectivity Display Strip */}
          <dl className="px-5 py-4 border-t border-zinc-100 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
            <div>
              <dt className="text-xs text-zinc-500">Versión</dt>
              <dd className="mt-1 font-display text-lg font-bold tracking-tight text-zinc-900 tabular-nums">
                v{APP_VERSION}
              </dd>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {isDevDatabase ? 'Entorno de desarrollo' : 'Entorno de producción'}
              </p>
            </div>

            <div>
              <dt className="text-xs text-zinc-500">Estado de red</dt>
              <dd className="mt-1 text-sm font-bold text-zinc-900 inline-flex items-center gap-1.5">
                {isOnline ? (
                  <>
                    <Wifi className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>En línea</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Sin conexión</span>
                  </>
                )}
              </dd>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {isOnline
                  ? hasPendingWrites
                    ? 'Sincronizando cambios...'
                    : 'Todo sincronizado'
                  : 'Cambios en cola local'}
              </p>
            </div>

            <div>
              <dt className="text-xs text-zinc-500">Modo de ejecución</dt>
              <dd className="mt-1 text-sm font-bold text-zinc-900">
                {isInstalled ? 'PWA instalada' : 'Navegador web'}
              </dd>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {swStatus === 'active'
                  ? 'Caché offline activa'
                  : swStatus === 'registering'
                    ? 'Preparando caché offline...'
                    : 'Sin Service Worker'}
              </p>
            </div>

            <div>
              <dt className="text-xs text-zinc-500">Persistencia offline</dt>
              <dd className="mt-1 text-sm font-bold text-zinc-900">
                {offlinePersistenceEnabled ? 'IndexedDB activa' : 'Estándar'}
              </dd>
              <p className="text-[11px] text-zinc-500 mt-0.5">Firebase Firestore local</p>
            </div>
          </dl>

          {/* Firebase Infrastructure Display Grid */}
          <dl className="px-5 py-4 border-t border-zinc-100 bg-zinc-50/70 grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-4">
            <div>
              <dt className="text-xs text-zinc-500">Proyecto Firebase</dt>
              <dd className="mt-1 font-mono text-sm sm:text-[15px] font-semibold text-zinc-900 break-all">
                {firebaseProjectId}
              </dd>
            </div>

            <div>
              <dt className="text-xs text-zinc-500">Base de datos</dt>
              <dd className="mt-1 font-mono text-sm sm:text-[15px] font-semibold text-zinc-900">
                {firestoreDatabaseId}
              </dd>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                {isDevDatabase ? 'Desarrollo / pruebas' : 'Producción'}
              </p>
            </div>

            <div>
              <dt className="text-xs text-zinc-500">Aislamiento y seguridad</dt>
              <dd className="mt-1 text-sm sm:text-[15px] font-bold text-zinc-900">
                {AUTHORIZED_EMAILS.length > 0 ? 'Acceso exclusivo' : 'Datos privados'}
              </dd>
              <p className="text-[11px] text-zinc-500 mt-0.5 break-all">
                {AUTHORIZED_EMAILS.length > 0
                  ? `Solo ${AUTHORIZED_EMAILS.join(', ')} · appCompras_*`
                  : 'appCompras_* · por usuario'}
              </p>
            </div>

            <div className="sm:col-span-3 pt-3 border-t border-zinc-200/60">
              <dt className="text-xs text-zinc-500">
                Colecciones Firestore ({Object.values(COLLECTIONS).length})
              </dt>
              <dd className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs sm:text-[13px] font-medium text-zinc-800">
                {Object.values(COLLECTIONS).map((colName, idx) => (
                  <React.Fragment key={colName}>
                    {idx > 0 && (
                      <span aria-hidden="true" className="text-zinc-300 select-none">
                        ·
                      </span>
                    )}
                    <span>{colName}</span>
                  </React.Fragment>
                ))}
              </dd>
            </div>
          </dl>

          {/* PWA Install & Home Screen Guidance */}
          <div className="px-5 py-4 border-t border-zinc-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-zinc-600 leading-relaxed">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-800">
                <Smartphone className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>Instalar en tu pantalla de inicio (uso sin cobertura)</span>
              </div>
              <p>
                <strong>iOS (Safari):</strong> <em>Compartir</em> →{' '}
                <em>Añadir a pantalla de inicio</em>
                <span aria-hidden="true" className="mx-1.5 text-zinc-300">
                  ·
                </span>
                <strong>Android (Chrome):</strong> Menú <em>⋮</em> → <em>Instalar aplicación</em>
              </p>
            </div>
            <div className="shrink-0">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 2. GESTIÓN DE UBICACIONES (LISTAS)                                  */}
      {/* =================================================================== */}
      <section aria-labelledby="settings-locations-heading" className="space-y-3">
        <div>
          <h2 id="settings-locations-heading" className="text-base font-bold text-zinc-900">
            2. Gestión de Ubicaciones (Listas)
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Crea, renombra, asigna color, reordena o elimina tus listas reales.
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-zinc-200/80 overflow-hidden">
          <ul className="divide-y divide-zinc-100">
            {lists.map((loc, idx) => {
              const count = entryCountByList.get(loc.id) ?? 0;
              const isEditing = editingLocId === loc.id;

              return (
                <li key={loc.id} className="p-4">
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          maxLength={FIELD_LIMITS.LIST_NAME_MAX}
                          value={editLocName}
                          onChange={(e) => setEditLocName(e.target.value)}
                          className="flex-1 min-h-[42px] rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await updateList(loc.id, {
                                name: editLocName,
                                color: editLocColor,
                              });
                              if (ok) setEditingLocId(null);
                            }}
                            className="inline-flex items-center gap-1 min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-semibold text-white"
                          >
                            <Check className="w-4 h-4" />
                            Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingLocId(null)}
                            className="min-h-[42px] rounded-xl border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {LOCATION_COLORS.map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => setEditLocColor(c.hex)}
                            aria-label={c.label}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                              editLocColor.toLowerCase() === c.hex.toLowerCase()
                                ? 'ring-2 ring-offset-2 ring-zinc-900'
                                : ''
                            }`}
                            style={{ backgroundColor: c.hex }}
                          >
                            {editLocColor.toLowerCase() === c.hex.toLowerCase() && (
                              <Check className="w-3.5 h-3.5 text-white" />
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-4 h-4 rounded-full shrink-0"
                          style={{ backgroundColor: loc.color }}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-zinc-900 truncate">{loc.name}</p>
                          <p className="text-xs text-zinc-500 tabular-nums">
                            {count === 0
                              ? 'Sin pendientes'
                              : count === 1
                                ? '1 producto pendiente'
                                : `${count} productos pendientes`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => void reorderList(loc.id, 'up')}
                          aria-label={`Subir ${loc.name}`}
                          className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 disabled:opacity-30"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === lists.length - 1}
                          onClick={() => void reorderList(loc.id, 'down')}
                          aria-label={`Bajar ${loc.name}`}
                          className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 disabled:opacity-30"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLocId(loc.id);
                            setEditLocName(loc.name);
                            setEditLocColor(loc.color);
                          }}
                          aria-label={`Editar ${loc.name}`}
                          className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingLoc(loc)}
                          aria-label={`Eliminar ${loc.name}`}
                          className="min-h-[40px] min-w-[38px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Add new location inline form */}
          <form
            onSubmit={handleCreateLocation}
            className="p-4 bg-zinc-50/70 border-t border-zinc-100 space-y-3"
          >
            <p className="text-xs font-semibold text-zinc-600">Añadir nueva ubicación</p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                maxLength={FIELD_LIMITS.LIST_NAME_MAX}
                value={newLocName}
                onChange={(e) => setNewLocName(e.target.value)}
                placeholder="Nombre (ej. Frutería, Mercadona, Farmacia...)"
                className="flex-1 min-h-[44px] rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newLocName.trim()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-zinc-900 hover:bg-emerald-700 disabled:bg-zinc-200 disabled:text-zinc-400 px-5 py-2 text-sm font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Añadir ubicación</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {LOCATION_COLORS.map((c) => {
                const active = newLocColor.toLowerCase() === c.hex.toLowerCase();
                return (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setNewLocColor(c.hex)}
                    title={c.label}
                    aria-label={c.label}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition-transform ${
                      active ? 'ring-2 ring-offset-2 ring-zinc-900 scale-105' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  >
                    {active && <Check className="w-3.5 h-3.5 text-white" />}
                  </button>
                );
              })}
            </div>
          </form>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 3. GESTIÓN DEL CATÁLOGO (MEMORIA DE PRODUCTOS)                      */}
      {/* =================================================================== */}
      <section aria-labelledby="settings-catalog-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="settings-catalog-heading" className="text-base font-bold text-zinc-900">
              3. Gestión del Catálogo ({products.length})
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Memoria de todos tus productos. Renombra, gestiona Favoritos o elimina definitivamente.
            </p>
          </div>
          <SortControl value={catalogSort} onChange={setCatalogSort} compact />
        </div>

        <div className="rounded-2xl bg-white border border-zinc-200/80 overflow-hidden">
          <div className="p-3.5 border-b border-zinc-100">
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Buscar en el catálogo..."
                className="w-full min-h-[42px] rounded-xl border border-zinc-200 bg-zinc-50/70 pl-10 pr-9 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:bg-white focus:border-emerald-600 focus:outline-none"
              />
              {catalogSearch && (
                <button
                  type="button"
                  onClick={() => setCatalogSearch('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-zinc-500">
              {products.length === 0
                ? 'Todavía no hay productos guardados en el catálogo.'
                : 'No hay productos que coincidan con tu búsqueda.'}
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100 max-h-[380px] overflow-y-auto">
              {filteredCatalog.map((prod) => {
                const isEditing = editingProdId === prod.id;
                const activeInLists = activeListNamesByProduct.get(prod.id) ?? [];

                return (
                  <li key={prod.id} className="px-4 py-3 flex items-center justify-between gap-2">
                    {isEditing ? (
                      <div className="flex-1 flex items-center gap-2">
                        <input
                          type="text"
                          autoFocus
                          maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                          value={editProdName}
                          onChange={(e) => setEditProdName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setEditingProdId(null);
                          }}
                          className="flex-1 min-h-[40px] rounded-xl border border-zinc-300 px-3 py-1.5 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await renameProduct(prod.id, editProdName);
                            if (ok) setEditingProdId(null);
                          }}
                          className="min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 text-xs font-semibold text-white"
                        >
                          Guardar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingProdId(null)}
                          className="min-h-[40px] rounded-xl border border-zinc-200 px-3 text-xs font-medium text-zinc-600"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-zinc-900 truncate">{prod.name}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                            <span>{formatRelativeTimeEs(prod.lastCheckedAt)}</span>
                            {activeInLists.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-700 font-medium">
                                  Pendiente en {activeInLists.join(', ')}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void toggleFavorite(prod.id)}
                            aria-label={prod.isFavorite ? 'Quitar de Favoritos' : 'Marcar como Favorito'}
                            className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
                              prod.isFavorite
                                ? 'text-amber-500 hover:bg-amber-50'
                                : 'text-zinc-300 hover:text-amber-500 hover:bg-zinc-100'
                            }`}
                          >
                            <Star className={`w-4 h-4 ${prod.isFavorite ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProdId(prod.id);
                              setEditProdName(prod.name);
                            }}
                            aria-label={`Renombrar ${prod.name}`}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingProd(prod)}
                            aria-label={`Eliminar definitivamente ${prod.name}`}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {/* Default sort preference for lists */}
          <div className="p-4 bg-zinc-50/70 border-t border-zinc-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-zinc-700">
                Orden predeterminado al abrir listas
              </p>
              <p className="text-[11px] text-zinc-500">
                Se aplica por defecto en Todo y en cada ubicación.
              </p>
            </div>
            <SortControl
              value={settings.defaultSort}
              onChange={(next) => {
                setCatalogSort(next);
                void updateDefaultSort(next);
              }}
            />
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 4. OTROS AJUSTES Y MANTENIMIENTO                                    */}
      {/* =================================================================== */}
      <section aria-labelledby="settings-other-heading" className="space-y-3">
        <div>
          <h2 id="settings-other-heading" className="text-base font-bold text-zinc-900">
            4. Otros ajustes y mantenimiento
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            {isDevDatabase
              ? 'Copias de seguridad JSON y herramientas de desarrollo.'
              : 'Copias de seguridad JSON para exportar o restaurar tus datos.'}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-zinc-200/80 p-5 space-y-5">
          {/* Backup Export / Import */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-zinc-700">Copia de seguridad (JSON)</p>
              <p className="text-[11px] text-zinc-500">
                Exporta o restaura tus ubicaciones, catálogo, favoritos y listas pendientes.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-emerald-700" />
                <span>Exportar JSON</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 min-h-[42px] rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap"
              >
                <Upload className="w-4 h-4 text-zinc-600" />
                <span>Importar JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleImportFile(e)}
                className="hidden"
              />
            </div>
          </div>

          {/* Dev-only: Clean copy from Production (dbcompras) -> Development (dbcompras-dev) */}
          {isDevDatabase && hasLegacyDatabase && (
            <div className="pt-4 border-t border-zinc-100 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-zinc-700">
                    Copiar datos de producción a desarrollo
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    Limpia <span className="font-mono">{firestoreDatabaseId}</span> y copia
                    exactamente los datos de{' '}
                    <span className="font-mono">{PROD_FIRESTORE_DATABASE_ID}</span> sin modificar
                    producción.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!isOnline || isMigratingLegacy}
                  onClick={() => setConfirmSyncProdToDev(true)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-200 disabled:text-zinc-400 px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {isMigratingLegacy ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Database className="w-3.5 h-3.5" />
                  )}
                  <span>{isMigratingLegacy ? 'Copiando...' : 'Copiar ahora'}</span>
                </button>
              </div>
              {migrationFeedback && (
                <p
                  className={`text-[11px] rounded-lg px-2.5 py-1.5 ${
                    migrationFeedback.ok
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200/70'
                      : 'bg-zinc-50 text-zinc-600 border border-zinc-200/80'
                  }`}
                >
                  {migrationFeedback.message}
                </p>
              )}
            </div>
          )}

          {/* Dev-only: Sample Data Loader */}
          {isDevDatabase && (
            <div className="pt-4 border-t border-zinc-100 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-zinc-700">Datos de prueba</p>
                <p className="text-[11px] text-zinc-500">
                  Añade productos de ejemplo en SanAgus y Sejas sin borrar los tuyos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadSampleData()}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-zinc-100 hover:bg-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                <span>Cargar ejemplo</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Confirm delete location */}
      <ConfirmDialog
        open={Boolean(deletingLoc)}
        title={`¿Eliminar la ubicación "${deletingLoc?.name ?? ''}"?`}
        description={
          deletingLoc && (entryCountByList.get(deletingLoc.id) ?? 0) > 0
            ? `Esta lista tiene ${entryCountByList.get(deletingLoc.id)} productos pendientes que dejarán de mostrarse en ella. Los productos seguirán guardados en tu catálogo.`
            : 'Se eliminará esta ubicación. Los productos del catálogo no se verán afectados.'
        }
        confirmLabel="Eliminar ubicación"
        onCancel={() => setDeletingLoc(null)}
        onConfirm={async () => {
          if (!deletingLoc) return;
          const id = deletingLoc.id;
          setDeletingLoc(null);
          await deleteList(id);
        }}
      />

      {/* Confirm permanent delete product */}
      <ConfirmDialog
        open={Boolean(deletingProd)}
        title={`¿Eliminar "${deletingProd?.name ?? ''}" definitivamente?`}
        description="Se borrará por completo del catálogo, de Favoritos y de cualquier lista donde esté pendiente. Esta acción no se puede deshacer."
        confirmLabel="Eliminar definitivamente"
        onCancel={() => setDeletingProd(null)}
        onConfirm={async () => {
          if (!deletingProd) return;
          const id = deletingProd.id;
          setDeletingProd(null);
          await deleteProductPermanently(id);
        }}
      />
      {/* Confirm sign out while offline or with pending changes */}
      <ConfirmDialog
        open={confirmOfflineSignOut}
        title="¿Cerrar sesión ahora?"
        description={
          !isOnline
            ? 'Ahora mismo estás sin conexión. Si cierras sesión necesitarás conexión a internet para volver a iniciar sesión y entrar en tus listas.'
            : 'Hay cambios pendientes de sincronizarse con Firebase. Espera unos segundos o confirma si quieres cerrar sesión igualmente.'
        }
        confirmLabel="Cerrar sesión"
        onCancel={() => setConfirmOfflineSignOut(false)}
        onConfirm={async () => {
          setConfirmOfflineSignOut(false);
          await signOut();
        }}
      />

      {/* Confirm clean copy from production to development */}
      {isDevDatabase && (
        <ConfirmDialog
          open={confirmSyncProdToDev}
          title="¿Reemplazar desarrollo con producción?"
          description={`Se limpiarán todos los datos actuales de ${firestoreDatabaseId} (incluidos registros de prueba o extra) y se copiarán exactamente las listas, catálogo y pendientes de ${PROD_FIRESTORE_DATABASE_ID}. La base de producción no se modificará.`}
          confirmLabel="Limpiar y copiar"
          onCancel={() => setConfirmSyncProdToDev(false)}
          onConfirm={async () => {
            setConfirmSyncProdToDev(false);
            setMigrationFeedback(null);
            const res = await migrateFromLegacyDatabase();
            setMigrationFeedback({ ok: res.ok && res.migrated > 0, message: res.message });
          }}
        />
      )}
    </div>
  );
};
