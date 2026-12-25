import React from 'react';
import { Check, Palette, RotateCcw, Smartphone } from 'lucide-react';
import { useAccentTheme } from '../../hooks/useAccentTheme';
import { PWAInstallButton } from '../PWAInstallButton';

/**
 * Reusable Settings subcard: local accent theme picker (live CSS palette +
 * dynamic favicon / PWA icon engine) and PWA home-screen installation guide.
 */
export const AppearanceAndInstallSubcard: React.FC = () => {
  const {
    preset: activeAccentPreset,
    isCustom: isCustomAccent,
    theme: activeAccentTheme,
    presets: accentPresets,
    setPreset: setAccentPreset,
    resetPreset: resetAccentPreset,
  } = useAccentTheme();

  return (
    <div className="p-3 sm:p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <Palette className="w-3.5 h-3.5 text-accent-600 shrink-0" />
            <span>Color de acento</span>
            <span className="font-normal text-slate-500">· {activeAccentTheme.label}</span>
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Personaliza el color, el icono interno y la pestaña del navegador (sincronizado con tu
            cuenta). Para intentar reflejar el nuevo color en el acceso directo del móvil o
            escritorio, desinstala y vuelve a instalar la PWA (sujeto al soporte de cada navegador).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div
            role="radiogroup"
            aria-label="Color de acento"
            className="flex flex-wrap items-center gap-1.5"
          >
            {accentPresets.map((item) => {
              const selected = item.id === activeAccentPreset;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => setAccentPreset(item.id)}
                  style={{ backgroundColor: item.swatch }}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-slate-900 ${
                    selected ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : 'hover:scale-105'
                  }`}
                >
                  {selected && <Check className="w-3.5 h-3.5 text-white stroke-[3]" />}
                </button>
              );
            })}
          </div>

          {isCustomAccent && (
            <button
              type="button"
              onClick={() => resetAccentPreset()}
              title="Volver al color predeterminado de la aplicación"
              className="ml-1 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100/70 px-2 py-1 text-[11px] font-semibold text-slate-600 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restablecer</span>
            </button>
          )}
        </div>
      </div>

      <div className="pt-3 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 text-xs text-slate-600 leading-relaxed">
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <Smartphone className="w-3.5 h-3.5 text-accent-600 shrink-0" />
            <span>Instalar en tu pantalla de inicio (uso sin cobertura)</span>
          </div>
          <div className="space-y-0.5 text-[11px] text-slate-600">
            <p>
              <strong>iOS (Safari):</strong> <em>Compartir</em> →{' '}
              <em>Añadir a pantalla de inicio</em>
            </p>
            <p>
              <strong>Android (Chrome):</strong> Menú <em>⋮</em> → <em>Instalar aplicación</em>
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <PWAInstallButton />
        </div>
      </div>
    </div>
  );
};
