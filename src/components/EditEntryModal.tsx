import React, { useEffect, useState } from 'react';
import { Check, Star, Trash2, X } from 'lucide-react';
import { FIELD_LIMITS, type EnrichedEntry } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';
import { sanitizeQuantity } from '../utils/normalize';
import { ConfirmDialog } from './ConfirmDialog';

interface EditEntryModalProps {
  item: EnrichedEntry | null;
  onClose: () => void;
}

const QUANTITY_PRESETS = ['1', '2', '3', '4', '6', '500g', '1 kg', '2 litros'];

export const EditEntryModal: React.FC<EditEntryModalProps> = ({ item, onClose }) => {
  const {
    lists,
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

  if (!item) return null;

  const { entry, product, list } = item;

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
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/45 backdrop-blur-xs sm:p-4"
        onClick={onClose}
      >
        <div
          className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white border border-zinc-200 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Mobile sheet grab handle */}
          <div className="sm:hidden pt-3 pb-1 flex justify-center">
            <div className="w-10 h-1.5 rounded-full bg-zinc-200" />
          </div>

          <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b border-zinc-100">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: list.color }}
              />
              <h2 id="edit-entry-title" className="text-base font-bold text-zinc-900 truncate">
                Editar en {list.name}
              </h2>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void toggleFavorite(product.id)}
                aria-label={product.isFavorite ? 'Quitar de Favoritos' : 'Añadir a Favoritos'}
                className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors ${
                  product.isFavorite
                    ? 'text-amber-500 bg-amber-50'
                    : 'text-zinc-400 hover:text-amber-500 hover:bg-zinc-100'
                }`}
              >
                <Star className={`w-5 h-5 ${product.isFavorite ? 'fill-current' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <form onSubmit={handleSave} className="p-5 space-y-5 overflow-y-auto">
            {/* Independent quantity for this location */}
            <div>
              <label
                htmlFor="edit-entry-quantity"
                className="block text-xs font-semibold text-zinc-600 mb-1.5"
              >
                Cantidad en {list.name} (si es "1" no se muestra en la lista)
              </label>
              <input
                id="edit-entry-quantity"
                type="text"
                maxLength={FIELD_LIMITS.QUANTITY_MAX}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder='Ej. 1, 2, 500g, 2 litros, 1 paquete'
                className="w-full min-h-[44px] rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUANTITY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQuantity(preset)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium border transition-colors min-h-[34px] ${
                      quantity.trim() === preset
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Product display name (updates catalog & all lists) */}
            <div>
              <label
                htmlFor="edit-entry-name"
                className="block text-xs font-semibold text-zinc-600 mb-1.5"
              >
                Nombre del producto en catálogo
              </label>
              <input
                id="edit-entry-name"
                type="text"
                maxLength={FIELD_LIMITS.PRODUCT_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>

            {/* Also add to other locations */}
            {otherLists.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-zinc-600 mb-2">
                  También disponible en otras ubicaciones
                </p>
                <div className="flex flex-wrap gap-2">
                  {otherLists.map((other) => {
                    const alreadyThere = activeListIdsForProduct.has(other.id);
                    return (
                      <button
                        key={other.id}
                        type="button"
                        disabled={alreadyThere}
                        onClick={() => void handleAddToAnotherList(other.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors min-h-[38px] ${
                          alreadyThere
                            ? 'bg-zinc-50 border-zinc-200 text-zinc-400 cursor-default'
                            : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: other.color }}
                        />
                        <span>{alreadyThere ? `Ya en ${other.name}` : `+ Añadir a ${other.name}`}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Eliminar definitivamente
              </button>

              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white transition-colors whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                Guardar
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
