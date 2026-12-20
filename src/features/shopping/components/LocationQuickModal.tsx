import React, { useEffect, useState } from 'react';
import { Check, Store, X } from 'lucide-react';
import { useEscapeKey } from '../../../core/hooks/useEscapeKey';
import { FIELD_LIMITS, LOCATION_COLORS, type ShoppingList } from '../types/shopping';
import { useShoppingStore } from '../store/useShoppingStore';

interface LocationQuickModalProps {
  open: boolean;
  editingList?: ShoppingList | null;
  onClose: () => void;
  onCreated?: (list: ShoppingList) => void;
}

export const LocationQuickModal: React.FC<LocationQuickModalProps> = ({
  open,
  editingList = null,
  onClose,
  onCreated,
}) => {
  const { createList, updateList } = useShoppingStore();
  const [name, setName] = useState('');
  const [color, setColor] = useState(LOCATION_COLORS[0].hex);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      if (editingList) {
        setName(editingList.name);
        setColor(editingList.color);
      } else {
        setName('');
        setColor(LOCATION_COLORS[Math.floor(Math.random() * 6)].hex);
      }
    }
  }, [open, editingList]);

  useEscapeKey(open, onClose);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (editingList) {
        const ok = await updateList(editingList.id, { name, color });
        if (ok) onClose();
      } else {
        const created = await createList(name, color);
        if (created) {
          onCreated?.(created);
          onClose();
        }
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-modal-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Dark Header (appDespensa style) */}
        <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Store className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 id="location-modal-title" className="font-bold text-sm">
              {editingList ? 'Editar ubicación de compra' : 'Nueva ubicación de compra'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="text-slate-400 hover:text-white p-1 rounded-lg transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="quick-loc-name"
              className="block text-xs font-bold text-slate-700"
            >
              Nombre de la ubicación / tienda
            </label>
            <input
              id="quick-loc-name"
              type="text"
              autoFocus
              maxLength={FIELD_LIMITS.LIST_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. SanAgus, Sejas, Mercado, Farmacia..."
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-bold text-slate-700">Color distintivo</span>
            <div className="grid grid-cols-5 gap-2">
              {LOCATION_COLORS.map((c) => {
                const active = color.toLowerCase() === c.hex.toLowerCase();
                return (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setColor(c.hex)}
                    title={c.label}
                    aria-label={c.label}
                    className={`h-9 rounded-lg flex items-center justify-center transition-transform cursor-pointer ${
                      active ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  >
                    {active && <Check className="w-4 h-4 text-white" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition cursor-pointer"
            >
              {editingList ? 'Guardar cambios' : 'Crear ubicación'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
