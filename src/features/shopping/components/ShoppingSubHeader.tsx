import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, ListChecks, Plus, Search, Star, X } from 'lucide-react';
import type { ShoppingList, SortMode, ViewTab } from '../types/shopping';
import { SortControl } from './SortControl';

interface ShoppingSubHeaderProps {
  activeTab: ViewTab;
  selectedListId: string | null;
  lists: readonly ShoppingList[];
  countByList: ReadonlyMap<string, number>;
  totalPendingCount: number;
  favoritesCount: number;
  searchFilter: string;
  sortMode: SortMode;
  canCopyList?: boolean;
  onOpenTodo: () => void;
  onOpenList: (listId: string) => void;
  onOpenFavorites: () => void;
  onSearchFilterChange: (next: string) => void;
  onSortChange: (next: SortMode) => void;
  onCopyList?: () => Promise<boolean> | boolean;
  onAddClick: () => void;
}

/**
 * Sticky navigation sub-header flush beneath the dark app header:
 * horizontally scrollable view/location chips on the left, unified filter,
 * per-view sort toggle, and desktop "+ Añadir" trigger on the right.
 */
export const ShoppingSubHeader: React.FC<ShoppingSubHeaderProps> = ({
  activeTab,
  selectedListId,
  lists,
  countByList,
  totalPendingCount,
  favoritesCount,
  searchFilter,
  sortMode,
  canCopyList = false,
  onOpenTodo,
  onOpenList,
  onOpenFavorites,
  onSearchFilterChange,
  onSortChange,
  onCopyList,
  onAddClick,
}) => {
  const navRef = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Smoothly keep the active chip visible in the horizontal bar after swiping or tapping
  useEffect(() => {
    const container = navRef.current;
    if (!container) return;
    const activeChip = container.querySelector<HTMLElement>('[aria-current="page"]');
    if (activeChip && typeof activeChip.scrollIntoView === 'function') {
      activeChip.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeTab, selectedListId]);

  const handleCopyClick = async () => {
    if (!onCopyList || !canCopyList) return;
    const ok = await onCopyList();
    if (!ok) return;
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  return (
    <div className="bg-white/95 backdrop-blur-xs border-b border-slate-200 shadow-2xs">
      <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-6 py-1.5 sm:py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        {/* Left: Scrollable List & View Selector Chips */}
        <nav
          ref={navRef}
          aria-label="Navegación de listas"
          className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar min-w-0 flex-1"
        >
          {/* Todo */}
          <button
            type="button"
            onClick={onOpenTodo}
            aria-current={activeTab === 'todo' ? 'page' : undefined}
            className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold shrink-0 transition cursor-pointer ${
              activeTab === 'todo'
                ? 'bg-white text-slate-900 border-slate-900 ring-1 ring-inset ring-slate-900/80 shadow-xs'
                : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5 shrink-0" />
            <span>Todo</span>
            <span
              className={`px-1.5 rounded-full text-[10px] font-bold tabular-nums ${
                activeTab === 'todo' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'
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
                onClick={() => onOpenList(loc.id)}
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
            onClick={onOpenFavorites}
            aria-current={activeTab === 'favorites' ? 'page' : undefined}
            className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold shrink-0 transition cursor-pointer ${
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
            <span
              className={`px-1.5 rounded-full text-[10px] font-bold tabular-nums ${
                activeTab === 'favorites'
                  ? 'bg-white/25 text-white'
                  : 'bg-white/90 text-amber-700'
              }`}
            >
              {favoritesCount}
            </span>
          </button>
        </nav>

        {/* Right: Unified Filter + Sort + Desktop Add Button (hidden in Settings) */}
        {activeTab !== 'settings' && (
          <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
            <div className="relative flex-1 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchFilter}
                onChange={(e) => onSearchFilterChange(e.target.value)}
                placeholder={activeTab === 'favorites' ? 'Filtrar favoritos...' : 'Filtrar...'}
                aria-label="Filtrar lista actual"
                className="w-full sm:w-40 md:w-44 pl-8 pr-6 py-1 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:bg-white transition"
              />
              {searchFilter && (
                <button
                  type="button"
                  onClick={() => onSearchFilterChange('')}
                  aria-label="Limpiar filtro"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <SortControl value={sortMode} onChange={onSortChange} />

            {(activeTab === 'todo' || activeTab === 'list') && onCopyList && (
              <button
                type="button"
                disabled={!canCopyList}
                onClick={() => void handleCopyClick()}
                title={copied ? 'Lista copiada' : 'Copiar lista como texto'}
                aria-label={copied ? 'Lista copiada al portapapeles' : 'Copiar lista como texto'}
                className={`p-1.5 rounded-lg border transition shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  copied
                    ? 'bg-accent-50 border-accent-300 text-accent-700'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-accent-600'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={onAddClick}
              className="hidden sm:inline-flex px-3 py-1.5 text-xs font-bold rounded-lg bg-accent-600 hover:bg-accent-500 text-white items-center space-x-1 shadow-2xs transition shrink-0 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Añadir</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
