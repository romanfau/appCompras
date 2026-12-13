import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Search, Star, X } from 'lucide-react';
import { FIELD_LIMITS, type CatalogProduct, type HistorySortMode } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import {
  compareAlphaEs,
  formatRelativeTimeEs,
  normalizeProductName,
  sanitizeQuantity,
} from '../utils/normalize';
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
  const [historySort, setHistorySort] = useState<HistorySortMode>('lastCheckedAt');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync default selected locations whenever sheet opens
  useEffect(() => {
    if (open) {
      setQueryText('');
      setQuantity('1');
      setIsFavorite(false);
      setHistorySort('lastCheckedAt');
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
      return () => window.clearTimeout(timer);
    }
  }, [open, defaultListId, lists]);

  const normalizedQuery = normalizeProductName(queryText);

  const exactCatalogMatch = useMemo(() => {
    if (!normalizedQuery) return null;
    return products.find((p) => p.normalizedName === normalizedQuery) ?? null;
  }, [products, normalizedQuery]);

  // Keep favorite toggle synced if user types an exact catalog match
  useEffect(() => {
    if (exactCatalogMatch) {
      setIsFavorite(exactCatalogMatch.isFavorite);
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/45 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white border border-zinc-200 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-zinc-200" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-zinc-100 shrink-0">
          <h2 id="add-product-sheet-title" className="text-base font-bold text-zinc-900">
            Añadir producto
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form block */}
        <form onSubmit={handleSubmitForm} className="p-5 pb-4 space-y-4 border-b border-zinc-100 shrink-0">
          {/* Product input */}
          <div>
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Escribe o busca un producto (ej. Leche, Pan...)"
                className="w-full min-h-[46px] rounded-xl border border-zinc-300 bg-white pl-10 pr-10 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              {queryText && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryText('');
                    inputRef.current?.focus();
                  }}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-700 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {exactCatalogMatch && (
              <p className="mt-1.5 text-xs text-emerald-700 font-medium">
                Coincide con "{exactCatalogMatch.name}" en tu catálogo — se reutilizará sin duplicar.
              </p>
            )}
          </div>

          {/* Quantity + Favorite row */}
          <div className="flex items-center gap-2.5">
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
                className="w-full min-h-[44px] rounded-xl border border-zinc-200 bg-zinc-50/70 px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:bg-white focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            <button
              type="button"
              onClick={() => setIsFavorite((prev) => !prev)}
              aria-pressed={isFavorite}
              title={isFavorite ? 'Marcado como Favorito' : 'Marcar como Favorito'}
              className={`inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                isFavorite
                  ? 'border-amber-300 bg-amber-50 text-amber-700'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
              }`}
            >
              <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-500 text-amber-500' : ''}`} />
              <span>Favorito</span>
            </button>
          </div>

          {/* Target real locations multi-select */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-zinc-600">
                Ubicaciones destino
              </span>
              {selectedListIds.length === 0 && (
                <span className="text-xs font-medium text-amber-700">
                  Elige al menos una ubicación
                </span>
              )}
            </div>
            {lists.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No hay ubicaciones creadas. Añade una en Configuración.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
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
                          ? { backgroundColor: loc.color, borderColor: loc.color }
                          : undefined
                      }
                      className={`inline-flex items-center gap-2 min-h-[40px] rounded-xl border px-3.5 py-1.5 text-sm transition-all whitespace-nowrap shrink-0 ${
                        selected
                          ? 'text-white font-semibold shadow-xs'
                          : 'font-medium bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${selected ? 'bg-white/90' : ''}`}
                        style={selected ? undefined : { backgroundColor: loc.color }}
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
            className="w-full min-h-[46px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-200 disabled:text-zinc-400 px-4 py-2.5 text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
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
        <div className="flex-1 overflow-y-auto bg-[#F7F8F7]/60">
          <div className="sticky top-0 z-10 bg-[#F7F8F7]/95 backdrop-blur-xs px-5 py-2.5 border-b border-zinc-200/70 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-zinc-600 tabular-nums">
              Historial ({filteredHistory.length})
            </span>
            <SortControl
              value={historySort}
              onChange={setHistorySort}
              includeLastChecked
              compact
            />
          </div>

          {filteredHistory.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm text-zinc-500">
                {products.length === 0
                  ? 'Tu catálogo está vacío. Los productos que añadas se recordarán aquí automáticamente.'
                  : 'No hay coincidencias en el historial. Pulsa "Añadir" para crearlo.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-zinc-200/60 bg-white">
              {filteredHistory.map((prod) => {
                const activeListsSet = entryMapByProduct.get(prod.id);
                const pendingInAllSelected =
                  selectedListIds.length > 0 &&
                  selectedListIds.every((id) => activeListsSet?.has(id));

                return (
                  <li
                    key={prod.id}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-zinc-50/80 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setQueryText(prod.name);
                        setIsFavorite(prod.isFavorite);
                        inputRef.current?.focus();
                      }}
                      className="flex-1 min-w-0 text-left py-1"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-medium text-zinc-900 truncate">
                          {prod.name}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
                        <span>
                          {prod.lastCheckedAt
                            ? `Tachado: ${formatRelativeTimeEs(prod.lastCheckedAt)}`
                            : 'En catálogo'}
                        </span>
                        {activeListsSet && activeListsSet.size > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 font-medium">
                              Pendiente en{' '}
                              {Array.from(activeListsSet)
                                .map((id) => lists.find((l) => l.id === id)?.name)
                                .filter(Boolean)
                                .join(', ')}
                            </span>
                          </>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(prod.id)}
                        aria-label={prod.isFavorite ? 'Quitar de Favoritos' : 'Marcar como Favorito'}
                        className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors ${
                          prod.isFavorite
                            ? 'text-amber-500'
                            : 'text-zinc-300 hover:text-amber-500'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${prod.isFavorite ? 'fill-current' : ''}`} />
                      </button>

                      <button
                        type="button"
                        disabled={selectedListIds.length === 0}
                        onClick={() => void handleQuickAddHistoryItem(prod)}
                        aria-label={`Añadir ${prod.name}`}
                        className={`inline-flex items-center gap-1 min-h-[40px] rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          pendingInAllSelected
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-zinc-900 text-white hover:bg-emerald-700 disabled:bg-zinc-200 disabled:text-zinc-400'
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
