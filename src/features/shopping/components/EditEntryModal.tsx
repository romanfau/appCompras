import React, { useEffect, useRef, useState } from 'react';
import { Check, Star, X } from 'lucide-react';
import { useEscapeKey } from '../../../core/hooks/useEscapeKey';
import { FIELD_LIMITS, type EnrichedEntry } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import { sanitizeQuantity } from '../utils/normalize';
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
  const [name, setName] = useState('');
  const [selectedListIds, setSelectedListIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const initializedEntryIdRef = useRef<string | null>(null);

  // Initialize form state ONLY when opening a modal entry (not on live Firestore updates)
  useEffect(() => {
    if (!item) {
      initializedEntryIdRef.current = null;
      return;
    }
    if (initializedEntryIdRef.current === item.entry.id) return;
    initializedEntryIdRef.current = item.entry.id;

    setQuantity(item.entry.quantity);
    setName(item.product.name);

    const assignedSet = new Set(
      entries.filter((e) => e.productId === item.product.id).map((e) => e.listId)
    );
    assignedSet.add(item.entry.listId);
    const orderedAssigned = lists.map((l) => l.id).filter((id) => assignedSet.has(id));
    setSelectedListIds(orderedAssigned.length > 0 ? orderedAssigned : [item.entry.listId]);
  }, [item, entries, lists]);

  // Keep selected destinations valid if lists change while modal is open
  useEffect(() => {
    if (!item) return;
    setSelectedListIds((prev) => prev.filter((id) => lists.some((l) => l.id === id)));
  }, [item, lists]);

  useEscapeKey(Boolean(item), onClose);

  if (!item) return null;

  const entry = entries.find((e) => e.id === item.entry.id) ?? item.entry;
  const product = products.find((p) => p.id === item.product.id) ?? item.product;
  const currentList = lists.find((l) => l.id === item.list.id) ?? item.list;

  const toggleLocationChip = (listId: string) => {
    setSelectedListIds((prev) =>
      prev.includes(listId) ? prev.filter((id) => id !== listId) : [...prev, listId]
    );
  };

  const singleSelectedList =
    selectedListIds.length === 1
      ? lists.find((l) => l.id === selectedListIds[0]) ?? currentList
      : null;

  const headerTitle = singleSelectedList
    ? `Editar en ${singleSelectedList.name}`
    : selectedListIds.length > 1
      ? `Editar (${selectedListIds.length} ubicaciones)`
      : `Editar en ${currentList.name}`;

  const headerDotColor = singleSelectedList?.color ?? currentList.color;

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
      });
      if (!ok) return;
      onClose();
    } finally {
      setSaving(false);
    }
  };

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

        <form onSubmit={handleSave} className="p-3.5 space-y-3 overflow-y-auto">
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

            <p className="text-[11px] text-slate-400">
              En cantidad también puedes escribir texto (ej. 500 g, 2 litros).
            </p>
          </div>

          {/* Combined Multi-Location Chips & Save Action Row (identical to AddProductSheet) */}
          <div className="pt-2 border-t border-slate-100 space-y-1">
            <div className="flex items-center gap-2 min-w-0">
              <LocationChipsSelector
                lists={lists}
                selectedListIds={selectedListIds}
                onToggle={toggleLocationChip}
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
            {lists.length > 0 && selectedListIds.length === 0 && (
              <p className="text-[11px] font-semibold text-amber-600">
                Elige al menos una ubicación
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
