import React from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useShoppingStore } from '../store/useShoppingStore';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useShoppingStore();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed left-4 right-4 bottom-20 lg:bottom-6 lg:left-auto lg:right-6 lg:w-[380px] z-50 flex flex-col gap-2 pointer-events-none"
    >
      {toasts.map((toast) => {
        const bgClass =
          toast.tone === 'warning'
            ? 'bg-amber-950 text-amber-50 border-amber-800/60'
            : toast.tone === 'error'
              ? 'bg-red-950 text-red-50 border-red-800/60'
              : 'bg-zinc-900 text-zinc-50 border-zinc-800';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${bgClass}`}
          >
            <span className="leading-snug flex-1">{toast.message}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {toast.onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onUndo?.();
                    dismissToast(toast.id);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors min-h-[34px]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {toast.undoLabel ?? 'Deshacer'}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Cerrar aviso"
                className="p-1.5 text-zinc-400 hover:text-white rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
