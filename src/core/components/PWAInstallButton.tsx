import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'subtle';
  fullWidth?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'primary',
  fullWidth = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEscapeKey(showIOSGuide, () => setShowIOSGuide(false));

  if (isInstalled) return null;

  const baseClass =
    variant === 'primary'
      ? 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-xs'
      : 'bg-slate-100 text-slate-800 hover:bg-slate-200 border border-slate-200';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${baseClass} ${
          fullWidth ? 'w-full' : ''
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Instalar aplicación</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${baseClass} ${
            fullWidth ? 'w-full' : ''
          }`}
        >
          <Share className="w-3.5 h-3.5 shrink-0" />
          <span>Instalar en iPhone / iPad</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="bg-white w-full max-w-sm rounded-2xl border border-slate-200 shadow-2xl overflow-hidden animate-slide-up"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
                  <h3 className="text-sm font-bold">Instalar {APP_CONFIG.appName} en iOS</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar"
                  className="text-slate-400 hover:text-white p-1 rounded-lg transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-4">
                <ol className="space-y-2 text-xs sm:text-sm text-slate-600 list-decimal list-inside leading-relaxed">
                  <li>
                    Pulsa el botón <strong>Compartir</strong> en la barra inferior de Safari.
                  </li>
                  <li>
                    Desliza hacia abajo y elige <strong>Añadir a pantalla de inicio</strong>.
                  </li>
                  <li>
                    Pulsa <strong>Añadir</strong> para abrir {APP_CONFIG.appName} como app nativa y
                    usarla sin cobertura.
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs transition cursor-pointer"
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
