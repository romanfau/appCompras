import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../../../core/components/ConfirmDialog';
import { SettingsSection } from '../../../../core/components/settings/CoreSettingsLayout';
import { FIELD_LIMITS, LOCATION_COLORS, type ShoppingList } from '../../types/shopping';
import { useShoppingStore } from '../../store/useShoppingStore';

interface LocationsManagerSectionProps {
  sectionNumber?: number;
}

export const LocationsManagerSection: React.FC<LocationsManagerSectionProps> = ({
  sectionNumber,
}) => {
  const { lists, entries, createList, updateList, reorderList, deleteList } = useShoppingStore();

  const [newLocName, setNewLocName] = useState('');
  const [newLocColor, setNewLocColor] = useState(LOCATION_COLORS[2].hex);
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [editLocName, setEditLocName] = useState('');
  const [editLocColor, setEditLocColor] = useState(LOCATION_COLORS[0].hex);
  const [deletingLoc, setDeletingLoc] = useState<ShoppingList | null>(null);

  const entryCountByList = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      map.set(e.listId, (map.get(e.listId) ?? 0) + 1);
    }
    return map;
  }, [entries]);

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLocName.trim()) return;
    const created = await createList(newLocName, newLocColor);
    if (created) {
      setNewLocName('');
      const nextColor = LOCATION_COLORS[(lists.length + 2) % LOCATION_COLORS.length].hex;
      setNewLocColor(nextColor);
    }
  };

  return (
    <SettingsSection
      id="settings-locations-heading"
      number={sectionNumber}
      title="Gestión de Ubicaciones (Listas)"
      subtitle="Crea, renombra, asigna color, reordena o elimina tus listas reales."
    >

      <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <ul className="divide-y divide-slate-100">
          {lists.map((loc, idx) => {
            const count = entryCountByList.get(loc.id) ?? 0;
            const isEditing = editingLocId === loc.id;

            return (
              <li key={loc.id} className="px-3.5 py-2.5">
                {isEditing ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const ok = await updateList(loc.id, {
                        name: editLocName,
                        color: editLocColor,
                      });
                      if (ok) setEditingLocId(null);
                    }}
                    className="space-y-2.5"
                  >
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        autoFocus
                        maxLength={FIELD_LIMITS.LIST_NAME_MAX}
                        value={editLocName}
                        onChange={(e) => setEditLocName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingLocId(null);
                        }}
                        className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs sm:text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-accent-500 focus:outline-none"
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-lg bg-accent-600 hover:bg-accent-500 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Guardar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingLocId(null)}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {LOCATION_COLORS.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setEditLocColor(c.hex)}
                          aria-label={c.label}
                          className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${
                            editLocColor.toLowerCase() === c.hex.toLowerCase()
                              ? 'ring-2 ring-offset-2 ring-slate-900'
                              : ''
                          }`}
                          style={{ backgroundColor: c.hex }}
                        >
                          {editLocColor.toLowerCase() === c.hex.toLowerCase() && (
                            <Check className="w-3.5 h-3.5 text-white" />
                          )}
                        </button>
                      ))}
                    </div>
                  </form>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: loc.color }}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 truncate">{loc.name}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {count === 0
                            ? 'Sin pendientes'
                            : count === 1
                              ? '1 producto pendiente'
                              : `${count} productos pendientes`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => void reorderList(loc.id, 'up')}
                        aria-label={`Subir ${loc.name}`}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === lists.length - 1}
                        onClick={() => void reorderList(loc.id, 'down')}
                        aria-label={`Bajar ${loc.name}`}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLocId(loc.id);
                          setEditLocName(loc.name);
                          setEditLocColor(loc.color);
                        }}
                        aria-label={`Editar ${loc.name}`}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingLoc(loc)}
                        aria-label={`Eliminar ${loc.name}`}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <form
          onSubmit={handleCreateLocation}
          className="p-3.5 bg-slate-50/70 border-t border-slate-100 space-y-2.5"
        >
          <p className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
            Añadir nueva ubicación
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              maxLength={FIELD_LIMITS.LIST_NAME_MAX}
              value={newLocName}
              onChange={(e) => setNewLocName(e.target.value)}
              placeholder="Nombre (ej. Frutería, Mercadona, Farmacia...)"
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 sm:py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-accent-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newLocName.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:bg-slate-200 disabled:text-slate-400 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Añadir ubicación</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {LOCATION_COLORS.map((c) => {
              const active = newLocColor.toLowerCase() === c.hex.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setNewLocColor(c.hex)}
                  title={c.label}
                  aria-label={c.label}
                  className={`w-6 h-6 rounded-md flex items-center justify-center transition-transform cursor-pointer ${
                    active ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.hex }}
                >
                  {active && <Check className="w-3 h-3 text-white" />}
                </button>
              );
            })}
          </div>
        </form>
      </div>

      <ConfirmDialog
        open={Boolean(deletingLoc)}
        title={`¿Eliminar la ubicación "${deletingLoc?.name ?? ''}"?`}
        description={
          deletingLoc && (entryCountByList.get(deletingLoc.id) ?? 0) > 0
            ? `Esta lista tiene ${entryCountByList.get(deletingLoc.id)} productos pendientes que dejarán de mostrarse en ella. Los productos seguirán guardados en tu catálogo.`
            : 'Se eliminará esta ubicación. Los productos del catálogo no se verán afectados.'
        }
        confirmLabel="Eliminar ubicación"
        onCancel={() => setDeletingLoc(null)}
        onConfirm={async () => {
          if (!deletingLoc) return;
          const id = deletingLoc.id;
          setDeletingLoc(null);
          await deleteList(id);
        }}
      />
    </SettingsSection>
  );
};
