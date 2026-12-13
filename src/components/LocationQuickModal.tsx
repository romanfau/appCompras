import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white border border-zinc-200 p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 id="location-modal-title" className="text-base font-bold text-zinc-900">
            {editingList ? 'Editar ubicación' : 'Nueva ubicación'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="quick-loc-name"
              className="block text-xs font-semibold text-zinc-600 mb-1.5"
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
              placeholder="Ej. Mercado, Farmacia, Frutería..."
              className="w-full min-h-[44px] rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-zinc-600 mb-2">
              Color distintivo
            </span>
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
                    className={`h-10 rounded-xl flex items-center justify-center transition-transform ${
                      active ? 'ring-2 ring-offset-2 ring-zinc-900 scale-105' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  >
                    {active && <Check className="w-4 h-4 text-white" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-5 py-2 text-sm font-semibold text-white"
            >
              {editingList ? 'Guardar' : 'Crear'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
