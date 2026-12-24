import React, { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { AppCoreProvider, useAppCore } from './core/store/useAppCore';
import { CoreLayout } from './core/components/CoreLayout';
import { ErrorBoundary } from './core/components/ErrorBoundary';
import {
  type CatalogProduct,
  type EnrichedEntry,
  type SortMode,
  type ViewTab,
} from './features/shopping/types/shopping';
import { ShoppingProvider, useShoppingStore } from './features/shopping/store/useShoppingStore';
import { ShoppingListView } from './features/shopping/components/ShoppingListView';
import { ShoppingSubHeader } from './features/shopping/components/ShoppingSubHeader';
import { FavoritesView } from './features/shopping/components/FavoritesView';
import { SettingsView } from './features/shopping/components/SettingsView';
import { AddProductSheet } from './features/shopping/components/AddProductSheet';
import { EditEntryModal } from './features/shopping/components/EditEntryModal';
import {
  getSavedSort,
  loadLastView,
  saveLastView,
  saveSort,
} from './features/shopping/utils/viewPrefs';

const ShoppingWorkspace: React.FC = () => {
  const { user, authReady } = useAppCore();
  const { isLoadingData, lists, products, entries } = useShoppingStore();

  const [initialView] = useState(() => loadLastView());
  const [activeTab, setActiveTab] = useState<ViewTab>(initialView.tab);
  const [selectedListId, setSelectedListId] = useState<string | null>(initialView.listId);

  // Unified filter & per-view sort controls in the sticky sub-header
  const sortScopeKey =
    activeTab === 'favorites'
      ? 'favorites'
      : activeTab === 'list' && selectedListId
        ? `list:${selectedListId}`
        : 'todo';
  const [searchFilter, setSearchFilter] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>(() => getSavedSort(sortScopeKey));

  // Domain modals & sheets
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addDefaultListId, setAddDefaultListId] = useState<string | null>(null);
  const [addPrefillProduct, setAddPrefillProduct] = useState<CatalogProduct | null>(null);
  const [editingEntry, setEditingEntry] = useState<EnrichedEntry | null>(null);

  // Restore saved sort for the active view & clear stale search filter when changing view
  useEffect(() => {
    setSortMode(getSavedSort(sortScopeKey));
    setSearchFilter('');
  }, [sortScopeKey, activeTab]);

  // If the currently viewed location gets deleted (once auth & lists are loaded), fall back cleanly to Todo
  useEffect(() => {
    if (!authReady || !user || isLoadingData) return;
    if (activeTab === 'list' && selectedListId && !lists.some((l) => l.id === selectedListId)) {
      setSelectedListId(null);
      setActiveTab('todo');
      saveLastView({ tab: 'todo' });
    }
  }, [authReady, user, isLoadingData, activeTab, selectedListId, lists]);

  const handleSortChange = (next: SortMode) => {
    setSortMode(next);
    saveSort(sortScopeKey, next);
  };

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

  const handleOpenAdd = (defaultList: string | null, prefillProduct: CatalogProduct | null = null) => {
    setAddDefaultListId(defaultList);
    setAddPrefillProduct(prefillProduct);
    setAddSheetOpen(true);
  };

  const isRestoringList = activeTab === 'list' && !activeList && (!authReady || isLoadingData);
  const currentDefaultListForAdd = activeTab === 'list' && activeList ? activeList.id : null;

  return (
    <CoreLayout
      onBrandClick={openTodo}
      onSettingsClick={() => setActiveTab('settings')}
      isSettingsActive={activeTab === 'settings'}
      subHeader={
        <ShoppingSubHeader
          activeTab={activeTab}
          selectedListId={selectedListId}
          lists={lists}
          countByList={countByList}
          totalPendingCount={totalPendingCount}
          favoritesCount={favoritesCount}
          searchFilter={searchFilter}
          sortMode={sortMode}
          onOpenTodo={openTodo}
          onOpenList={openList}
          onOpenFavorites={openFavorites}
          onSearchFilterChange={setSearchFilter}
          onSortChange={handleSortChange}
          onAddClick={() => handleOpenAdd(currentDefaultListForAdd)}
        />
      }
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
            initialProduct={addPrefillProduct}
            onClose={() => {
              setAddSheetOpen(false);
              setAddPrefillProduct(null);
            }}
          />

          <EditEntryModal item={editingEntry} onClose={() => setEditingEntry(null)} />
        </>
      }
    >
      {/* Active View Content */}
      {activeTab === 'todo' && (
        <ShoppingListView
          activeListId={null}
          searchFilter={searchFilter}
          sortMode={sortMode}
          onOpenAdd={(listId, prod) => handleOpenAdd(listId, prod ?? null)}
          onSelectEntry={setEditingEntry}
          onNavigateToList={openList}
        />
      )}

      {activeTab === 'list' && activeList && (
        <ShoppingListView
          activeListId={activeList.id}
          searchFilter={searchFilter}
          sortMode={sortMode}
          onOpenAdd={(listId, prod) => handleOpenAdd(listId, prod ?? null)}
          onSelectEntry={setEditingEntry}
          onNavigateToList={openList}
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

      {activeTab === 'favorites' && (
        <FavoritesView
          searchFilter={searchFilter}
          sortMode={sortMode}
          onAddProduct={(prod) => handleOpenAdd(null, prod ?? null)}
        />
      )}

      {activeTab === 'settings' && <SettingsView />}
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
