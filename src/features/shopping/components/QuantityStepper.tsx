import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { FIELD_LIMITS } from '../types/shopping';
import { stepQuantity } from '../utils/normalize';

interface QuantityStepperProps {
  id: string;
  value: string;
  onChange: (next: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

/**
 * Compact inline quantity stepper supporting both integers (`− / +`) and free
 * text units (e.g. "500 g", "2 litros").
 */
export const QuantityStepper: React.FC<QuantityStepperProps> = ({
  id,
  value,
  onChange,
  inputRef,
}) => {
  const trimmed = value.trim();
  const isAtMin = trimmed === '' || trimmed === '1';

  return (
    <div className="flex items-center h-9 rounded-lg border border-slate-300 bg-slate-50 focus-within:ring-2 focus-within:ring-accent-500 focus-within:bg-white overflow-hidden transition">
      <button
        type="button"
        disabled={isAtMin}
        onClick={() => onChange(stepQuantity(value, -1))}
        aria-label="Disminuir cantidad"
        className="w-7 sm:w-8 h-full flex items-center justify-center text-slate-600 hover:bg-slate-200/70 disabled:opacity-35 disabled:hover:bg-transparent shrink-0 transition cursor-pointer"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <input
        ref={inputRef}
        id={id}
        type="text"
        maxLength={FIELD_LIMITS.QUANTITY_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="1"
        className="w-full min-w-0 h-full px-0.5 text-center text-xs sm:text-sm font-semibold bg-transparent text-slate-900 focus:outline-none"
      />
      <button
        type="button"
        onClick={() => onChange(stepQuantity(value, 1))}
        aria-label="Aumentar cantidad"
        className="w-7 sm:w-8 h-full flex items-center justify-center text-slate-600 hover:bg-slate-200/70 shrink-0 transition cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
