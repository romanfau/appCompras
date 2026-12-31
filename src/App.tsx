import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { AppCoreProvider, useAppCore } from './core/store/useAppCore';
import { CoreLayout } from './core/components/CoreLayout';
import { ErrorBoundary } from './core/components/ErrorBoundary';
import { useHorizontalSwipe } from './core/hooks/useHorizontalSwipe';
import { copyTextToClipboard } from './core/utils/clipboard';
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
import { AddProductSheet } from './features/shopping/components/AddProductSheet';
import { EditEntryModal } from './features/shopping/components/EditEntryModal';
import {
  formatShoppingListAsText,
  selectVisibleEntries,
} from './features/shopping/utils/formatListText';
import { loadLastView, saveLastView } from './features/shopping/utils/viewPrefs';

const SettingsView = lazy(() =>
  import('./features/shopping/components/SettingsView').then((m) => ({
    default: m.SettingsView,
  }))
);

type NavDestination =
  | { tab: 'todo'; listId: null }
  | { tab: 'list'; listId: string }
  | { tab: 'favorites'; listId: null }
  | { tab: 'settings'; listId: null };

const INITIAL_CLOUD_VIEW_WINDOW_MS = 8000;

const ShoppingBrandEmblem: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="w-4.5 h-4.5 sm:w-5 sm:h-5 shrink-0"
  >
    <path
      d="M8.5 9V7.5a3.5 3.5 0 0 1 7 0V9"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path
      d="M5.5 9.5c0-.55.45-1 1-1h11c.55 0 1 .45 1 1l-.9 8.75A2 2 0 0 1 15.61 20H8.39a2 2 0 0 1-1.99-1.75L5.5 9.5Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path
      d="m9.5 14.3 1.7 1.7 3.4-3.6"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const ShoppingWorkspace: React.FC = () => {
  const { user, authReady, pushToast } = useAppCore();
  const {
    isLoadingData,
    lists,
    products,
    entries,
    getSortMode,
    setSortMode,
    cloudLastView,
    isInitialCloudViewReady,
    saveLastViewPreference,
  } = useShoppingStore();

  const [initialView] = useState(() => loadLastView());
  const [activeTab, setActiveTab] = useState<ViewTab>(initialView.tab);
  const [selectedListId, setSelectedListId] = useState<string | null>(initialView.listId);
  const [swipeAnim, setSwipeAnim] = useState<'from-right' | 'from-left' | null>(null);

  const hasUserInteractedRef = useRef<boolean>(false);
  const hasAppliedInitialCloudViewRef = useRef<boolean>(false);
  const sessionOpenedAtRef = useRef<number>(Date.now());

  // Unified filter & per-view synced sort controls in the sticky sub-header
  const sortScopeKey =
    activeTab === 'favorites'
      ? 'favorites'
      : activeTab === 'list' && selectedListId
        ? `list:${selectedListId}`
        : 'todo';
  const [searchFilter, setSearchFilter] = useState('');
  const sortMode = getSortMode(sortScopeKey);

  // Domain modals & sheets
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addDefaultListId, setAddDefaultListId] = useState<string | null>(null);
  const [addPrefillProduct, setAddPrefillProduct] = useState<CatalogProduct | null>(null);
  const [addPrefillQuery, setAddPrefillQuery] = useState('');
  const [editingEntry, setEditingEntry] = useState<EnrichedEntry | null>(null);

  // Clear stale search filter when changing view
  useEffect(() => {
    setSearchFilter('');
  }, [sortScopeKey, activeTab]);

  // Apply synced cloud lastView ONLY once on initial app open (never mid-session)
  useEffect(() => {
    if (!user) {
      hasUserInteractedRef.current = false;
      hasAppliedInitialCloudViewRef.current = false;
      sessionOpenedAtRef.current = Date.now();
      return;
    }
    if (hasAppliedInitialCloudViewRef.current || !isInitialCloudViewReady) return;
    hasAppliedInitialCloudViewRef.current = true;

    if (hasUserInteractedRef.current) return;
    if (Date.now() - sessionOpenedAtRef.current > INITIAL_CLOUD_VIEW_WINDOW_MS) return;
    if (!cloudLastView) return;

    if (cloudLastView.tab === 'list') {
      if (lists.some((l) => l.id === cloudLastView.listId)) {
        setActiveTab('list');
        setSelectedListId(cloudLastView.listId);
        saveLastView(cloudLastView);
      }
    } else {
      setActiveTab(cloudLastView.tab);
      setSelectedListId(null);
      saveLastView(cloudLastView);
    }
  }, [user, isInitialCloudViewReady, cloudLastView, lists]);

  // If the currently viewed location gets deleted (once auth & lists are loaded), fall back cleanly to Todo
  useEffect(() => {
    if (!authReady || !user || isLoadingData) return;
    if (activeTab === 'list' && selectedListId && !lists.some((l) => l.id === selectedListId)) {
      setSelectedListId(null);
      setActiveTab('todo');
      saveLastViewPreference({ tab: 'todo' });
    }
  }, [authReady, user, isLoadingData, activeTab, selectedListId, lists, saveLastViewPreference]);

  const handleSortChange = (next: SortMode) => {
    hasUserInteractedRef.current = true;
    setSortMode(sortScopeKey, next);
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

  // Ordered destinations matching top chips left-to-right, ending with Settings
  const navDestinations = useMemo<NavDestination[]>(
    () => [
      { tab: 'todo', listId: null },
      ...lists.map((loc): NavDestination => ({ tab: 'list', listId: loc.id })),
      { tab: 'favorites', listId: null },
      { tab: 'settings', listId: null },
    ],
    [lists]
  );

  const currentNavIndex = useMemo(() => {
    if (activeTab === 'list') {
      return navDestinations.findIndex((d) => d.tab === 'list' && d.listId === selectedListId);
    }
    return navDestinations.findIndex((d) => d.tab === activeTab);
  }, [navDestinations, activeTab, selectedListId]);

  const navigateTo = useCallback(
    (dest: NavDestination, anim: 'from-right' | 'from-left' | null = null) => {
      hasUserInteractedRef.current = true;
      setSwipeAnim(anim);
      setActiveTab(dest.tab);
      setSelectedListId(dest.listId);
      if (dest.tab === 'list') {
        saveLastViewPreference({ tab: 'list', listId: dest.listId });
      } else if (dest.tab === 'todo' || dest.tab === 'favorites') {
        saveLastViewPreference({ tab: dest.tab });
      }
    },
    [saveLastViewPreference]
  );

  const openList = useCallback(
    (listId: string) => navigateTo({ tab: 'list', listId }, null),
    [navigateTo]
  );

  const openTodo = useCallback(() => navigateTo({ tab: 'todo', listId: null }, null), [navigateTo]);

  const openFavorites = useCallback(
    () => navigateTo({ tab: 'favorites', listId: null }, null),
    [navigateTo]
  );

  const lastNonSettingsDestRef = useRef<NavDestination>({ tab: 'todo', listId: null });

  // Remember the active workspace view so tapping the avatar again from Settings returns to it
  useEffect(() => {
    if (activeTab === 'list' && selectedListId) {
      lastNonSettingsDestRef.current = { tab: 'list', listId: selectedListId };
    } else if (activeTab === 'todo' || activeTab === 'favorites') {
      lastNonSettingsDestRef.current = { tab: activeTab, listId: null };
    }
  }, [activeTab, selectedListId]);

  const toggleSettings = useCallback(() => {
    if (activeTab === 'settings') {
      const prev = lastNonSettingsDestRef.current;
      if (prev.tab === 'list' && !lists.some((l) => l.id === prev.listId)) {
        navigateTo({ tab: 'todo', listId: null }, null);
      } else {
        navigateTo(prev, null);
      }
      return;
    }
    navigateTo({ tab: 'settings', listId: null }, null);
  }, [activeTab, lists, navigateTo]);

  // Horizontal touch swipe between views, stopping cleanly at Todo (left) and Settings (right)
  const handleSwipeNext = useCallback(() => {
    if (currentNavIndex < 0 || currentNavIndex >= navDestinations.length - 1) return;
    navigateTo(navDestinations[currentNavIndex + 1], 'from-right');
  }, [currentNavIndex, navDestinations, navigateTo]);

  const handleSwipePrev = useCallback(() => {
    if (currentNavIndex <= 0) return;
    navigateTo(navDestinations[currentNavIndex - 1], 'from-left');
  }, [currentNavIndex, navDestinations, navigateTo]);

  const swipeHandlers = useHorizontalSwipe({
    enabled: !addSheetOpen && !editingEntry,
    onSwipeLeft: handleSwipeNext,
    onSwipeRight: handleSwipePrev,
  });

  const handleOpenAdd = (
    defaultList: string | null,
    prefillProduct: CatalogProduct | null = null,
    prefillQuery = ''
  ) => {
    hasUserInteractedRef.current = true;
    setAddDefaultListId(defaultList);
    setAddPrefillProduct(prefillProduct);
    setAddPrefillQuery(prefillQuery);
    setAddSheetOpen(true);
  };

  const visibleListEntries = useMemo(() => {
    if (activeTab !== 'todo' && activeTab !== 'list') return [];
    const targetListId = activeTab === 'list' ? activeList?.id ?? null : null;
    if (activeTab === 'list' && !targetListId) return [];
    return selectVisibleEntries({
      lists,
      products,
      entries,
      activeListId: targetListId,
      searchFilter,
      sortMode,
    });
  }, [activeTab, activeList, lists, products, entries, searchFilter, sortMode]);

  const handleCopyVisibleList = useCallback(async (): Promise<boolean> => {
    if (visibleListEntries.length === 0) return false;
    const text = formatShoppingListAsText({
      activeList: activeTab === 'list' ? activeList : null,
      lists,
      items: visibleListEntries,
      searchFilter,
    });
    if (!text) return false;
    const copied = await copyTextToClipboard(text);
    if (copied) {
      pushToast({
        message:
          activeTab === 'list' && activeList
            ? `Lista "${activeList.name}" copiada como texto.`
            : 'Listas de compra copiadas como texto.',
        tone: 'success',
      });
    } else {
      pushToast({ message: 'No se pudo copiar al portapapeles.', tone: 'warning' });
    }
    return copied;
  }, [visibleListEntries, activeTab, activeList, lists, searchFilter, pushToast]);

  const handleSelectEntry = useCallback((entry: EnrichedEntry) => {
    hasUserInteractedRef.current = true;
    setEditingEntry(entry);
  }, []);

  const handleSearchFilterChange = useCallback((next: string) => {
    if (next) {
      hasUserInteractedRef.current = true;
    }
    setSearchFilter(next);
  }, []);

  const isRestoringList = activeTab === 'list' && !activeList && (!authReady || isLoadingData);
  const currentDefaultListForAdd = activeTab === 'list' && activeList ? activeList.id : null;
  const activeViewKey = activeTab === 'list' ? `list:${selectedListId ?? ''}` : activeTab;
  const swipeAnimClass =
    swipeAnim === 'from-right'
      ? 'animate-swipe-in-right'
      : swipeAnim === 'from-left'
        ? 'animate-swipe-in-left'
        : '';

  return (
    <CoreLayout
      brandIcon={<ShoppingBrandEmblem />}
      onBrandClick={openTodo}
      onSettingsClick={toggleSettings}
      isSettingsActive={activeTab === 'settings'}
      mainTouchHandlers={swipeHandlers}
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
          canCopyList={visibleListEntries.length > 0}
          onOpenTodo={openTodo}
          onOpenList={openList}
          onOpenFavorites={openFavorites}
          onSearchFilterChange={handleSearchFilterChange}
          onSortChange={handleSortChange}
          onCopyList={handleCopyVisibleList}
          onAddClick={() => handleOpenAdd(currentDefaultListForAdd)}
        />
      }
      floatingAction={
        activeTab !== 'settings' ? (
          <button
            type="button"
            onClick={() => handleOpenAdd(currentDefaultListForAdd)}
            className="sm:hidden fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] z-30 inline-flex items-center gap-1.5 h-11 rounded-xl bg-accent-600 hover:bg-accent-500 active:scale-95 text-white px-4 text-xs font-bold shadow-lg shadow-slate-900/20 transition-transform cursor-pointer"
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
            initialQuery={addPrefillQuery}
            onClose={() => {
              setAddSheetOpen(false);
              setAddPrefillProduct(null);
              setAddPrefillQuery('');
            }}
          />

          <EditEntryModal item={editingEntry} onClose={() => setEditingEntry(null)} />
        </>
      }
    >
      {/* Active View Content */}
      <div key={activeViewKey} className={swipeAnimClass}>
        {activeTab === 'todo' && (
          <ShoppingListView
            activeListId={null}
            searchFilter={searchFilter}
            sortMode={sortMode}
            onOpenAdd={(listId, prod, query) => handleOpenAdd(listId, prod ?? null, query ?? '')}
            onSelectEntry={handleSelectEntry}
            onNavigateToList={openList}
          />
        )}

        {activeTab === 'list' && activeList && (
          <ShoppingListView
            activeListId={activeList.id}
            searchFilter={searchFilter}
            sortMode={sortMode}
            onOpenAdd={(listId, prod, query) => handleOpenAdd(listId, prod ?? null, query ?? '')}
            onSelectEntry={handleSelectEntry}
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

        {activeTab === 'settings' && (
          <Suspense
            fallback={
              <div className="space-y-4 animate-pulse">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-36 bg-white rounded-2xl border border-slate-200 shadow-xs"
                  />
                ))}
              </div>
            }
          >
            <SettingsView />
          </Suspense>
        )}
      </div>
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
