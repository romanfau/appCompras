import React from 'react';
import { Check } from 'lucide-react';
import type { ShoppingList } from '../types/shopping';

interface LocationChipsSelectorProps {
  lists: readonly ShoppingList[];
  selectedListIds: readonly string[];
  onToggle: (listId: string) => void;
}

/**
 * Shared horizontally scrollable multi-select location chips bar (`UBIC.`)
 * used identically in both AddProductSheet and EditEntryModal.
 */
export const LocationChipsSelector: React.FC<LocationChipsSelectorProps> = ({
  lists,
  selectedListIds,
  onToggle,
}) => (
  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1">
    <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider shrink-0">
      UBIC.
    </span>
    {lists.length === 0 ? (
      <span className="text-xs text-slate-500 whitespace-nowrap">Sin ubicaciones</span>
    ) : (
      lists.map((loc) => {
        const selected = selectedListIds.includes(loc.id);
        return (
          <button
            key={loc.id}
            type="button"
            onClick={() => onToggle(loc.id)}
            aria-pressed={selected}
            style={
              selected
                ? { backgroundColor: loc.color, color: '#ffffff', borderColor: loc.color }
                : {
                    backgroundColor: `${loc.color}14`,
                    color: loc.color,
                    borderColor: `${loc.color}3D`,
                  }
            }
            className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
              selected ? 'shadow-2xs' : 'hover:brightness-95'
            }`}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: selected ? '#ffffff' : loc.color }}
            />
            <span>{loc.name}</span>
            {selected && <Check className="w-3 h-3 text-white" />}
          </button>
        );
      })
    )}
  </div>
);
