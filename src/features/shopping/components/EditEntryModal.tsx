import React, { useEffect, useState } from 'react';
import { Check, Star, X } from 'lucide-react';
import { useEscapeKey } from '../../../core/hooks/useEscapeKey';
import { FIELD_LIMITS, type EnrichedEntry } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import { sanitizeQuantity } from '../utils/normalize';
import { QuantityStepper } from './QuantityStepper';

interface EditEntryModalProps {
  item: EnrichedEntry | null;
  onClose: () => void;
}

export const EditEntryModal: React.FC<EditEntryModalProps> = ({ item, onClose }) => {
  const { lists, products, entries, updateEntryQuantity, renameProduct, toggleFavorite } =
    useShoppingStore();

  const [quantity, setQuantity] = useState('1');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (item) {
      setQuantity(item.entry.quantity);
      setName(item.product.name);
    }
  }, [item]);

  useEscapeKey(Boolean(item), onClose);

  if (!item) return null;

  const entry = entries.find((e) => e.id === item.entry.id) ?? item.entry;
  const product = products.find((p) => p.id === item.product.id) ?? item.product;
  const list = lists.find((l) => l.id === item.list.id) ?? item.list;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const nextQty = sanitizeQuantity(quantity);
      if (nextQty !== entry.quantity) {
        await updateEntryQuantity(entry.id, nextQty);
      }
      if (name.trim() !== product.name) {
        const renamed = await renameProduct(product.id, name);
        if (!renamed) return;
      }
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
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: list.color }}
            />
            <h2 id="edit-entry-title" className="font-bold text-sm truncate">
              Editar en {list.name}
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
            <div className="grid grid-cols-[minmax(0,1fr)_144px] sm:grid-cols-[minmax(0,1fr)_160px] gap-2.5 items-end">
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

          <div className="pt-2 border-t border-slate-100 flex items-center justify-start gap-1.5">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="px-3.5 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:opacity-50 text-white text-xs font-bold flex items-center space-x-1 shadow-xs transition cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Guardar</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
