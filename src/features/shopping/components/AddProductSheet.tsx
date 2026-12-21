import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Search, ShoppingCart, Star, X } from 'lucide-react';
import { useEscapeKey } from '../../../core/hooks/useEscapeKey';
import { FIELD_LIMITS, type CatalogProduct, type HistorySortMode } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import {
  compareAlphaEs,
  formatRelativeTimeEs,
  normalizeProductName,
  sanitizeQuantity,
} from '../utils/normalize';
import { getSavedHistorySort, saveHistorySort } from '../utils/sortPrefs';
import { SortControl } from './SortControl';

interface AddProductSheetProps {
  open: boolean;
  defaultListId: string | null; // Preselected location when opened from a specific list
  onClose: () => void;
}

export const AddProductSheet: React.FC<AddProductSheetProps> = ({
  open,
  defaultListId,
  onClose,
}) => {
  const { lists, products, entries, addProductToLists, toggleFavorite } = useShoppingStore();

  const [queryText, setQueryText] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [isFavorite, setIsFavorite] = useState(false);
  const [selectedListIds, setSelectedListIds] = useState<string[]>([]);
  const [historySort, setHistorySort] = useState<HistorySortMode>(() => getSavedHistorySort());
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const syncedMatchIdRef = useRef<string | null>(null);

  useEscapeKey(open, onClose);

  // Initialize form state ONLY when sheet opens (not on every live Firestore snapshot)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setQueryText('');
      setQuantity('1');
      setIsFavorite(false);
      syncedMatchIdRef.current = null;
      setHistorySort(getSavedHistorySort());
      if (defaultListId && lists.some((l) => l.id === defaultListId)) {
        setSelectedListIds([defaultListId]);
      } else if (lists.length > 0) {
        setSelectedListIds([lists[0].id]);
      } else {
        setSelectedListIds([]);
      }
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      wasOpenRef.current = true;
      return () => window.clearTimeout(timer);
    }
    if (!open) {
      wasOpenRef.current = false;
    }
  }, [open, defaultListId, lists]);

  // Keep selected destinations valid if lists change while sheet is open
  useEffect(() => {
    if (!open) return;
    setSelectedListIds((prev) => {
      const valid = prev.filter((id) => lists.some((l) => l.id === id));
      if (valid.length > 0) return valid;
      if (defaultListId && lists.some((l) => l.id === defaultListId)) {
        return [defaultListId];
      }
      return lists.length > 0 ? [lists[0].id] : [];
    });
  }, [open, lists, defaultListId]);

  const normalizedQuery = normalizeProductName(queryText);

  const exactCatalogMatch = useMemo(() => {
    if (!normalizedQuery) return null;
    return products.find((p) => p.normalizedName === normalizedQuery) ?? null;
  }, [products, normalizedQuery]);

  // Keep favorite toggle synced with exact catalog match and reset when leaving a match
  useEffect(() => {
    if (exactCatalogMatch) {
      syncedMatchIdRef.current = exactCatalogMatch.id;
      setIsFavorite(exactCatalogMatch.isFavorite);
    } else if (syncedMatchIdRef.current !== null) {
      syncedMatchIdRef.current = null;
      setIsFavorite(false);
    }
  }, [exactCatalogMatch?.id, exactCatalogMatch?.isFavorite]);

  // Filtered & sorted catalog/history list (default: lastCheckedAt descending)
  const filteredHistory = useMemo(() => {
    const base = normalizedQuery
      ? products.filter((p) => p.normalizedName.includes(normalizedQuery))
      : products;

    return [...base].sort((a, b) => {
      if (historySort === 'lastCheckedAt') {
        const aTime = a.lastCheckedAt ?? -1;
        const bTime = b.lastCheckedAt ?? -1;
        if (bTime !== aTime) return bTime - aTime;
        return b.updatedAt - a.updatedAt;
      }
      if (historySort === 'alpha') {
        return compareAlphaEs(a.name, b.name);
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [products, normalizedQuery, historySort]);

  // Lookup which products are already pending in ALL selected lists
  const entryMapByProduct = useMemo(() => {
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

  if (!open) return null;

  const toggleLocationChip = (listId: string) => {
    setSelectedListIds((prev) =>
      prev.includes(listId) ? prev.filter((id) => id !== listId) : [...prev, listId]
    );
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim() || selectedListIds.length === 0) return;
    setSubmitting(true);
    try {
      const res = await addProductToLists({
        name: queryText,
        existingProductId: exactCatalogMatch?.id,
        listIds: selectedListIds,
        quantity: sanitizeQuantity(quantity),
        isFavorite,
      });
      if (res.ok) {
        setQueryText('');
        setQuantity('1');
        setIsFavorite(false);
        inputRef.current?.focus();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAddHistoryItem = async (product: CatalogProduct) => {
    if (selectedListIds.length === 0) return;
    await addProductToLists({
      name: product.name,
      existingProductId: product.id,
      listIds: selectedListIds,
      quantity: sanitizeQuantity(quantity),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-product-sheet-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Dark Header */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2">
            <ShoppingCart className="w-4 h-4 text-accent-400 shrink-0" />
            <h2 id="add-product-sheet-title" className="font-bold text-sm sm:text-base">
              Añadir a la lista de compras
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="text-slate-400 hover:text-white p-1 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form block */}
        <form
          onSubmit={handleSubmitForm}
          className="p-3.5 sm:p-4 space-y-3 border-b border-slate-200 shrink-0"
        >
          {/* Product input */}
          <div>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Escribe o busca un producto (ej. Leche, Pan...)"
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:bg-white transition"
              />
              {queryText && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryText('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {exactCatalogMatch && (
              <p className="mt-1 text-[11px] text-accent-700 font-semibold">
                Coincide con "{exactCatalogMatch.name}" en tu catálogo — se reutilizará sin
                duplicar.
              </p>
            )}
          </div>

          {/* Quantity + Favorite row */}
          <div className="flex items-center space-x-2">
            <div className="flex-1">
              <label htmlFor="add-qty-input" className="sr-only">
                Cantidad
              </label>
              <input
                id="add-qty-input"
                type="text"
                maxLength={FIELD_LIMITS.QUANTITY_MAX}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="Cantidad (por defecto 1)"
                className="w-full px-3 py-1.5 sm:py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:bg-white transition"
              />
            </div>

            <button
              type="button"
              onClick={() => setIsFavorite((prev) => !prev)}
              aria-pressed={isFavorite}
              title={isFavorite ? 'Marcado como Favorito' : 'Marcar como Favorito'}
              className={`px-3 py-1.5 sm:py-2 rounded-lg border text-xs font-semibold flex items-center space-x-1.5 transition shrink-0 cursor-pointer ${
                isFavorite
                  ? 'border-amber-300 bg-amber-50 text-amber-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${isFavorite ? 'fill-amber-500 text-amber-500' : ''}`} />
              <span>Favorito</span>
            </button>
          </div>

          {/* Target real locations multi-select */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                Ubicaciones destino
              </span>
              {selectedListIds.length === 0 && (
                <span className="text-[11px] font-semibold text-amber-600">
                  Elige al menos una ubicación
                </span>
              )}
            </div>
            {lists.length === 0 ? (
              <p className="text-xs text-slate-500">
                No hay ubicaciones creadas. Añade una primero.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {lists.map((loc) => {
                  const selected = selectedListIds.includes(loc.id);
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => toggleLocationChip(loc.id)}
                      aria-pressed={selected}
                      style={
                        selected
                          ? { backgroundColor: loc.color, color: '#ffffff', borderColor: loc.color }
                          : {
                              backgroundColor: `${loc.color}14`,
                              color: loc.color,
                              borderColor: `${loc.color}3D`,
                            }
                      }
                      className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                        selected ? 'shadow-2xs' : 'hover:brightness-95'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: selected ? '#ffffff' : loc.color }}
                      />
                      <span>{loc.name}</span>
                      {selected && <Check className="w-3.5 h-3.5 text-white" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Primary Submit CTA */}
          <button
            type="submit"
            disabled={submitting || !queryText.trim() || selectedListIds.length === 0}
            className="w-full py-2.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs sm:text-sm font-bold flex items-center justify-center space-x-1.5 shadow-xs transition cursor-pointer active:scale-[0.99]"
          >
            <Plus className="w-4 h-4" />
            <span>
              {selectedListIds.length > 1
                ? `Añadir a ${selectedListIds.length} ubicaciones`
                : selectedListIds.length === 1
                  ? `Añadir a ${lists.find((l) => l.id === selectedListIds[0])?.name ?? 'lista'}`
                  : 'Selecciona una ubicación'}
            </span>
          </button>
        </form>

        {/* History / Catalog Quick-Pick List */}
        <div className="flex-1 overflow-y-auto bg-slate-50">
          <div className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs px-3.5 py-2 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider tabular-nums">
              Historial ({filteredHistory.length})
            </span>
            <SortControl
              value={historySort}
              onChange={(next) => {
                setHistorySort(next);
                saveHistorySort(next);
              }}
              includeLastChecked
            />
          </div>

          {filteredHistory.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              {products.length === 0
                ? 'Tu catálogo está vacío. Los productos que añadas se recordarán aquí automáticamente.'
                : 'No hay coincidencias en el historial. Pulsa "Añadir" para crearlo.'}
            </div>
          ) : (
            <ul className="bg-white divide-y divide-slate-100">
              {filteredHistory.map((prod) => {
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
                      onClick={() => {
                        setQueryText(prod.name);
                        setIsFavorite(prod.isFavorite);
                        inputRef.current?.focus();
                      }}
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
                        {activeListsSet && activeListsSet.size > 0 && (() => {
                          const pendingLists = Array.from(activeListsSet)
                            .map((id) => lists.find((l) => l.id === id))
                            .filter((l): l is NonNullable<typeof l> => Boolean(l));
                          if (pendingLists.length === 0) return null;
                          return (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                Pendiente en{' '}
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
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(prod.id)}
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
                        disabled={selectedListIds.length === 0}
                        onClick={() => void handleQuickAddHistoryItem(prod)}
                        aria-label={`Añadir ${prod.name}`}
                        className={`inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          pendingInAllSelected
                            ? 'bg-accent-50 text-accent-700 border border-accent-200'
                            : 'bg-slate-900 text-white hover:bg-accent-600 disabled:bg-slate-200 disabled:text-slate-400'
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
      </div>
    </div>
  );
};
