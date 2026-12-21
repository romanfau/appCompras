import React from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { usePWAUpdate } from '../hooks/usePWAUpdate';

/**
 * Non-intrusive top banner shown when the PWA Service Worker has downloaded a
 * newer deployed version and is waiting for the user to activate it.
 */
export const UpdateAvailableBanner: React.FC = () => {
  const { updateAvailable, availableVersion, dismissed, updating, applyUpdate, dismissUpdate } =
    usePWAUpdate();

  if (!updateAvailable || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-accent-50 border-b border-accent-200/90 px-4 py-2 text-xs text-accent-950"
    >
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-center gap-2.5">
        <div className="inline-flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-accent-600 shrink-0" />
          <span>
            <strong>
              Nueva versión disponible
              {availableVersion ? ` (v${availableVersion})` : ''}
            </strong>{' '}
            — recarga para aplicar la actualización.
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={updating}
            onClick={() => void applyUpdate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:opacity-60 px-2.5 py-1 text-xs font-bold text-white shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${updating ? 'animate-spin' : ''}`} />
            <span>{updating ? 'Actualizando...' : 'Actualizar ahora'}</span>
          </button>
          <button
            type="button"
            onClick={dismissUpdate}
            aria-label="Ocultar aviso de actualización"
            className="p-1 rounded-lg text-accent-700 hover:text-accent-950 hover:bg-accent-100 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
