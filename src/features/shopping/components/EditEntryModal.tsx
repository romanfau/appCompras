import React, { useEffect, useState } from 'react';
import { Check, Star, Trash2, X } from 'lucide-react';
import { ConfirmDialog } from '../../../core/components/ConfirmDialog';
import { useEscapeKey } from '../../../core/hooks/useEscapeKey';
import { FIELD_LIMITS, type EnrichedEntry } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import { sanitizeQuantity } from '../utils/normalize';

interface EditEntryModalProps {
  item: EnrichedEntry | null;
  onClose: () => void;
}

const QUANTITY_PRESETS = ['1', '2', '3', '4', '6', '500g', '1 kg', '2 litros'];

export const EditEntryModal: React.FC<EditEntryModalProps> = ({ item, onClose }) => {
  const {
    lists,
    products,
    entries,
    updateEntryQuantity,
    toggleFavorite,
    renameProduct,
    addProductToLists,
    deleteProductPermanently,
  } = useShoppingStore();

  const [quantity, setQuantity] = useState('1');
  const [name, setName] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (item) {
      setQuantity(item.entry.quantity);
      setName(item.product.name);
      setConfirmDeleteOpen(false);
    }
  }, [item]);

  useEscapeKey(Boolean(item) && !confirmDeleteOpen, onClose);

  if (!item) return null;

  const entry = entries.find((e) => e.id === item.entry.id) ?? item.entry;
  const product = products.find((p) => p.id === item.product.id) ?? item.product;
  const list = lists.find((l) => l.id === item.list.id) ?? item.list;

  // Other locations where this product is NOT yet pending
  const activeListIdsForProduct = new Set(
    entries.filter((e) => e.productId === product.id).map((e) => e.listId)
  );
  const otherLists = lists.filter((l) => l.id !== list.id);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextQty = sanitizeQuantity(quantity);
      if (nextQty !== entry.quantity) {
        await updateEntryQuantity(entry.id, nextQty);
      }
      if (name.trim() && name.trim() !== product.name) {
        await renameProduct(product.id, name);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleAddToAnotherList = async (targetListId: string) => {
    await addProductToLists({
      name: product.name,
      existingProductId: product.id,
      listIds: [targetListId],
      quantity: sanitizeQuantity(quantity),
    });
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-entry-title"
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        onClick={onClose}
      >
        <div
          className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh] animate-slide-up"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Dark Header */}
          <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center space-x-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: list.color }}
              />
              <h2 id="edit-entry-title" className="font-bold text-sm sm:text-base truncate">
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

          <form onSubmit={handleSave} className="p-4 space-y-4 overflow-y-auto">
            {/* Independent quantity for this location */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-entry-quantity"
                className="block text-xs font-bold text-slate-700"
              >
                Cantidad en {list.name} (si es "1" no se muestra en la lista)
              </label>
              <input
                id="edit-entry-quantity"
                type="text"
                maxLength={FIELD_LIMITS.QUANTITY_MAX}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="Ej. 1, 2, 500g, 2 litros"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:bg-white transition"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {QUANTITY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQuantity(preset)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                      quantity.trim() === preset
                        ? 'bg-accent-600 text-white border-accent-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Product display name (updates catalog & all lists) */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-entry-name"
                className="block text-xs font-bold text-slate-700"
              >
                Nombre del producto en catálogo
              </label>
              <input
                id="edit-entry-name"
                type="text"
                maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-accent-500 focus:bg-white transition"
              />
            </div>

            {/* Also add to other locations */}
            {otherLists.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-slate-700">
                  También añadir a otras ubicaciones
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {otherLists.map((other) => {
                    const alreadyThere = activeListIdsForProduct.has(other.id);
                    return (
                      <button
                        key={other.id}
                        type="button"
                        disabled={alreadyThere}
                        onClick={() => void handleAddToAnotherList(other.id)}
                        className={`inline-flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition ${
                          alreadyThere
                            ? 'bg-slate-50 border-slate-200 text-slate-400 cursor-default'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-accent-500 cursor-pointer'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: other.color }}
                        />
                        <span>
                          {alreadyThere ? `Ya en ${other.name}` : `+ Añadir a ${other.name}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="px-3 py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center space-x-1.5 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Eliminar del catálogo</span>
              </button>

              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="px-4 py-2 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center space-x-1.5 shadow-xs transition cursor-pointer whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                <span>Guardar</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title={`¿Eliminar "${product.name}" definitivamente?`}
        description="Esta acción borrará el producto de todas las listas activas, de Favoritos y del catálogo/historial. No se puede deshacer."
        confirmLabel="Eliminar del todo"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={async () => {
          setConfirmDeleteOpen(false);
          await deleteProductPermanently(product.id);
          onClose();
        }}
      />
    </>
  );
};
