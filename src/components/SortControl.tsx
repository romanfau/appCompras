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
}: SortControlProps<T>) {
  const options: Array<{
    key: HistorySortMode;
    label: string;
    title: string;
    icon: React.ReactNode;
  }> = [
    ...(includeLastChecked
      ? [
          {
            key: 'lastCheckedAt' as const,
            label: 'Tachado',
            title: 'Ordenar por último tachado',
            icon: <History className="w-3 h-3 shrink-0" />,
          },
        ]
      : []),
    {
      key: 'updatedAt',
      label: 'Recientes',
      title: 'Ordenar por última modificación',
      icon: <Clock className="w-3 h-3 shrink-0" />,
    },
    {
      key: 'alpha',
      label: 'A–Z',
      title: 'Ordenar alfabéticamente (A–Z)',
      icon: <ArrowDownAZ className="w-3 h-3 shrink-0" />,
    },
  ];

  return (
    <div
      role="group"
      aria-label="Ordenar elementos"
      className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/90 shrink-0"
    >
      {options.map((opt) => {
        const active = value === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            title={opt.title}
            aria-pressed={active}
            onClick={() => onChange(opt.key as T)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] whitespace-nowrap transition-all cursor-pointer ${
              active
                ? 'bg-white text-slate-900 font-bold shadow-2xs'
                : 'text-slate-500 hover:text-slate-800 font-medium'
            }`}
          >
            <span className={active ? 'text-emerald-600' : 'text-slate-400'}>{opt.icon}</span>
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
