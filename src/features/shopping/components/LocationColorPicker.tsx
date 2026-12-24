import React from 'react';
import { Check } from 'lucide-react';
import {
  ACCENT_THEMES,
  findAccentPresetByHex,
  getAccentToneVariants,
} from '../../../core/theme/accentThemes';
import { LOCATION_COLORS } from '../types/shopping';

interface LocationColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  /** Show the 3-tone selector for differentiating >8 locations. */
  showTones?: boolean;
  ariaLabel?: string;
}

export const LocationColorPicker: React.FC<LocationColorPickerProps> = ({
  value,
  onChange,
  showTones = false,
  ariaLabel = 'Color de ubicación',
}) => {
  const normalizedValue = value.trim().toLowerCase();
  const activePresetId = findAccentPresetByHex(value);
  const activeTheme = activePresetId ? ACCENT_THEMES[activePresetId] : null;
  const activeTones = activePresetId ? getAccentToneVariants(activePresetId) : [];

  const isNonBaseTone =
    activeTheme !== null && activeTheme.swatch.toLowerCase() !== normalizedValue;
  const shouldShowTones = Boolean(activeTheme && (showTones || isNonBaseTone));

  return (
    <div className="space-y-2">
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        className="flex flex-wrap items-center gap-1.5"
      >
        {LOCATION_COLORS.map((c) => {
          const isFamilyActive = activePresetId === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={isFamilyActive}
              onClick={() => onChange(c.hex)}
              title={c.label}
              aria-label={c.label}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-slate-900 ${
                isFamilyActive
                  ? 'ring-2 ring-offset-2 ring-slate-900 scale-105'
                  : 'hover:scale-105'
              }`}
              style={{ backgroundColor: c.hex }}
            >
              {isFamilyActive && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
            </button>
          );
        })}
      </div>

      {shouldShowTones && activeTheme && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[11px] font-medium text-slate-500">
            Tono ({activeTheme.label}):
          </span>
          <div
            role="radiogroup"
            aria-label={`Tono de ${activeTheme.label}`}
            className="flex flex-wrap items-center gap-1.5"
          >
            {activeTones.map((tone) => {
              const selected = tone.hex.toLowerCase() === normalizedValue;
              return (
                <button
                  key={tone.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange(tone.hex)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      selected ? 'ring-1 ring-white/80' : ''
                    }`}
                    style={{ backgroundColor: tone.hex }}
                  />
                  <span>{tone.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
