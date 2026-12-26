import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquareText, Plus, Search, ShoppingCart, Star, X } from 'lucide-react';
import { useEscapeKey } from '../../../core/hooks/useEscapeKey';
import { FIELD_LIMITS, type CatalogProduct } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import {
  compareAlphaEs,
  normalizeProductName,
  sanitizeComment,
  sanitizeQuantity,
} from '../utils/normalize';
import { HistoryQuickPickList } from './HistoryQuickPickList';
import { LocationChipsSelector } from './LocationChipsSelector';
import { QuantityStepper } from './QuantityStepper';

const EMPTY_OCCUPIED_SET: ReadonlySet<string> = new Set();

interface AddProductSheetProps {
  open: boolean;
  defaultListId: string | null; // Preselected location when opened from a specific list
  initialProduct?: CatalogProduct | null; // Optional prefilled product (e.g., from Favorites)
  initialQuery?: string; // Optional prefilled search text (e.g., from empty filter state)
  onClose: () => void;
}

export const AddProductSheet: React.FC<AddProductSheetProps> = ({
  open,
  defaultListId,
  initialProduct = null,
  initialQuery = '',
  onClose,
}) => {
  const {
    lists,
    products,
    entries,
    addProductToLists,
    toggleFavorite,
    historySortMode,
    setHistorySortMode,
    lastAddListIds,
    saveLastAddListIds,
  } = useShoppingStore();

  const [queryText, setQueryText] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [comment, setComment] = useState('');
  const [isFavorite, setIsFavorite] = useState(false);
  const [selectedListIds, setSelectedListIds] = useState<string[]>([]);
  const [occupiedNotice, setOccupiedNotice] = useState<string | null>(null);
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
        setQueryText(initialQuery.trim());
        setIsFavorite(false);
        syncedMatchIdRef.current = null;
      }
      setQuantity('1');
      setComment('');
      setOccupiedNotice(null);

      if (defaultListId && lists.some((l) => l.id === defaultListId)) {
        setSelectedListIds([defaultListId]);
      } else {
        const savedIds = lastAddListIds.filter((id) => lists.some((l) => l.id === id));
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
      setOccupiedNotice(null);
    }
  }, [open, defaultListId, initialProduct, initialQuery, lists, lastAddListIds]);

  // Keep selected destinations valid if lists change while sheet is open
  useEffect(() => {
    if (!open) return;
    setSelectedListIds((prev) => {
      const valid = prev.filter((id) => lists.some((l) => l.id === id));
      if (valid.length > 0) return valid;
      if (defaultListId && lists.some((l) => l.id === defaultListId)) {
        return [defaultListId];
      }
      const savedIds = lastAddListIds.filter((id) => lists.some((l) => l.id === id));
      if (savedIds.length > 0) return savedIds;
      return lists.length > 0 ? [lists[0].id] : [];
    });
  }, [open, lists, defaultListId, lastAddListIds]);

  const normalizedQuery = normalizeProductName(queryText);

  const exactCatalogMatch = useMemo(() => {
    if (!normalizedQuery) return null;
    return products.find((p) => p.normalizedName === normalizedQuery) ?? null;
  }, [products, normalizedQuery]);

  // Keep favorite toggle synced with exact catalog match and reset when leaving a match
  useEffect(() => {
    setOccupiedNotice(null);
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
      if (historySortMode === 'lastCheckedAt') {
        const aTime = a.lastCheckedAt ?? -1;
        const bTime = b.lastCheckedAt ?? -1;
        if (bTime !== aTime) return bTime - aTime;
        return b.updatedAt - a.updatedAt;
      }
      if (historySortMode === 'alpha') {
        return compareAlphaEs(a.name, b.name);
      }
      return b.updatedAt - a.updatedAt;
    });
  }, [products, normalizedQuery, historySortMode]);

  // Lookup which locations already have each product pending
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

  // Locations where the currently typed/matched product ALREADY exists (dimmed & locked)
  const occupiedListIds = useMemo<ReadonlySet<string>>(() => {
    if (!exactCatalogMatch) return EMPTY_OCCUPIED_SET;
    return entryMapByProduct.get(exactCatalogMatch.id) ?? EMPTY_OCCUPIED_SET;
  }, [exactCatalogMatch, entryMapByProduct]);

  // Non-destructive effective selection: temporarily excludes occupied locations
  // for the matched product, automatically restoring them if the user clears the query.
  const effectiveSelectedListIds = useMemo(
    () => selectedListIds.filter((id) => !occupiedListIds.has(id)),
    [selectedListIds, occupiedListIds]
  );

  if (!open) return null;

  const allLocationsOccupied =
    lists.length > 0 &&
    occupiedListIds.size > 0 &&
    lists.every((l) => occupiedListIds.has(l.id));

  // Toggle destination chip locally; persist globally ONLY when pressing Añadir
  const toggleLocationChip = (listId: string) => {
    if (occupiedListIds.has(listId)) return;
    setOccupiedNotice(null);
    setSelectedListIds((prev) =>
      prev.includes(listId) ? prev.filter((id) => id !== listId) : [...prev, listId]
    );
  };

  const handleOccupiedChipClick = (listId: string) => {
    const locName = lists.find((l) => l.id === listId)?.name ?? 'esa ubicación';
    setOccupiedNotice(`Ya existe en ${locName}. Para editarlo allí, ábrelo desde ${locName}.`);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryText.trim() || effectiveSelectedListIds.length === 0) return;
    setSubmitting(true);
    try {
      saveLastAddListIds(effectiveSelectedListIds);
      const res = await addProductToLists({
        name: queryText,
        existingProductId: exactCatalogMatch?.id,
        listIds: effectiveSelectedListIds,
        quantity: sanitizeQuantity(quantity),
        comment: sanitizeComment(comment),
        isFavorite,
      });
      if (res.ok) {
        if (initialProduct) {
          onClose();
        } else {
          setQueryText('');
          setQuantity('1');
          setComment('');
          setIsFavorite(false);
          setOccupiedNotice(null);
          inputRef.current?.focus();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAddHistoryItem = async (product: CatalogProduct) => {
    const activeForProduct = entryMapByProduct.get(product.id);
    const availableTargetIds = effectiveSelectedListIds.filter(
      (id) => !activeForProduct?.has(id)
    );
    if (availableTargetIds.length === 0) return;

    saveLastAddListIds(availableTargetIds);
    const cleanedComment = sanitizeComment(comment);
    const res = await addProductToLists({
      name: product.name,
      existingProductId: product.id,
      listIds: availableTargetIds,
      quantity: sanitizeQuantity(quantity),
      comment: cleanedComment,
    });
    if (res.ok && cleanedComment) {
      setComment('');
    }
  };

  const statusNotice = occupiedNotice
    ? occupiedNotice
    : allLocationsOccupied
      ? 'Ya está en todas tus ubicaciones. Edítalo desde la lista correspondiente.'
      : lists.length > 0 && effectiveSelectedListIds.length === 0
        ? 'Elige al menos una ubicación'
        : null;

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
          className="p-3 space-y-2 border-b border-slate-200 shrink-0"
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
                        setOccupiedNotice(null);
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

            {/* Ultra-compact per-location comment input */}
            <div className="relative">
              <MessageSquareText className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="add-entry-comment"
                type="text"
                maxLength={FIELD_LIMITS.COMMENT_MAX}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                aria-label="Comentarios"
                placeholder="Comentarios (ej. 25% dto., oferta hasta fin de mes)"
                className="w-full h-8 pl-8 pr-7 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:bg-white transition"
              />
              {comment && (
                <button
                  type="button"
                  onClick={() => setComment('')}
                  aria-label="Limpiar comentario"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Combined Locations & Action Row: UBIC. + scrollable chips on left, Añadir on right */}
          <div className="pt-2 border-t border-slate-100 space-y-1">
            <div className="flex items-center gap-2 min-w-0">
              <LocationChipsSelector
                lists={lists}
                selectedListIds={effectiveSelectedListIds}
                occupiedListIds={occupiedListIds}
                onToggle={toggleLocationChip}
                onOccupiedClick={handleOccupiedChipClick}
              />

              <span className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />

              <button
                type="submit"
                disabled={submitting || !queryText.trim() || effectiveSelectedListIds.length === 0}
                className="px-3.5 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold flex items-center justify-center space-x-1 shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {effectiveSelectedListIds.length > 1
                    ? `Añadir (${effectiveSelectedListIds.length})`
                    : 'Añadir'}
                </span>
              </button>
            </div>
            {statusNotice && (
              <p className="text-[11px] font-semibold text-amber-600">{statusNotice}</p>
            )}
          </div>
        </form>

        {/* History / Catalog Quick-Pick List */}
        <HistoryQuickPickList
          products={filteredHistory}
          totalCatalogCount={products.length}
          lists={lists}
          entryMapByProduct={entryMapByProduct}
          selectedListIds={effectiveSelectedListIds}
          historySort={historySortMode}
          onHistorySortChange={(next) => {
            setHistorySortMode(next);
          }}
          onSelectProductName={(prod) => {
            setQueryText(prod.name);
            setIsFavorite(prod.isFavorite);
            setOccupiedNotice(null);
            inputRef.current?.focus();
          }}
          onToggleFavorite={(productId) => void toggleFavorite(productId)}
          onQuickAddProduct={(prod) => void handleQuickAddHistoryItem(prod)}
        />
      </div>
    </div>
  );
};
