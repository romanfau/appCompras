import React from 'react';
import { History, Plus } from 'lucide-react';
import type { CatalogProduct, ShoppingList } from '../types/shopping';
import { formatRelativeTimeEs } from '../utils/normalize';

interface QuickRestockRailProps {
  activeList: ShoppingList | null;
  hasLists: boolean;
  recentHistory: readonly CatalogProduct[];
  onQuickAddToActiveList: (product: CatalogProduct) => void;
  onOpenAddPrefilled: (product: CatalogProduct) => void;
  onOpenFullHistory: () => void;
}

/**
 * Wide-desktop (`xl`) sticky side rail displaying the most recently checked-off
 * products for quick restocking:
 * - Inside a specific location: one-tap restock directly into that location.
 * - In "Todo": opens AddProductSheet prefilled with that product (matching Favorites).
 */
export const QuickRestockRail: React.FC<QuickRestockRailProps> = ({
  activeList,
  hasLists,
  recentHistory,
  onQuickAddToActiveList,
  onOpenAddPrefilled,
  onOpenFullHistory,
}) => {
  return (
    <aside className="hidden xl:block sticky top-28">
      <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
          <div className="flex items-center gap-1.5 min-w-0">
            <History className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider truncate">
              Reponer rápido
            </h2>
          </div>
          {activeList && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 truncate">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: activeList.color }}
              />
              {activeList.name}
            </span>
          )}
        </div>

        {recentHistory.length === 0 ? (
          <div className="p-4 text-xs text-slate-500 leading-relaxed">
            Los productos que vayas tachando aparecerán aquí ordenados por último tachado para
            reponerlos con un toque.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {recentHistory.map((prod) => (
              <li
                key={prod.id}
                className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/80 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-medium text-slate-800 truncate">
                    {prod.name}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {formatRelativeTimeEs(prod.lastCheckedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!hasLists}
                  onClick={() => {
                    if (activeList) {
                      onQuickAddToActiveList(prod);
                    } else {
                      onOpenAddPrefilled(prod);
                    }
                  }}
                  aria-label={
                    activeList
                      ? `Reponer ${prod.name} en ${activeList.name}`
                      : `Añadir ${prod.name} a una ubicación`
                  }
                  title={
                    activeList
                      ? `Reponer en ${activeList.name}`
                      : 'Elegir ubicación y cantidad'
                  }
                  className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-accent-600 hover:text-white disabled:opacity-40 text-slate-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="p-2.5 border-t border-slate-100 bg-slate-50/70">
          <button
            type="button"
            onClick={onOpenFullHistory}
            className="w-full py-1.5 px-3 rounded-lg border border-slate-200 bg-white hover:border-accent-500 hover:text-accent-700 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            Abrir buscador e historial completo
          </button>
        </div>
      </div>
    </aside>
  );
};
