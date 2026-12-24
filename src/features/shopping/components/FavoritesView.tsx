import React, { useMemo } from 'react';
import { Plus, Star } from 'lucide-react';
import type { CatalogProduct, SortMode } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import { compareAlphaEs, formatShortDateEs, normalizeProductName } from '../utils/normalize';
import { PendingLocationsText } from './PendingLocationsText';

interface FavoritesViewProps {
  searchFilter: string;
  sortMode: SortMode;
  onAddProduct: (product?: CatalogProduct) => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  searchFilter,
  sortMode,
  onAddProduct,
}) => {
  const { lists, products, entries, toggleFavorite } = useShoppingStore();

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
    const norm = normalizeProductName(searchFilter);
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
  }, [products, searchFilter, sortMode]);

  if (favoriteProducts.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mx-auto">
          <Star className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-800">
            {searchFilter ? 'Sin coincidencias en Favoritos' : 'Aún no tienes productos favoritos'}
          </h2>
          <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            Pulsa la estrella (★) en cualquier producto de tus listas o del catálogo para tener tus
            compras habituales siempre a mano.
          </p>
        </div>
        {!searchFilter && (
          <div className="pt-1">
            <button
              type="button"
              onClick={() => onAddProduct()}
              className="inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-accent-600 hover:bg-accent-500 text-white shadow-xs transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Añadir producto</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <ul className="bg-white rounded-xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
      {favoriteProducts.map((prod) => {
        const pendingSet = activeEntriesByProduct.get(prod.id);

        return (
          <li
            key={prod.id}
            style={{ borderLeft: '5px solid #f59e0b' }}
            className="bg-white first:rounded-t-xl last:rounded-b-xl flex items-center justify-between gap-2 px-2.5 sm:px-3.5 py-2 min-h-[52px] hover:bg-slate-50/80 transition-colors"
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
                  <span>{formatShortDateEs(prod.lastCheckedAt)}</span>
                  {pendingSet && pendingSet.size > 0 && (
                    <PendingLocationsText
                      prefix="En"
                      lists={Array.from(pendingSet)
                        .map((id) => lists.find((l) => l.id === id))
                        .filter((l): l is NonNullable<typeof l> => Boolean(l))}
                    />
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onAddProduct(prod)}
              aria-label={`Añadir ${prod.name} a una lista`}
              className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-accent-600 text-white hover:bg-accent-500 shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Añadir</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};
