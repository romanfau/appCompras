import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, MessageSquareText, Star, X } from 'lucide-react';
import { useEscapeKey } from '../../../core/hooks/useEscapeKey';
import { FIELD_LIMITS, type EnrichedEntry } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import { sanitizeComment, sanitizeQuantity } from '../utils/normalize';
import { LocationChipsSelector } from './LocationChipsSelector';
import { QuantityStepper } from './QuantityStepper';

interface EditEntryModalProps {
  item: EnrichedEntry | null;
  onClose: () => void;
}

export const EditEntryModal: React.FC<EditEntryModalProps> = ({ item, onClose }) => {
  const { lists, products, entries, updateEntryLocations, renameProduct, toggleFavorite } =
    useShoppingStore();

  const [quantity, setQuantity] = useState('1');
  const [comment, setComment] = useState('');
  const [name, setName] = useState('');
  const [selectedListIds, setSelectedListIds] = useState<string[]>([]);
  const [occupiedNotice, setOccupiedNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const initializedEntryIdRef = useRef<string | null>(null);

  // Initialize form state ONLY when opening a modal entry (not on live Firestore updates)
  useEffect(() => {
    if (!item) {
      initializedEntryIdRef.current = null;
      setOccupiedNotice(null);
      return;
    }
    if (initializedEntryIdRef.current === item.entry.id) return;
    initializedEntryIdRef.current = item.entry.id;

    setQuantity(item.entry.quantity);
    setComment(item.entry.comment ?? '');
    setName(item.product.name);
    setSelectedListIds([item.entry.listId]);
    setOccupiedNotice(null);
  }, [item]);

  const activeEntry = item
    ? entries.find((e) => e.id === item.entry.id) ?? item.entry
    : null;
  const activeProduct = item
    ? products.find((p) => p.id === item.product.id) ?? item.product
    : null;

  // Locations (other than the one currently being edited) where this product already exists
  const occupiedListIds = useMemo(() => {
    if (!activeEntry || !activeProduct) return new Set<string>();
    const set = new Set<string>();
    for (const e of entries) {
      if (e.productId === activeProduct.id && e.listId !== activeEntry.listId) {
        set.add(e.listId);
      }
    }
    return set;
  }, [entries, activeEntry?.listId, activeProduct?.id]);

  // Keep selected destinations valid if lists or occupied entries change live while modal is open
  useEffect(() => {
    if (!item) return;
    setSelectedListIds((prev) =>
      prev.filter((id) => lists.some((l) => l.id === id) && !occupiedListIds.has(id))
    );
  }, [item, lists, occupiedListIds]);

  useEscapeKey(Boolean(item), onClose);

  if (!item || !activeEntry || !activeProduct) return null;

  const entry = activeEntry;
  const product = activeProduct;
  const currentList = lists.find((l) => l.id === item.list.id) ?? item.list;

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

  const headerTitle = `Editar en ${currentList.name}`;
  const headerDotColor = currentList.color;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedListIds.length === 0) return;
    setSaving(true);
    try {
      if (name.trim() !== product.name) {
        const renamed = await renameProduct(product.id, name);
        if (!renamed) return;
      }
      const ok = await updateEntryLocations({
        entryId: entry.id,
        targetListIds: selectedListIds,
        quantity: sanitizeQuantity(quantity),
        comment: sanitizeComment(comment),
      });
      if (!ok) return;
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const statusNotice =
    lists.length > 0 && selectedListIds.length === 0
      ? 'Elige al menos una ubicación'
      : occupiedNotice;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-entry-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 pt-4 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white w-full sm:max-w-md rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Dark Header */}
        <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 transition-colors"
              style={{ backgroundColor: headerDotColor }}
            />
            <h2 id="edit-entry-title" className="font-bold text-sm truncate">
              {headerTitle}
            </h2>
          </div>
          <div className="flex items-center space-x-1 shrink-0">
            <button
              type="button"
              onClick={() => void toggleFavorite(product.id)}
              aria-label={product.isFavorite ? 'Quitar de Favoritos' : 'Añadir a Favoritos'}
              title={product.isFavorite ? 'Quitar de Favoritos' : 'Marcar como Favorito'}
              className={`p-1.5 rounded-lg transition cursor-pointer ${
                product.isFavorite
                  ? 'text-amber-400 bg-slate-800'
                  : 'text-slate-400 hover:text-amber-400 hover:bg-slate-800'
              }`}
            >
              <Star className={`w-4 h-4 ${product.isFavorite ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="text-slate-400 hover:text-white p-1.5 rounded-lg transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="p-3 space-y-2.5 overflow-y-auto">
          <div className="space-y-1.5">
            <div className="grid grid-cols-[minmax(0,1fr)_104px] sm:grid-cols-[minmax(0,1fr)_124px] gap-2 items-end">
              {/* Product display name */}
              <div className="space-y-1 min-w-0">
                <label
                  htmlFor="edit-entry-name"
                  className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider"
                >
                  Producto
                </label>
                <input
                  id="edit-entry-name"
                  type="text"
                  maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-9 px-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:bg-white transition"
                />
              </div>

              {/* Quantity with - / + stepper */}
              <div className="space-y-1">
                <label
                  htmlFor="edit-entry-quantity"
                  className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider"
                >
                  Cantidad
                </label>
                <QuantityStepper
                  id="edit-entry-quantity"
                  value={quantity}
                  onChange={setQuantity}
                />
              </div>
            </div>

            {/* Ultra-compact per-location comment input */}
            <div className="relative">
              <MessageSquareText className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="edit-entry-comment"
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

          {/* Combined Multi-Location Chips & Save Action Row (identical to AddProductSheet) */}
          <div className="pt-2 border-t border-slate-100 space-y-1">
            <div className="flex items-center gap-2 min-w-0">
              <LocationChipsSelector
                lists={lists}
                selectedListIds={selectedListIds}
                occupiedListIds={occupiedListIds}
                onToggle={toggleLocationChip}
                onOccupiedClick={handleOccupiedChipClick}
              />

              <span className="h-5 w-px bg-slate-200 shrink-0" aria-hidden="true" />

              <button
                type="submit"
                disabled={saving || !name.trim() || selectedListIds.length === 0}
                className="px-3.5 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold flex items-center space-x-1 shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Guardar</span>
              </button>
            </div>
            {statusNotice && (
              <p className="text-[11px] font-semibold text-amber-600">{statusNotice}</p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
