import React, { useMemo, useState } from 'react';
import { Check, Pencil, Plus, ShoppingBag, Sparkles, Star } from 'lucide-react';
import { isDevDatabase } from '../../../core/firebase/config';
import type { CatalogProduct, EnrichedEntry, SortMode } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import {
  compareAlphaEs,
  formatProductDisplay,
  normalizeProductName,
} from '../utils/normalize';
import { QuickRestockRail } from './QuickRestockRail';

interface ShoppingListViewProps {
  /** null means strict "Todo" global summary across all real locations */
  activeListId: string | null;
  searchFilter: string;
  sortMode: SortMode;
  onOpenAdd: (defaultListId: string | null, prefillProduct?: CatalogProduct | null) => void;
  onSelectEntry: (item: EnrichedEntry) => void;
  onNavigateToList: (listId: string) => void;
}

export const ShoppingListView: React.FC<ShoppingListViewProps> = ({
  activeListId,
  searchFilter,
  sortMode,
  onOpenAdd,
  onSelectEntry,
  onNavigateToList,
}) => {
  const {
    lists,
    products,
    entries,
    isLoadingData,
    checkOffEntry,
    toggleFavorite,
    addProductToLists,
    loadSampleData,
  } = useShoppingStore();

  const [checkingIds, setCheckingIds] = useState<Set<string>>(new Set());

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
    const pendingIds = new Set(
      (activeListId ? entries.filter((e) => e.listId === activeListId) : entries).map(
        (e) => e.productId
      )
    );
    return [...products]
      .filter((p) => !pendingIds.has(p.id))
      .sort((a, b) => (b.lastCheckedAt ?? -1) - (a.lastCheckedAt ?? -1) || b.updatedAt - a.updatedAt)
      .slice(0, 8);
  }, [products, entries, activeListId]);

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

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_300px] xl:gap-5 items-start">
      {/* Primary shopping list column */}
      <div className="min-w-0 space-y-2.5 sm:space-y-3">
        {/* List content */}
        {isLoadingData ? (
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="px-4 py-3.5 flex items-center space-x-3 animate-pulse">
                <div className="w-5 h-5 rounded-full bg-slate-200" />
                <div className="h-3.5 w-40 rounded bg-slate-200" />
              </div>
            ))}
          </div>
        ) : enrichedItems.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-accent-50 text-accent-600 mx-auto flex items-center justify-center">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                {searchFilter
                  ? 'Sin coincidencias'
                  : activeList
                    ? `Nada pendiente en ${activeList.name}`
                    : 'Tu lista de la compra está vacía'}
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 leading-relaxed">
                {searchFilter
                  ? 'Prueba con otro término o limpia el filtro.'
                  : activeList
                    ? 'Añade productos nuevos o repón rápidamente desde tu historial y favoritos.'
                    : 'La vista Todo agrupa automáticamente los pendientes de todas tus ubicaciones.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenAdd(activeListId)}
                className="inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-accent-600 hover:bg-accent-500 text-white shadow-xs transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Añadir producto</span>
              </button>
              {isDevDatabase && products.length === 0 && entries.length === 0 && !searchFilter && (
                <button
                  type="button"
                  onClick={() => void loadSampleData()}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 transition cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <span>Cargar datos de ejemplo</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className="bg-white rounded-xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
            {enrichedItems.map((item) => {
              const { entry, product, list } = item;
              const display = formatProductDisplay(product.name, entry.quantity);
              const isChecking = checkingIds.has(entry.id);

              return (
                <li
                  key={entry.id}
                  style={{ borderLeft: `5px solid ${list.color}` }}
                  className={`first:rounded-t-xl last:rounded-b-xl flex items-center gap-1.5 px-2 sm:px-3 py-1.5 min-h-[52px] transition-all duration-150 ${
                    isChecking ? 'opacity-40 bg-accent-50/60' : 'bg-white hover:bg-slate-50/80'
                  }`}
                >
                  {/* Tactile 40px check-off hitbox with 20px circle */}
                  <button
                    type="button"
                    onClick={() => handleCheckOff(entry.id)}
                    aria-label={`Tachar ${display.fullLabel} de ${list.name}`}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg group shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                  >
                    <span
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                        isChecking
                          ? 'bg-accent-600 border-accent-600 text-white scale-95'
                          : 'border-slate-300 group-hover:border-accent-600 group-active:scale-90 bg-white'
                      }`}
                    >
                      <Check
                        className={`w-3 h-3 stroke-[3] transition-opacity ${
                          isChecking
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-40 text-accent-600'
                        }`}
                      />
                    </span>
                  </button>

                  {/* Product text & location tag */}
                  <div className="flex-1 min-w-0 py-1.5 text-left flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2.5">
                    <div className="min-w-0">
                      <span
                        className={`text-sm leading-snug font-medium break-words ${
                          isChecking ? 'line-through text-slate-400' : 'text-slate-800'
                        }`}
                      >
                        {product.name}
                        {display.showQuantity && (
                          <span
                            className="ml-1.5 font-semibold tabular-nums"
                            style={isChecking ? undefined : { color: list.color }}
                          >
                            ({display.quantityText})
                          </span>
                        )}
                      </span>
                    </div>

                    {/* In "Todo" view, show clickable location badge */}
                    {activeListId === null && (
                      <button
                        type="button"
                        onClick={() => onNavigateToList(list.id)}
                        title={`Ver solo ${list.name}`}
                        className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-opacity hover:opacity-80 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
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
                      className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        product.isFavorite
                          ? 'text-amber-500 hover:bg-amber-50'
                          : 'text-slate-300 hover:text-amber-500 hover:bg-slate-100'
                      }`}
                    >
                      <Star className={`w-4 h-4 ${product.isFavorite ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectEntry(item)}
                      aria-label={`Editar ${product.name}`}
                      title="Editar producto y cantidad"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Desktop Right Rail: Quick Restock from Recent History */}
      <QuickRestockRail
        activeList={activeList}
        hasLists={lists.length > 0}
        recentHistory={recentHistory}
        onQuickAddToActiveList={(prod) => {
          if (!activeList) return;
          void addProductToLists({
            name: prod.name,
            existingProductId: prod.id,
            listIds: [activeList.id],
            quantity: '1',
          });
        }}
        onOpenAddPrefilled={(prod) => onOpenAdd(null, prod)}
        onOpenFullHistory={() => onOpenAdd(activeListId)}
      />
    </div>
  );
};
