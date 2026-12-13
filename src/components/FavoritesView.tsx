import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Search, Star, X } from 'lucide-react';
import type { SortMode } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import { compareAlphaEs, formatRelativeTimeEs, normalizeProductName } from '../utils/normalize';
import { SortControl } from './SortControl';

interface FavoritesViewProps {
  onOpenAdd: (defaultListId: string | null) => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({ onOpenAdd }) => {
  const { lists, products, entries, settings, toggleFavorite, addProductToLists } =
    useShoppingStore();

  const [sortMode, setSortMode] = useState<SortMode>(settings.defaultSort);
  const [searchText, setSearchText] = useState('');
  const [selectedListIds, setSelectedListIds] = useState<string[]>(() =>
    lists.length > 0 ? [lists[0].id] : []
  );

  useEffect(() => {
    setSortMode(settings.defaultSort);
  }, [settings.defaultSort]);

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
    <div className="space-y-5 max-w-4xl">
      {/* Target location selector bar for 1-tap quick add */}
      <div className="rounded-2xl bg-white border border-zinc-200/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-semibold text-zinc-600">
            Añadir favoritos con un toque a:
          </span>
          {selectedListIds.length === 0 && (
            <span className="text-xs font-medium text-amber-700">
              Selecciona al menos una ubicación
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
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
                    ? { backgroundColor: loc.color, borderColor: loc.color }
                    : undefined
                }
                className={`inline-flex items-center gap-2 min-h-[40px] rounded-full border px-4 py-1.5 text-sm transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-white font-semibold shadow-xs'
                    : 'font-medium bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${active ? 'bg-white/90' : ''}`}
                  style={active ? undefined : { backgroundColor: loc.color }}
                />
                <span>{loc.name}</span>
                {active && <Check className="w-3.5 h-3.5 text-white" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter & sort bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Buscar en Favoritos..."
            className="w-full min-h-[42px] rounded-xl border border-zinc-200 bg-white pl-10 pr-9 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
          />
          {searchText && (
            <button
              type="button"
              onClick={() => setSearchText('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <SortControl value={sortMode} onChange={setSortMode} compact />
      </div>

      {/* Favorites list */}
      {favoriteProducts.length === 0 ? (
        <div className="rounded-2xl bg-white border border-zinc-200/80 px-6 py-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <Star className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-zinc-900">
            {searchText ? 'Sin coincidencias en Favoritos' : 'Aún no tienes productos favoritos'}
          </h2>
          <p className="mt-1.5 text-sm text-zinc-500 max-w-sm mx-auto leading-relaxed">
            Pulsa la estrella (★) en cualquier producto de tus listas o del catálogo para tener tus compras habituales siempre a mano.
          </p>
          {!searchText && (
            <button
              type="button"
              onClick={() => onOpenAdd(selectedListIds[0] ?? lists[0]?.id ?? null)}
              className="mt-6 inline-flex items-center gap-2 min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Añadir producto</span>
            </button>
          )}
        </div>
      ) : (
        <ul className="rounded-2xl bg-white border border-zinc-200/80 divide-y divide-zinc-100 overflow-hidden shadow-2xs">
          {favoriteProducts.map((prod) => {
            const pendingSet = activeEntriesByProduct.get(prod.id);
            const alreadyInAllSelected =
              selectedListIds.length > 0 &&
              selectedListIds.every((id) => pendingSet?.has(id));

            return (
              <li
                key={prod.id}
                className="flex items-center justify-between gap-2 px-3 sm:px-4 py-3 min-h-[62px] hover:bg-zinc-50/70 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(prod.id)}
                    aria-label={`Quitar ${prod.name} de Favoritos`}
                    title="Quitar de Favoritos"
                    className="min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-xl text-amber-500 hover:bg-amber-50 transition-colors shrink-0"
                  >
                    <Star className="w-5 h-5 fill-current" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-medium text-zinc-900 truncate">{prod.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                      <span>{formatRelativeTimeEs(prod.lastCheckedAt)}</span>
                      {pendingSet && pendingSet.size > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-700 font-medium">
                            En{' '}
                            {Array.from(pendingSet)
                              .map((id) => lists.find((l) => l.id === id)?.name)
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        </>
                      )}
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
                  className={`inline-flex items-center gap-1.5 min-h-[42px] rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    alreadyInAllSelected
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                      : 'bg-emerald-700 text-white hover:bg-emerald-800 disabled:bg-zinc-200 disabled:text-zinc-400'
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
