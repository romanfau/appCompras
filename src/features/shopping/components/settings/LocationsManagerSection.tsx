import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Store, Trash2 } from 'lucide-react';
import { useEscapeKey } from '../../../../core/hooks/useEscapeKey';
import {
  FIELD_LIMITS,
  LOCATION_COLORS,
  pickNextLocationColor,
} from '../../types/shopping';
import { useShoppingStore } from '../../store/useShoppingStore';
import { LocationColorPicker } from '../LocationColorPicker';

interface LocationInlineFormProps {
  name: string;
  color: string;
  placeholder?: string;
  showTones: boolean;
  colorAriaLabel: string;
  onNameChange: (next: string) => void;
  onColorChange: (next: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

const LocationInlineForm: React.FC<LocationInlineFormProps> = ({
  name,
  color,
  placeholder,
  showTones,
  colorAriaLabel,
  onNameChange,
  onColorChange,
  onSubmit,
  onCancel,
}) => (
  <form onSubmit={onSubmit} className="space-y-2.5">
    <div className="flex flex-col sm:flex-row gap-2">
      <input
        type="text"
        autoFocus
        maxLength={FIELD_LIMITS.LIST_NAME_MAX}
        value={name}
        onChange={(e) => onNameChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
        }}
        placeholder={placeholder}
        className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-accent-500 focus:outline-none"
      />
      <div className="flex items-center gap-1.5">
        <button
          type="submit"
          disabled={!name.trim()}
          className="inline-flex items-center gap-1 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:bg-slate-200 disabled:text-slate-400 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          Guardar
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
        >
          Cancelar
        </button>
      </div>
    </div>
    <LocationColorPicker
      value={color}
      onChange={onColorChange}
      showTones={showTones}
      ariaLabel={colorAriaLabel}
    />
  </form>
);

export const LocationsManagerSection: React.FC = () => {
  const { lists, entries, createList, updateList, reorderList, deleteList } = useShoppingStore();

  const [isCreating, setIsCreating] = useState(false);
  const [newLocName, setNewLocName] = useState('');
  const [newLocColor, setNewLocColor] = useState(LOCATION_COLORS[0].hex);
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [editLocName, setEditLocName] = useState('');
  const [editLocColor, setEditLocColor] = useState(LOCATION_COLORS[0].hex);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEscapeKey(Boolean(confirmDeleteId), () => setConfirmDeleteId(null));

  const entryCountByList = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      map.set(e.listId, (map.get(e.listId) ?? 0) + 1);
    }
    return map;
  }, [entries]);

  const handleStartCreate = () => {
    setEditingLocId(null);
    setConfirmDeleteId(null);
    setNewLocName('');
    setNewLocColor(pickNextLocationColor(lists.map((l) => l.color)));
    setIsCreating(true);
  };

  const handleCancelCreate = () => {
    setIsCreating(false);
    setNewLocName('');
  };

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLocName.trim()) return;
    const created = await createList(newLocName, newLocColor);
    if (created) {
      setIsCreating(false);
      setNewLocName('');
    }
  };

  return (
    <div
      aria-labelledby="settings-locations-heading"
      className="p-3 sm:p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Store className="w-3.5 h-3.5 text-accent-600 shrink-0" />
          <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
            <h3
              id="settings-locations-heading"
              className="text-xs font-bold text-slate-700 uppercase tracking-wider"
            >
              Ubicaciones (Listas)
            </h3>
            <span className="text-[11px] font-medium text-slate-500 tabular-nums">
              {lists.length} {lists.length === 1 ? 'ubicación' : 'ubicaciones'}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={isCreating}
          onClick={handleStartCreate}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:bg-slate-200 disabled:text-slate-400 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nueva ubicación</span>
        </button>
      </div>

      {lists.length > 0 || isCreating ? (
        <ul className="rounded-xl bg-white border border-slate-200 shadow-2xs divide-y divide-slate-100 overflow-hidden">
          {lists.map((loc, idx) => {
            const count = entryCountByList.get(loc.id) ?? 0;
            const isEditing = editingLocId === loc.id;
            const isConfirmingDelete = confirmDeleteId === loc.id;

            return (
              <li
                key={loc.id}
                style={{ borderLeft: `5px solid ${isEditing ? editLocColor : loc.color}` }}
                className={`first:rounded-t-xl last:rounded-b-xl px-3.5 py-2.5 transition-colors ${
                  isConfirmingDelete ? 'bg-rose-50/70' : 'bg-white'
                }`}
              >
                {isEditing ? (
                  <LocationInlineForm
                    name={editLocName}
                    color={editLocColor}
                    showTones={lists.length > LOCATION_COLORS.length}
                    colorAriaLabel={`Color de ${loc.name}`}
                    onNameChange={setEditLocName}
                    onColorChange={setEditLocColor}
                    onCancel={() => setEditingLocId(null)}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const ok = await updateList(loc.id, {
                        name: editLocName,
                        color: editLocColor,
                      });
                      if (ok) setEditingLocId(null);
                    }}
                  />
                ) : isConfirmingDelete ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-rose-900">
                        ¿Eliminar «{loc.name}»?
                      </p>
                      <p className="text-[11px] text-rose-700/90 leading-snug">
                        {count > 0
                          ? `Quitará ${count} ${count === 1 ? 'pendiente' : 'pendientes'} de esta lista (el catálogo se conserva).`
                          : 'Los productos del catálogo se conservarán.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          setConfirmDeleteId(null);
                          await deleteList(loc.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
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
                          setIsCreating(false);
                          setConfirmDeleteId(null);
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
                        onClick={() => {
                          setIsCreating(false);
                          setEditingLocId(null);
                          setConfirmDeleteId(loc.id);
                        }}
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

          {isCreating && (
            <li
              style={{ borderLeft: `5px solid ${newLocColor}` }}
              className="bg-white first:rounded-t-xl last:rounded-b-xl px-3.5 py-2.5"
            >
              <LocationInlineForm
                name={newLocName}
                color={newLocColor}
                placeholder="Nombre (ej. Frutería, Mercadona, Farmacia...)"
                showTones={lists.length >= LOCATION_COLORS.length}
                colorAriaLabel="Color de nueva ubicación"
                onNameChange={setNewLocName}
                onColorChange={setNewLocColor}
                onCancel={handleCancelCreate}
                onSubmit={handleCreateLocation}
              />
            </li>
          )}
        </ul>
      ) : (
        <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-4 text-center text-xs text-slate-500">
          Todavía no tienes ubicaciones. Pulsa «+ Nueva ubicación» para crear la primera.
        </div>
      )}
    </div>
  );
};
