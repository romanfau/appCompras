import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useAppCore } from '../store/useAppCore';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useAppCore();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed left-3 right-3 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] sm:bottom-5 sm:left-auto sm:right-5 sm:w-[360px] z-50 flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map((toast) => {
        const bgClass =
          toast.tone === 'warning'
            ? 'bg-amber-950 text-amber-50 border-amber-800/70'
            : toast.tone === 'error'
              ? 'bg-rose-950 text-rose-50 border-rose-800/70'
              : 'bg-slate-900 text-slate-50 border-slate-700';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm shadow-lg ${bgClass}`}
          >
            <span className="leading-snug flex-1">{toast.message}</span>
            <div className="flex items-center gap-1 shrink-0">
              {toast.onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onUndo?.();
                    dismissToast(toast.id);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent-500/20 hover:bg-accent-500/30 text-accent-300 px-2.5 py-1 text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {toast.undoLabel ?? 'Deshacer'}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Cerrar aviso"
                className="p-1 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
