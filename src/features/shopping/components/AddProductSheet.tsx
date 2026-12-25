import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Search, ShoppingCart, Star, X } from 'lucide-react';
import { useEscapeKey } from '../../../core/hooks/useEscapeKey';
import { FIELD_LIMITS, type CatalogProduct, type HistorySortMode } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import {
  compareAlphaEs,
  normalizeProductName,
  sanitizeQuantity,
} from '../utils/normalize';
import {
  getSavedAddListIds,
  getSavedHistorySort,
  saveAddListIds,
  saveHistorySort,
} from '../utils/viewPrefs';
import { HistoryQuickPickList } from './HistoryQuickPickList';
import { QuantityStepper } from './QuantityStepper';

interface AddProductSheetProps {
  open: boolean;
  defaultListId: string | null; // Preselected location when opened from a specific list
  initialProduct?: CatalogProduct | null; // Optional prefilled product (e.g., from Favorites)
  onClose: () => void;
}

export const AddProductSheet: React.FC<AddProductSheetProps> = ({
  open,
  defaultListId,
  initialProduct = null,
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
  const qtyInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const syncedMatchIdRef = useRef<string | null>(null);

  useEscapeKey(open, onClose);

  // Initialize form state ONLY when sheet opens (not on every live Firestore snapshot)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      if (initialProduct) {
        setQueryText(initialProduct.name);
        setIsFavorite(initialProduct.isFavorite);
        syncedMatchIdRef.current = initialProduct.id;
      } else {
        setQueryText('');
        setIsFavorite(false);
        syncedMatchIdRef.current = null;
      }
      setQuantity('1');
      setHistorySort(getSavedHistorySort());

      if (defaultListId && lists.some((l) => l.id === defaultListId)) {
        setSelectedListIds([defaultListId]);
      } else {
        const savedIds = getSavedAddListIds().filter((id) => lists.some((l) => l.id === id));
        if (savedIds.length > 0) {
          setSelectedListIds(savedIds);
        } else if (lists.length > 0) {
          setSelectedListIds([lists[0].id]);
        } else {
          setSelectedListIds([]);
        }
      }

      // Avoid popping up the virtual keyboard on mobile/touch devices so the History list stays visible
      const isTouchOrMobile =
        typeof window !== 'undefined' &&
        (window.innerWidth < 640 || window.matchMedia?.('(pointer: coarse)').matches);

      wasOpenRef.current = true;
      if (!isTouchOrMobile) {
        const timer = window.setTimeout(() => {
          if (initialProduct) {
            qtyInputRef.current?.focus();
            qtyInputRef.current?.select();
          } else {
            inputRef.current?.focus();
          }
        }, 60);
        return () => window.clearTimeout(timer);
      }
      return undefined;
    }
    if (!open) {
      wasOpenRef.current = false;
    }
  }, [open, defaultListId, initialProduct, lists]);

  // Keep selected destinations valid if lists change while sheet is open
  useEffect(() => {
    if (!open) return;
    setSelectedListIds((prev) => {
      const valid = prev.filter((id) => lists.some((l) => l.id === id));
      if (valid.length > 0) return valid;
      if (defaultListId && lists.some((l) => l.id === defaultListId)) {
        return [defaultListId];
      }
      const savedIds = getSavedAddListIds().filter((id) => lists.some((l) => l.id === id));
      if (savedIds.length > 0) return savedIds;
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
    setSelectedListIds((prev) => {
      const next = prev.includes(listId) ? prev.filter((id) => id !== listId) : [...prev, listId];
      if (next.length > 0) {
        saveAddListIds(next);
      }
      return next;
    });
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim() || selectedListIds.length === 0) return;
    setSubmitting(true);
    try {
      saveAddListIds(selectedListIds);
      const res = await addProductToLists({
        name: queryText,
        existingProductId: exactCatalogMatch?.id,
        listIds: selectedListIds,
        quantity: sanitizeQuantity(quantity),
        isFavorite,
      });
      if (res.ok) {
        if (initialProduct) {
          onClose();
        } else {
          setQueryText('');
          setQuantity('1');
          setIsFavorite(false);
          inputRef.current?.focus();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAddHistoryItem = async (product: CatalogProduct) => {
    if (selectedListIds.length === 0) return;
    saveAddListIds(selectedListIds);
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
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 pt-4 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Dark Header with Star toggle & Close */}
        <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2 min-w-0">
            <ShoppingCart className="w-4 h-4 text-accent-400 shrink-0" />
            <h2 id="add-product-sheet-title" className="font-bold text-sm truncate">
              Añadir producto
            </h2>
          </div>
          <div className="flex items-center space-x-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsFavorite((prev) => !prev)}
              aria-pressed={isFavorite}
              aria-label={isFavorite ? 'Quitar de Favoritos' : 'Marcar como Favorito'}
              title={isFavorite ? 'Marcado como Favorito' : 'Marcar como Favorito'}
              className={`p-1.5 rounded-lg transition cursor-pointer ${
                isFavorite
                  ? 'text-amber-400 bg-slate-800'
                  : 'text-slate-400 hover:text-amber-400 hover:bg-slate-800'
              }`}
            >
              <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="text-slate-400 hover:text-white p-1.5 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Compact Form Block */}
        <form
          onSubmit={handleSubmitForm}
          className="p-3.5 space-y-2.5 border-b border-slate-200 shrink-0"
        >
          {/* Product + Compact Quantity (- / +) on one row */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-[minmax(0,1fr)_104px] sm:grid-cols-[minmax(0,1fr)_124px] gap-2 items-end">
              <div className="space-y-1 min-w-0">
                <label
                  htmlFor="add-product-name"
                  className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider"
                >
                  Producto
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="add-product-name"
                    ref={inputRef}
                    type="text"
                    maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    placeholder="Ej. Leche, Pan..."
                    className="w-full h-9 pl-8 pr-7 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:bg-white transition"
                  />
                  {queryText && (
                    <button
                      type="button"
                      onClick={() => {
                        setQueryText('');
                        inputRef.current?.focus();
                      }}
                      aria-label="Limpiar búsqueda"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="add-qty-input"
                  className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider"
                >
                  Cantidad
                </label>
                <QuantityStepper
                  id="add-qty-input"
                  value={quantity}
                  onChange={setQuantity}
                  inputRef={qtyInputRef}
                />
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              En cantidad también puedes escribir texto (ej. 500 g, 2 litros).
            </p>
          </div>

          {/* Combined Locations & Action Row: UBIC. + scrollable chips on left, Cancelar + Añadir on right */}
          <div className="pt-2 border-t border-slate-100 space-y-1">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider shrink-0">
                  UBIC.
                </span>
                {lists.length === 0 ? (
                  <span className="text-xs text-slate-500 whitespace-nowrap">
                    Sin ubicaciones
                  </span>
                ) : (
                  lists.map((loc) => {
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
                        className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                          selected ? 'shadow-2xs' : 'hover:brightness-95'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: selected ? '#ffffff' : loc.color }}
                        />
                        <span>{loc.name}</span>
                        {selected && <Check className="w-3 h-3 text-white" />}
                      </button>
                    );
                  })
                )}
              </div>

              <span className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer whitespace-nowrap"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting || !queryText.trim() || selectedListIds.length === 0}
                  className="px-3.5 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold flex items-center justify-center space-x-1 shadow-xs transition cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {selectedListIds.length > 1 ? `Añadir (${selectedListIds.length})` : 'Añadir'}
                  </span>
                </button>
              </div>
            </div>
            {lists.length > 0 && selectedListIds.length === 0 && (
              <p className="text-[11px] font-semibold text-amber-600">
                Elige al menos una ubicación
              </p>
            )}
          </div>
        </form>

        {/* History / Catalog Quick-Pick List */}
        <HistoryQuickPickList
          products={filteredHistory}
          totalCatalogCount={products.length}
          lists={lists}
          entryMapByProduct={entryMapByProduct}
          selectedListIds={selectedListIds}
          historySort={historySort}
          onHistorySortChange={(next) => {
            setHistorySort(next);
            saveHistorySort(next);
          }}
          onSelectProductName={(prod) => {
            setQueryText(prod.name);
            setIsFavorite(prod.isFavorite);
            inputRef.current?.focus();
          }}
          onToggleFavorite={(productId) => void toggleFavorite(productId)}
          onQuickAddProduct={(prod) => void handleQuickAddHistoryItem(prod)}
        />
      </div>
    </div>
  );
};
