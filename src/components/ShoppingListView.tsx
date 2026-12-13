import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  History,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { EnrichedEntry, ShoppingList, SortMode } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import {
  compareAlphaEs,
  formatProductDisplay,
  formatRelativeTimeEs,
  normalizeProductName,
} from '../utils/normalize';
import { SortControl } from './SortControl';

interface ShoppingListViewProps {
  /** null means strict "Todo" global summary across all real locations */
  activeListId: string | null;
  onOpenAdd: (defaultListId: string | null) => void;
  onSelectEntry: (item: EnrichedEntry) => void;
  onNavigateToList: (listId: string) => void;
  onEditList?: (list: ShoppingList) => void;
}

export const ShoppingListView: React.FC<ShoppingListViewProps> = ({
  activeListId,
  onOpenAdd,
  onSelectEntry,
  onNavigateToList,
  onEditList,
}) => {
  const {
    lists,
    products,
    entries,
    settings,
    isLoadingData,
    checkOffEntry,
    toggleFavorite,
    addProductToLists,
    loadSampleData,
  } = useShoppingStore();

  const [sortMode, setSortMode] = useState<SortMode>(settings.defaultSort);
  const [searchFilter, setSearchFilter] = useState('');
  const [checkingIds, setCheckingIds] = useState<Set<string>>(new Set());

  // Sync view sort when default sort preference changes
  useEffect(() => {
    setSortMode(settings.defaultSort);
  }, [settings.defaultSort, activeListId]);

  const activeList = useMemo(
    () => (activeListId ? lists.find((l) => l.id === activeListId) ?? null : null),
    [lists, activeListId]
  );

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const listMap = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);

  const enrichedItems = useMemo<EnrichedEntry[]>(() => {
    const normFilter = normalizeProductName(searchFilter);
    const result: EnrichedEntry[] = [];

    for (const entry of entries) {
      if (activeListId && entry.listId !== activeListId) continue;
      const product = productMap.get(entry.productId);
      const list = listMap.get(entry.listId);
      // Strict rule: entries must belong to an existing real list and valid catalog product
      if (!product || !list) continue;

      if (normFilter) {
        const matchesProd = product.normalizedName.includes(normFilter);
        const matchesList = normalizeProductName(list.name).includes(normFilter);
        if (!matchesProd && !matchesList) continue;
      }

      result.push({ entry, product, list });
    }

    result.sort((a, b) => {
      if (sortMode === 'alpha') {
        const cmp = compareAlphaEs(a.product.name, b.product.name);
        if (cmp !== 0) return cmp;
        return compareAlphaEs(a.list.name, b.list.name);
      }
      const aMod = Math.max(a.entry.updatedAt, a.product.updatedAt);
      const bMod = Math.max(b.entry.updatedAt, b.product.updatedAt);
      return bMod - aMod;
    });

    return result;
  }, [entries, activeListId, productMap, listMap, searchFilter, sortMode]);

  // Quick-restock history for wide desktop right rail (most recently checked off first)
  const recentHistory = useMemo(() => {
    const targetListId = activeListId ?? lists[0]?.id ?? null;
    const pendingInTarget = new Set(
      entries.filter((e) => !targetListId || e.listId === targetListId).map((e) => e.productId)
    );
    return [...products]
      .filter((p) => !pendingInTarget.has(p.id))
      .sort((a, b) => (b.lastCheckedAt ?? -1) - (a.lastCheckedAt ?? -1) || b.updatedAt - a.updatedAt)
      .slice(0, 8);
  }, [products, entries, activeListId, lists]);

  const handleCheckOff = (entryId: string) => {
    setCheckingIds((prev) => new Set(prev).add(entryId));
    window.setTimeout(() => {
      void checkOffEntry(entryId).finally(() => {
        setCheckingIds((prev) => {
          const next = new Set(prev);
          next.delete(entryId);
          return next;
        });
      });
    }, 150);
  };

  const quickTargetList = activeList ?? lists[0] ?? null;

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-8 items-start">
      {/* Primary shopping list column */}
      <div className="min-w-0">
        {/* Toolbar row: count + optional edit location + sort control */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeList ? (
              <>
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: activeList.color }}
                />
                <span className="text-sm font-medium text-zinc-600 tabular-nums">
                  {enrichedItems.length === 0
                    ? 'Sin productos pendientes'
                    : enrichedItems.length === 1
                      ? '1 producto pendiente'
                      : `${enrichedItems.length} productos pendientes`}
                </span>
                {onEditList && (
                  <button
                    type="button"
                    onClick={() => onEditList(activeList)}
                    aria-label={`Editar ubicación ${activeList.name}`}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 transition-colors"
                  >
                    <Pencil className="w-3 h-3" />
                    <span className="hidden sm:inline">Editar lista</span>
                  </button>
                )}
              </>
            ) : (
              <span className="text-sm font-medium text-zinc-600 tabular-nums">
                {enrichedItems.length === 0
                  ? 'Todas las listas al día'
                  : enrichedItems.length === 1
                    ? '1 pendiente en tus ubicaciones'
                    : `${enrichedItems.length} pendientes en ${lists.length} ubicaciones`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <SortControl value={sortMode} onChange={setSortMode} compact />
          </div>
        </div>

        {/* Inline search filter when there are enough items */}
        {(entries.length >= 6 || searchFilter.length > 0) && (
          <div className="relative mb-3">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder={
                activeList
                  ? `Filtrar en ${activeList.name}...`
                  : 'Filtrar productos o ubicaciones...'
              }
              className="w-full min-h-[42px] rounded-xl border border-zinc-200/90 bg-white pl-10 pr-9 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
            />
            {searchFilter && (
              <button
                type="button"
                onClick={() => setSearchFilter('')}
                aria-label="Limpiar filtro"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* List content */}
        {isLoadingData ? (
          <div className="rounded-2xl bg-white border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="px-4 py-4 flex items-center gap-3 animate-pulse">
                <div className="w-6 h-6 rounded-full bg-zinc-200" />
                <div className="h-4 w-40 rounded bg-zinc-200" />
              </div>
            ))}
          </div>
        ) : enrichedItems.length === 0 ? (
          <div className="rounded-2xl bg-white border border-zinc-200/80 px-6 py-12 text-center">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-4">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold text-zinc-900">
              {searchFilter
                ? 'Sin coincidencias'
                : activeList
                  ? `Nada pendiente en ${activeList.name}`
                  : 'Tu lista de la compra está vacía'}
            </h2>
            <p className="mt-1.5 text-sm text-zinc-500 max-w-sm mx-auto leading-relaxed">
              {searchFilter
                ? 'Prueba con otro término o limpia el filtro.'
                : activeList
                  ? 'Añade productos nuevos o repón rápidamente desde tu historial y favoritos.'
                  : 'Todo muestra automáticamente los productos pendientes de todas tus ubicaciones.'}
            </p>
            <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenAdd(activeListId)}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Añadir producto</span>
              </button>
              {products.length === 0 && entries.length === 0 && !searchFilter && (
                <button
                  type="button"
                  onClick={() => void loadSampleData()}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 px-4 py-2.5 text-sm font-medium text-zinc-700 transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 text-emerald-700" />
                  <span>Cargar datos de ejemplo</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className="rounded-2xl bg-white border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden shadow-2xs">
            {enrichedItems.map((item) => {
              const { entry, product, list } = item;
              const display = formatProductDisplay(product.name, entry.quantity);
              const isChecking = checkingIds.has(entry.id);

              return (
                <li
                  key={entry.id}
                  className={`flex items-center gap-1.5 pr-2 pl-2 sm:px-3 min-h-[60px] transition-all duration-150 ${
                    isChecking
                      ? 'opacity-40 bg-emerald-50/50'
                      : 'hover:bg-zinc-50/70'
                  }`}
                >
                  {/* Large >=44px tactile check-off hitbox */}
                  <button
                    type="button"
                    onClick={() => handleCheckOff(entry.id)}
                    aria-label={`Tachar ${display.fullLabel} de ${list.name}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl group shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  >
                    <span
                      className={`w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
                        isChecking
                          ? 'bg-emerald-600 border-emerald-600 text-white scale-95'
                          : 'border-zinc-300 group-hover:border-emerald-600 group-active:scale-90 bg-white'
                      }`}
                    >
                      <Check
                        className={`w-3.5 h-3.5 stroke-[2.75] transition-opacity ${
                          isChecking
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-40 text-emerald-700'
                        }`}
                      />
                    </span>
                  </button>

                  {/* Product text (does not open edit modal; only pencil icon edits) */}
                  <div className="flex-1 min-w-0 py-3 text-left flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3">
                    <div className="min-w-0">
                      <span
                        className={`text-[15px] leading-snug font-medium break-words ${
                          isChecking ? 'line-through text-zinc-400' : 'text-zinc-900'
                        }`}
                      >
                        {product.name}
                        {display.showQuantity && (
                          <span className="ml-1.5 font-semibold text-emerald-800 tabular-nums">
                            ({display.quantityText})
                          </span>
                        )}
                      </span>
                    </div>

                    {/* In "Todo" view, clearly show location color badge/tag */}
                    {activeListId === null && (
                      <button
                        type="button"
                        onClick={() => onNavigateToList(list.id)}
                        title={`Ver solo ${list.name}`}
                        className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                        style={{
                          backgroundColor: `${list.color}16`,
                          color: list.color,
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: list.color }}
                        />
                        {list.name}
                      </button>
                    )}
                  </div>

                  {/* Favorite star & Edit affordances */}
                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => void toggleFavorite(product.id)}
                      aria-label={
                        product.isFavorite
                          ? `Quitar ${product.name} de Favoritos`
                          : `Marcar ${product.name} como Favorito`
                      }
                      className={`min-h-[44px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
                        product.isFavorite
                          ? 'text-amber-500 hover:bg-amber-50'
                          : 'text-zinc-300 hover:text-amber-500 hover:bg-zinc-100'
                      }`}
                    >
                      <Star className={`w-[18px] h-[18px] ${product.isFavorite ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectEntry(item)}
                      aria-label={`Editar ${product.name}`}
                      title="Editar producto y cantidad"
                      className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Desktop Right Rail: Quick Restock from Recent History */}
      <aside className="hidden xl:block sticky top-20">
        <div className="rounded-2xl bg-white border border-zinc-200/80 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-zinc-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <History className="w-4 h-4 text-zinc-500 shrink-0" />
              <h2 className="text-sm font-bold text-zinc-900 truncate">Reponer rápido</h2>
            </div>
            {quickTargetList && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 truncate">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: quickTargetList.color }}
                />
                {quickTargetList.name}
              </span>
            )}
          </div>

          {recentHistory.length === 0 ? (
            <div className="p-5 text-xs text-zinc-500 leading-relaxed">
              Los productos que vayas tachando aparecerán aquí ordenados por último tachado para reponerlos con un toque.
            </div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {recentHistory.map((prod) => (
                <li
                  key={prod.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-zinc-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-800 truncate">{prod.name}</p>
                    <p className="text-xs text-zinc-400">
                      {formatRelativeTimeEs(prod.lastCheckedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!quickTargetList}
                    onClick={() => {
                      if (!quickTargetList) return;
                      void addProductToLists({
                        name: prod.name,
                        existingProductId: prod.id,
                        listIds: [quickTargetList.id],
                        quantity: '1',
                      });
                    }}
                    aria-label={`Reponer ${prod.name}`}
                    className="min-h-[36px] min-w-[36px] rounded-xl bg-zinc-100 hover:bg-emerald-700 hover:text-white text-zinc-700 flex items-center justify-center transition-colors shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="p-3 border-t border-zinc-100 bg-zinc-50/50">
            <button
              type="button"
              onClick={() => onOpenAdd(activeListId)}
              className="w-full min-h-[40px] rounded-xl border border-zinc-200 bg-white hover:border-emerald-600 hover:text-emerald-800 text-xs font-semibold text-zinc-700 transition-colors"
            >
              Abrir buscador e historial completo
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};
