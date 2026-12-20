import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Search, Star, X } from 'lucide-react';
import type { SortMode } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import { compareAlphaEs, formatRelativeTimeEs, normalizeProductName } from '../utils/normalize';
import { getSavedSort, saveSort } from '../utils/sortPrefs';
import { SortControl } from './SortControl';

interface FavoritesViewProps {
  onOpenAdd: (defaultListId: string | null) => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({ onOpenAdd }) => {
  const { lists, products, entries, toggleFavorite, addProductToLists } = useShoppingStore();

  const [sortMode, setSortMode] = useState<SortMode>(() => getSavedSort('favorites'));
  const [searchText, setSearchText] = useState('');
  const [selectedListIds, setSelectedListIds] = useState<string[]>(() =>
    lists.length > 0 ? [lists[0].id] : []
  );

  const handleSortChange = (next: SortMode) => {
    setSortMode(next);
    saveSort('favorites', next);
  };

  // Keep selected destination lists valid if locations change
  useEffect(() => {
    setSelectedListIds((prev) => {
      const valid = prev.filter((id) => lists.some((l) => l.id === id));
      if (valid.length > 0) return valid;
      return lists.length > 0 ? [lists[0].id] : [];
    });
  }, [lists]);

  const activeEntriesByProduct = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const e of entries) {
      let set = map.get(e.productId);
      if (!set) {
        set = new Set();
        map.set(e.productId, set);
      }
      set.add(e.listId);
    }
    return map;
  }, [entries]);

  const favoriteProducts = useMemo(() => {
    const norm = normalizeProductName(searchText);
    const favs = products.filter((p) => {
      if (!p.isFavorite) return false;
      if (norm && !p.normalizedName.includes(norm)) return false;
      return true;
    });

    return favs.sort((a, b) => {
      if (sortMode === 'alpha') {
        return compareAlphaEs(a.name, b.name);
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [products, searchText, sortMode]);

  const toggleTargetList = (listId: string) => {
    setSelectedListIds((prev) =>
      prev.includes(listId) ? prev.filter((id) => id !== listId) : [...prev, listId]
    );
  };

  return (
    <div className="space-y-2.5 sm:space-y-3 max-w-4xl">
      {/* Target location selector card for 1-tap quick add */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
            Añadir favoritos con un toque a:
          </span>
          {selectedListIds.length === 0 && (
            <span className="text-[11px] font-semibold text-amber-600">
              Selecciona al menos una ubicación
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {lists.map((loc) => {
            const active = selectedListIds.includes(loc.id);
            return (
              <button
                key={loc.id}
                type="button"
                onClick={() => toggleTargetList(loc.id)}
                aria-pressed={active}
                style={
                  active
                    ? { backgroundColor: loc.color, color: '#ffffff', borderColor: loc.color }
                    : {
                        backgroundColor: `${loc.color}14`,
                        color: loc.color,
                        borderColor: `${loc.color}3D`,
                      }
                }
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active ? 'shadow-2xs' : 'hover:brightness-95'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? '#ffffff' : loc.color }}
                />
                <span>{loc.name}</span>
                {active && <Check className="w-3.5 h-3.5 text-white" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact search + sort card */}
      <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Buscar en Favoritos..."
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition"
          />
          {searchText && (
            <button
              type="button"
              onClick={() => setSearchText('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <SortControl value={sortMode} onChange={handleSortChange} />
      </div>

      {/* Favorites list */}
      {favoriteProducts.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto">
            <Star className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-800">
              {searchText ? 'Sin coincidencias en Favoritos' : 'Aún no tienes productos favoritos'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
              Pulsa la estrella (★) en cualquier producto de tus listas o del catálogo para tener
              tus compras habituales siempre a mano.
            </p>
          </div>
          {!searchText && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onOpenAdd(selectedListIds[0] ?? lists[0]?.id ?? null)}
                className="inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Añadir producto</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <ul className="bg-white rounded-xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
          {favoriteProducts.map((prod) => {
            const pendingSet = activeEntriesByProduct.get(prod.id);
            const alreadyInAllSelected =
              selectedListIds.length > 0 &&
              selectedListIds.every((id) => pendingSet?.has(id));

            return (
              <li
                key={prod.id}
                className="flex items-center justify-between gap-2 px-2.5 sm:px-3.5 py-2 min-h-[52px] hover:bg-slate-50/80 transition-colors"
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(prod.id)}
                    aria-label={`Quitar ${prod.name} de Favoritos`}
                    title="Quitar de Favoritos"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-amber-500 hover:bg-amber-50 transition-colors shrink-0 cursor-pointer"
                  >
                    <Star className="w-4 h-4 fill-current" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-800 truncate">{prod.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500">
                      <span>{formatRelativeTimeEs(prod.lastCheckedAt)}</span>
                      {pendingSet && pendingSet.size > 0 && (() => {
                        const pendingLists = Array.from(pendingSet)
                          .map((id) => lists.find((l) => l.id === id))
                          .filter((l): l is NonNullable<typeof l> => Boolean(l));
                        if (pendingLists.length === 0) return null;
                        return (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              En{' '}
                              {pendingLists.map((loc, idx) => (
                                <React.Fragment key={loc.id}>
                                  {idx > 0 && ', '}
                                  <span className="font-semibold" style={{ color: loc.color }}>
                                    {loc.name}
                                  </span>
                                </React.Fragment>
                              ))}
                            </span>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={selectedListIds.length === 0}
                  onClick={() =>
                    void addProductToLists({
                      name: prod.name,
                      existingProductId: prod.id,
                      listIds: selectedListIds,
                      quantity: '1',
                    })
                  }
                  className={`inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    alreadyInAllSelected
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                      : 'bg-emerald-600 text-white hover:bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 shadow-2xs'
                  }`}
                >
                  {alreadyInAllSelected ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Pendiente</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {selectedListIds.length > 1
                          ? `Añadir (${selectedListIds.length})`
                          : 'Añadir'}
                      </span>
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
