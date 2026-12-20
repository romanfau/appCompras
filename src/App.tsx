import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ListChecks,
  Plus,
  RefreshCw,
  Settings,
  Star,
} from 'lucide-react';
import { APP_VERSION, type EnrichedEntry, type ShoppingList, type ViewTab } from './types/shopping';
import { firestoreDatabaseId, isDevDatabase } from './firebase/config';
import { ShoppingProvider, useShoppingStore } from './store/useShoppingStore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConnectivityBadge, OfflineBanner } from './components/ConnectivityBadge';
import { LoginView } from './components/LoginView';
import { ShoppingListView } from './components/ShoppingListView';
import { FavoritesView } from './components/FavoritesView';
import { SettingsView } from './components/SettingsView';
import { AddProductSheet } from './components/AddProductSheet';
import { EditEntryModal } from './components/EditEntryModal';
import { LocationQuickModal } from './components/LocationQuickModal';
import { ToastContainer } from './components/ToastContainer';

const LAST_VIEW_STORAGE_KEY = 'appCompras_last_view_v1';

type PersistedView =
  | { tab: 'todo' }
  | { tab: 'favorites' }
  | { tab: 'list'; listId: string };

function loadLastView(): { tab: ViewTab; listId: string | null } {
  try {
    const raw = localStorage.getItem(LAST_VIEW_STORAGE_KEY);
    if (!raw) return { tab: 'todo', listId: null };
    const parsed = JSON.parse(raw) as Partial<PersistedView>;
    if (parsed.tab === 'list' && typeof parsed.listId === 'string' && parsed.listId.trim()) {
      return { tab: 'list', listId: parsed.listId };
    }
    if (parsed.tab === 'favorites') {
      return { tab: 'favorites', listId: null };
    }
    return { tab: 'todo', listId: null };
  } catch {
    return { tab: 'todo', listId: null };
  }
}

