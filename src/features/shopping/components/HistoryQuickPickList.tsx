import React from 'react';
import { Check, Plus, Star } from 'lucide-react';
import type { CatalogProduct, HistorySortMode, ShoppingList } from '../types/shopping';
import { formatRelativeTimeEs } from '../utils/normalize';
import { PendingLocationsText } from './PendingLocationsText';
import { SortControl } from './SortControl';

interface HistoryQuickPickListProps {
  products: readonly CatalogProduct[];
  totalCatalogCount: number;
  lists: readonly ShoppingList[];
  entryMapByProduct: ReadonlyMap<string, ReadonlySet<string>>;
  selectedListIds: readonly string[];
  historySort: HistorySortMode;
  onHistorySortChange: (next: HistorySortMode) => void;
  onSelectProductName: (product: CatalogProduct) => void;
  onToggleFavorite: (productId: string) => void;
  onQuickAddProduct: (product: CatalogProduct) => void;
}

/**
 * Filterable catalog/history list shown inside AddProductSheet for instant
 * autocomplete selection or one-tap re-addition to the chosen locations.
 */
export const HistoryQuickPickList: React.FC<HistoryQuickPickListProps> = ({
  products,
  totalCatalogCount,
  lists,
  entryMapByProduct,
  selectedListIds,
  historySort,
  onHistorySortChange,
  onSelectProductName,
  onToggleFavorite,
  onQuickAddProduct,
}) => {
  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs px-3.5 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider tabular-nums">
          Historial ({products.length})
        </span>
        <SortControl value={historySort} onChange={onHistorySortChange} includeLastChecked />
      </div>

      {products.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-slate-500">
          {totalCatalogCount === 0
            ? 'Tu catálogo está vacío. Los productos que añadas se recordarán aquí automáticamente.'
            : 'No hay coincidencias en el historial. Pulsa "Añadir" para crearlo.'}
        </div>
      ) : (
        <ul className="bg-white divide-y divide-slate-100">
          {products.map((prod) => {
            const activeListsSet = entryMapByProduct.get(prod.id);
            const pendingInAllSelected =
              selectedListIds.length > 0 &&
              selectedListIds.every((id) => activeListsSet?.has(id));

            return (
              <li
                key={prod.id}
                className="flex items-center justify-between gap-2 px-3.5 py-2 hover:bg-slate-50/80 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onSelectProductName(prod)}
                  className="flex-1 min-w-0 text-left py-0.5 cursor-pointer"
                >
                  <p className="text-xs sm:text-sm font-medium text-slate-800 truncate">
                    {prod.name}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                    <span>
                      {prod.lastCheckedAt
                        ? `Tachado: ${formatRelativeTimeEs(prod.lastCheckedAt)}`
                        : 'En catálogo'}
                    </span>
                    {activeListsSet && activeListsSet.size > 0 && (
                      <PendingLocationsText
                        lists={Array.from(activeListsSet)
                          .map((id) => lists.find((l) => l.id === id))
                          .filter((l): l is NonNullable<typeof l> => Boolean(l))}
                      />
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(prod.id)}
                    aria-label={prod.isFavorite ? 'Quitar de Favoritos' : 'Marcar como Favorito'}
                    className={`w-8 h-8 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      prod.isFavorite
                        ? 'text-amber-500 hover:bg-amber-50'
                        : 'text-slate-300 hover:text-amber-500 hover:bg-slate-100'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${prod.isFavorite ? 'fill-current' : ''}`} />
                  </button>

                  <button
                    type="button"
                    disabled={selectedListIds.length === 0 || pendingInAllSelected}
                    onClick={() => onQuickAddProduct(prod)}
                    aria-label={
                      pendingInAllSelected
                        ? `${prod.name} ya está en las ubicaciones seleccionadas`
                        : `Añadir ${prod.name}`
                    }
                    className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                      pendingInAllSelected
                        ? 'bg-accent-50 text-accent-700 border border-accent-200 cursor-default'
                        : 'bg-accent-600 text-white hover:bg-accent-500 shadow-2xs cursor-pointer disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed'
                    }`}
                  >
                    {pendingInAllSelected ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>En lista</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Añadir</span>
                      </>
                    )}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
