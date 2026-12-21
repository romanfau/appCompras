import React, { useEffect, useMemo, useState } from 'react';
import { ListChecks, Plus, Star } from 'lucide-react';
import { APP_CONFIG } from './core/config/appConfig';
import { AppCoreProvider, useAppCore } from './core/store/useAppCore';
import { CoreLayout } from './core/components/CoreLayout';
import { ErrorBoundary } from './core/components/ErrorBoundary';
import {
  type EnrichedEntry,
  type ShoppingList,
  type ViewTab,
} from './features/shopping/types/shopping';
import { ShoppingProvider, useShoppingStore } from './features/shopping/store/useShoppingStore';
import { ShoppingListView } from './features/shopping/components/ShoppingListView';
import { FavoritesView } from './features/shopping/components/FavoritesView';
import { SettingsView } from './features/shopping/components/SettingsView';
import { AddProductSheet } from './features/shopping/components/AddProductSheet';
import { EditEntryModal } from './features/shopping/components/EditEntryModal';
import { LocationQuickModal } from './features/shopping/components/LocationQuickModal';

const LAST_VIEW_STORAGE_KEY = `${APP_CONFIG.storagePrefix}last_view_v1`;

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

const ShoppingWorkspace: React.FC = () => {
  const { user, authReady } = useAppCore();
  const { isLoadingData, lists, products, entries } = useShoppingStore();

  const [initialView] = useState(() => loadLastView());
  const [activeTab, setActiveTab] = useState<ViewTab>(initialView.tab);
  const [selectedListId, setSelectedListId] = useState<string | null>(initialView.listId);

  // Domain modals & sheets
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addDefaultListId, setAddDefaultListId] = useState<string | null>(null);
  const [editingEntry, setEditingEntry] = useState<EnrichedEntry | null>(null);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState<ShoppingList | null>(null);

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
  const currentDefaultListForAdd = activeTab === 'list' && activeList ? activeList.id : null;

  return (
    <CoreLayout
      onBrandClick={openTodo}
      onSettingsClick={() => setActiveTab('settings')}
      isSettingsActive={activeTab === 'settings'}
      floatingAction={
        activeTab !== 'settings' ? (
          <button
            type="button"
            onClick={() => handleOpenAdd(currentDefaultListForAdd)}
            className="sm:hidden fixed right-4 bottom-5 z-30 inline-flex items-center gap-1.5 h-11 rounded-xl bg-accent-600 hover:bg-accent-500 active:scale-95 text-white px-4 text-xs font-bold shadow-lg shadow-slate-900/20 transition-transform cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Añadir</span>
          </button>
        ) : undefined
      }
      overlays={
        <>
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
        </>
      }
    >
      {/* Compact Sub-navigation Card: Todo, Real Locations, Favoritos & + Añadir */}
      <nav
        aria-label="Navegación de listas"
        className="bg-white p-2 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex items-center space-x-1.5 overflow-x-auto pb-0.5 no-scrollbar flex-1 min-w-[200px]">
          {/* Todo */}
          <button
            type="button"
            onClick={openTodo}
            className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold shrink-0 transition cursor-pointer ${
              activeTab === 'todo'
                ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5 shrink-0" />
            <span>Todo</span>
            <span
              className={`px-1.5 rounded-full text-[10px] font-bold tabular-nums ${
                activeTab === 'todo' ? 'bg-white/20 text-white' : 'bg-white text-slate-600'
              }`}
            >
              {totalPendingCount}
            </span>
          </button>

          {/* Real Locations */}
          {lists.map((loc) => {
            const isSelected = activeTab === 'list' && selectedListId === loc.id;
            const count = countByList.get(loc.id) ?? 0;
            return (
              <button
                key={loc.id}
                type="button"
                onClick={() => openList(loc.id)}
                aria-current={isSelected ? 'page' : undefined}
                style={
                  isSelected
                    ? { backgroundColor: loc.color, color: '#ffffff', borderColor: loc.color }
                    : {
                        backgroundColor: `${loc.color}14`,
                        color: loc.color,
                        borderColor: `${loc.color}3D`,
                      }
                }
                className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold shrink-0 transition cursor-pointer ${
                  isSelected ? 'shadow-2xs' : 'hover:brightness-95'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: isSelected ? '#ffffff' : loc.color }}
                />
                <span>{loc.name}</span>
                <span
                  className="px-1.5 rounded-full text-[10px] font-bold tabular-nums"
                  style={
                    isSelected
                      ? { backgroundColor: 'rgba(255,255,255,0.22)', color: '#ffffff' }
                      : { backgroundColor: 'rgba(255,255,255,0.88)', color: loc.color }
                  }
                >
                  {count}
                </span>
              </button>
            );
          })}

          {/* Favorites */}
          <button
            type="button"
            onClick={openFavorites}
            className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-full border text-xs font-semibold shrink-0 transition cursor-pointer ${
              activeTab === 'favorites'
                ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
            }`}
          >
            <Star
              className={`w-3.5 h-3.5 shrink-0 ${
                activeTab === 'favorites' ? 'fill-white text-white' : 'text-amber-500'
              }`}
            />
            <span>Favoritos</span>
            <span className="text-[10px] font-bold tabular-nums opacity-90">
              ({favoritesCount})
            </span>
          </button>
        </div>

        {/* Primary Add Product Button right inside sub-navigation card */}
        {activeTab !== 'settings' && (
          <button
            type="button"
            onClick={() => handleOpenAdd(currentDefaultListForAdd)}
            className="px-3 py-1.5 text-xs font-bold rounded-lg bg-accent-600 hover:bg-accent-500 text-white flex items-center space-x-1.5 shadow-xs transition shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Añadir producto</span>
          </button>
        )}
      </nav>

      {/* Active View Content */}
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
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="px-4 py-3.5 flex items-center space-x-3 animate-pulse">
              <div className="w-5 h-5 rounded-full bg-slate-200" />
              <div className="h-3.5 w-40 rounded bg-slate-200" />
            </div>
          ))}
        </div>
      )}

      {activeTab === 'favorites' && <FavoritesView onOpenAdd={handleOpenAdd} />}

      {activeTab === 'settings' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 pt-1">
            <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900">
              Configuración
            </h1>
          </div>
          <SettingsView />
        </div>
      )}
    </CoreLayout>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppCoreProvider>
        <ShoppingProvider>
          <ShoppingWorkspace />
        </ShoppingProvider>
      </AppCoreProvider>
    </ErrorBoundary>
  );
}