function saveLastView(view: PersistedView): void {
  try {
    localStorage.setItem(LAST_VIEW_STORAGE_KEY, JSON.stringify(view));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

const AppShell: React.FC = () => {
  const {
    user,
    authReady,
    authBusy,
    isLoadingData,
    databaseRestoring,
    retryConnection,
    lists,
    products,
    entries,
  } = useShoppingStore();

  const [initialView] = useState(() => loadLastView());
  const [activeTab, setActiveTab] = useState<ViewTab>(initialView.tab);
  const [selectedListId, setSelectedListId] = useState<string | null>(initialView.listId);

  // Modals & sheets
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addDefaultListId, setAddDefaultListId] = useState<string | null>(null);
  const [editingEntry, setEditingEntry] = useState<EnrichedEntry | null>(null);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState<ShoppingList | null>(null);

  // Sync browser tab title with environment and version
  useEffect(() => {
    document.title = isDevDatabase
      ? `appCompras-dev v${APP_VERSION} — Listas de la compra`
      : `appCompras v${APP_VERSION} — Listas de la compra`;
  }, []);

  // If the currently viewed location gets deleted (once auth & lists are loaded), fall back cleanly to Todo
  useEffect(() => {
    if (!authReady || !user || isLoadingData) return;
    if (activeTab === 'list' && selectedListId && !lists.some((l) => l.id === selectedListId)) {
      setSelectedListId(null);
      setActiveTab('todo');
      saveLastView({ tab: 'todo' });
    }
  }, [authReady, user, isLoadingData, activeTab, selectedListId, lists]);

  // Pending counts by location & totals
  const countByList = useMemo(() => {
    const map = new Map<string, number>();
    const validProducts = new Set(products.map((p) => p.id));
    for (const e of entries) {
      if (!validProducts.has(e.productId)) continue;
      map.set(e.listId, (map.get(e.listId) ?? 0) + 1);
    }
    return map;
  }, [entries, products]);

  const totalPendingCount = useMemo(() => {
    const validLists = new Set(lists.map((l) => l.id));
    const validProducts = new Set(products.map((p) => p.id));
    return entries.filter((e) => validLists.has(e.listId) && validProducts.has(e.productId)).length;
  }, [entries, lists, products]);

  const favoritesCount = useMemo(
    () => products.filter((p) => p.isFavorite).length,
    [products]
  );

  const activeList = useMemo(
    () =>
      activeTab === 'list' && selectedListId
        ? lists.find((l) => l.id === selectedListId) ?? null
        : null,
    [activeTab, selectedListId, lists]
  );

  const openList = (listId: string) => {
    setSelectedListId(listId);
    setActiveTab('list');
    saveLastView({ tab: 'list', listId });
  };

  const openTodo = () => {
    setActiveTab('todo');
    setSelectedListId(null);
    saveLastView({ tab: 'todo' });
  };

  const openFavorites = () => {
    setActiveTab('favorites');
    setSelectedListId(null);
    saveLastView({ tab: 'favorites' });
  };

  const handleOpenAdd = (defaultList: string | null) => {
    setAddDefaultListId(defaultList);
    setAddSheetOpen(true);
  };

  const isRestoringList = activeTab === 'list' && !activeList && (!authReady || isLoadingData);

  const currentViewTitle =
    activeTab === 'todo'
      ? 'Todo'
      : activeTab === 'favorites'
        ? 'Favoritos'
        : activeTab === 'settings'
          ? 'Configuración'
          : activeList?.name ?? (isRestoringList ? 'Cargando lista...' : 'Ubicaciones');

  const currentDefaultListForAdd =
    activeTab === 'list' && activeList ? activeList.id : null;

  const userInitials = (user?.displayName || user?.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  const handleAvatarClick = () => {
    setActiveTab('settings');
  };

  // While Firebase Auth restores the persisted IndexedDB session (online or offline), show a clean splash
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F7F8F7] text-[#141816] flex flex-col items-center justify-center gap-3 p-6">
        <div className="w-12 h-12 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shadow-sm">
          <CheckSquare className="w-6 h-6 stroke-[2.25]" />
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-lg font-extrabold tracking-tight text-zinc-900">
            {isDevDatabase ? 'appCompras-dev' : 'appCompras'}
          </span>
          <span className="text-[11px] font-semibold text-zinc-400 tabular-nums">
            v{APP_VERSION}
          </span>
        </div>
        <span className="text-xs text-zinc-500">Cargando sesión...</span>
      </div>
    );
  }

  // Require Google Sign-In on first launch (no local fallback mode)
  if (!user) {
    return (
      <>
        <LoginView />
        <ToastContainer />
      </>
    );
  }

  const renderTopMenuItems = () => (
    <>
      <button
        type="button"
        onClick={openTodo}
        className={`inline-flex items-center gap-1.5 min-h-[38px] rounded-full px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
          activeTab === 'todo'
            ? 'bg-emerald-50 text-emerald-900'
            : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
        }`}
      >
        <ListChecks
          className={`w-4 h-4 shrink-0 ${
            activeTab === 'todo' ? 'text-emerald-700' : 'text-zinc-400'
          }`}
        />
        <span>Todo</span>
        <span
          className={`text-xs tabular-nums ${
            activeTab === 'todo' ? 'text-emerald-700 font-semibold' : 'text-zinc-400'
          }`}
        >
          {totalPendingCount}
        </span>
      </button>

      {lists.map((loc) => {
        const isSelected = activeTab === 'list' && selectedListId === loc.id;
        const count = countByList.get(loc.id) ?? 0;
        return (
          <button
            key={loc.id}
            type="button"
            onClick={() => openList(loc.id)}
            aria-current={isSelected ? 'page' : undefined}
            style={isSelected ? { backgroundColor: loc.color } : undefined}
            className={`inline-flex items-center gap-2 min-h-[38px] rounded-full px-3.5 py-1.5 text-sm whitespace-nowrap shrink-0 transition-colors ${
              isSelected
                ? 'text-white font-semibold shadow-2xs'
                : 'font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${isSelected ? 'bg-white/90' : ''}`}
              style={isSelected ? undefined : { backgroundColor: loc.color }}
            />
            <span>{loc.name}</span>
            <span
              className={`text-xs tabular-nums ${
                isSelected ? 'text-white/85 font-semibold' : 'text-zinc-400'
              }`}
            >
              {count}
            </span>
          </button>
        );
      })}

      <button
        type="button"
        onClick={() => {
          setEditingLocation(null);
          setLocationModalOpen(true);
        }}
        aria-label="Nueva ubicación"
        title="Nueva ubicación"
        className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-full border border-dashed border-zinc-300 text-zinc-500 hover:text-emerald-700 hover:border-emerald-500 hover:bg-emerald-50/40 transition-colors shrink-0"
      >
        <Plus className="w-4 h-4" />
      </button>

      <span className="h-4 w-px bg-zinc-200 mx-0.5 shrink-0" aria-hidden="true" />

      <button
        type="button"
        onClick={openFavorites}
        className={`inline-flex items-center gap-1.5 min-h-[38px] rounded-full px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
          activeTab === 'favorites'
            ? 'bg-amber-50 text-amber-950'
            : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
        }`}
      >
        <Star
          className={`w-4 h-4 shrink-0 ${
            activeTab === 'favorites' ? 'fill-amber-500 text-amber-500' : 'text-zinc-400'
          }`}
        />
        <span>Favoritos</span>
        <span
          className={`text-xs tabular-nums ${
            activeTab === 'favorites' ? 'text-amber-700 font-semibold' : 'text-zinc-400'
          }`}
        >
          {favoritesCount}
        </span>
      </button>
    </>
  );

  return (
    <div className="min-h-screen bg-[#F7F8F7] text-[#141816] flex flex-col">
      {/* ================================================================= */}
      {/* TOP NAVIGATION HEADER (Brand + Top Menus + Avatar & Settings Icon)*/}
      {/* ================================================================= */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-zinc-200/80 pt-safe">
        <div className="max-w-6xl mx-auto px-4 lg:px-8 h-14 lg:h-16 flex items-center justify-between gap-4">
          {/* Left: Brand Wordmark */}
          <button
            type="button"
            onClick={openTodo}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-xl py-1"
          >
            <div className="w-8 h-8 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <CheckSquare className="w-4.5 h-4.5 stroke-[2.25]" />
            </div>
            <span className="flex items-baseline gap-1.5">
              <span className="font-display text-lg font-extrabold tracking-tight text-zinc-900">
                {isDevDatabase ? 'appCompras-dev' : 'appCompras'}
              </span>
              <span className="text-[11px] font-semibold text-zinc-400 tabular-nums">
                v{APP_VERSION}
              </span>
            </span>
          </button>

          {/* Center: Top Navigation Menu (Desktop >= lg) */}
          <nav
            aria-label="Navegación principal"
            className="hidden lg:flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0"
          >
            {renderTopMenuItems()}
          </nav>

          {/* Right: Connectivity + User Avatar + Settings Gear Icon ONLY */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ConnectivityBadge compact onClick={() => setActiveTab('settings')} />

            {/* User Avatar */}
            <button
              type="button"
              disabled={authBusy}
              onClick={handleAvatarClick}
              title={`${user.displayName || 'Usuario'} (${user.email || ''})`}
              aria-label={`Cuenta de ${user.displayName || user.email || 'usuario'}`}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-zinc-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName ?? 'Usuario'}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-zinc-200"
                />
              ) : (
                <span className="w-8 h-8 rounded-full bg-emerald-700 text-white text-xs font-bold flex items-center justify-center">
                  {userInitials}
                </span>
              )}
            </button>

            {/* Settings Icon Only (right next to User Avatar) */}
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              title="Configuración"
              aria-label="Configuración"
              aria-current={activeTab === 'settings' ? 'page' : undefined}
              className={`min-h-[44px] min-w-[44px] -mr-1.5 flex items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                activeTab === 'settings'
                  ? 'text-emerald-700 bg-emerald-50'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Discrete Offline Banner when browser has no signal */}
      <OfflineBanner />

      {/* Transient Firebase restore notice (auto-retries every few seconds) */}
      {databaseRestoring && (
        <div
          role="status"
          aria-live="polite"
          className="bg-amber-50 border-b border-amber-200/90 px-4 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-center gap-2.5"
        >
          <RefreshCw className="w-3.5 h-3.5 shrink-0 text-amber-700 animate-spin" />
          <span>
            La base de datos <strong className="font-mono">{firestoreDatabaseId}</strong> está
            completando una restauración en Firebase. Reintentando conexión automáticamente...
          </span>
          <button
            type="button"
            onClick={retryConnection}
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
          >
            Reintentar ahora
          </button>
        </div>
      )}

      {/* Mobile / Tablet Top Menu Bar (below header, scrollable in normal flow to respect 15% sticky cap) */}
      <nav
        aria-label="Navegación principal móvil"
        className="lg:hidden bg-white border-b border-zinc-200/70 px-4 py-2 overflow-x-auto no-scrollbar"
      >
        <div className="flex items-center gap-1.5 w-max">{renderTopMenuItems()}</div>
      </nav>

      {/* ================================================================= */}
      {/* MAIN WORKSPACE                                                    */}
      {/* ================================================================= */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 lg:px-8 pt-5 pb-28 lg:py-7">
        {/* Contextual View Header + Primary Action CTA */}
        <div className="flex items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeTab === 'list' && activeList && (
              <span
                className="w-3.5 h-3.5 rounded-full shrink-0"
                style={{ backgroundColor: activeList.color }}
              />
            )}
            <h1 className="font-display text-xl lg:text-2xl font-bold tracking-tight text-zinc-900 truncate">
              {currentViewTitle}
            </h1>
          </div>

          {activeTab !== 'settings' && (
            <button
              type="button"
              onClick={() => handleOpenAdd(currentDefaultListForAdd)}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-sm font-semibold text-white shadow-2xs transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Añadir producto</span>
            </button>
          )}
        </div>

        {activeTab === 'todo' && (
          <ShoppingListView
            activeListId={null}
            onOpenAdd={handleOpenAdd}
            onSelectEntry={setEditingEntry}
            onNavigateToList={openList}
          />
        )}

        {activeTab === 'list' && activeList && (
          <ShoppingListView
            activeListId={activeList.id}
            onOpenAdd={handleOpenAdd}
            onSelectEntry={setEditingEntry}
            onNavigateToList={openList}
            onEditList={(loc) => {
              setEditingLocation(loc);
              setLocationModalOpen(true);
            }}
          />
        )}

        {isRestoringList && (
          <div className="space-y-2.5 pt-2">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-14 rounded-2xl bg-zinc-100 animate-pulse border border-zinc-200/50"
              />
            ))}
          </div>
        )}

        {activeTab === 'favorites' && <FavoritesView onOpenAdd={handleOpenAdd} />}

        {activeTab === 'settings' && <SettingsView />}
      </main>

      {/* ================================================================= */}
      {/* MOBILE THUMB-ZONE FLOATING ADD CTA                                */}
      {/* ================================================================= */}
      {activeTab !== 'settings' && (
        <button
          type="button"
          onClick={() => handleOpenAdd(currentDefaultListForAdd)}
          className="sm:hidden fixed right-4 bottom-6 z-30 inline-flex items-center gap-2 h-12 rounded-2xl bg-emerald-700 hover:bg-emerald-800 active:scale-95 text-white px-5 text-sm font-semibold shadow-lg shadow-emerald-950/20 transition-transform"
        >
          <Plus className="w-5 h-5" />
          <span>Añadir</span>
        </button>
      )}

      {/* ================================================================= */}
      {/* MODALS, SHEETS & TOASTS                                           */}
      {/* ================================================================= */}
      <AddProductSheet
        open={addSheetOpen}
        defaultListId={addDefaultListId}
        onClose={() => setAddSheetOpen(false)}
      />

      <EditEntryModal item={editingEntry} onClose={() => setEditingEntry(null)} />

      <LocationQuickModal
        open={locationModalOpen}
        editingList={editingLocation}
        onClose={() => {
          setLocationModalOpen(false);
          setEditingLocation(null);
        }}
        onCreated={(created) => openList(created.id)}
      />

      <ToastContainer />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <ShoppingProvider>
        <AppShell />
      </ShoppingProvider>
    </ErrorBoundary>
  );
}
