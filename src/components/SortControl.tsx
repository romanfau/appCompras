import React from 'react';
import { ArrowDownAZ, Clock, History } from 'lucide-react';
import type { HistorySortMode, SortMode } from '../types/shopping';

interface SortControlProps<T extends SortMode | HistorySortMode> {
  value: T;
  onChange: (next: T) => void;
  includeLastChecked?: boolean;
  compact?: boolean;
}

export function SortControl<T extends SortMode | HistorySortMode>({
  value,
  onChange,
  includeLastChecked = false,
  compact = false,
}: SortControlProps<T>) {
  const options: Array<{ key: HistorySortMode; label: string; shortLabel: string; icon: React.ReactNode }> = [
    ...(includeLastChecked
      ? [
          {
            key: 'lastCheckedAt' as const,
            label: 'Último tachado',
            shortLabel: 'Tachado',
            icon: <History className="w-3.5 h-3.5 shrink-0" />,
          },
        ]
      : []),
    {
      key: 'updatedAt',
      label: 'Última modificación',
      shortLabel: 'Recientes',
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      key: 'alpha',
      label: 'Alfabético (A–Z)',
      shortLabel: 'A–Z',
      icon: <ArrowDownAZ className="w-3.5 h-3.5 shrink-0" />,
    },
  ];

  return (
    <div
      role="group"
      aria-label="Ordenar elementos"
      className="inline-flex items-center gap-0.5 rounded-xl bg-zinc-100 p-1 border border-zinc-200/70"
    >
      {options.map((opt) => {
        const active = value === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            onClick={() => onChange(opt.key as T)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-all min-h-[34px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
              active
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            {opt.icon}
            <span>{compact ? opt.shortLabel : opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
