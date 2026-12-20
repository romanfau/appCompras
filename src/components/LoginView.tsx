import React from 'react';
import { CheckSquare, CloudOff, LogIn, ShieldCheck, WifiOff, X } from 'lucide-react';
import { useShoppingStore } from '../store/useShoppingStore';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { AUTHORIZED_EMAILS, isDevDatabase } from '../firebase/config';
import { APP_VERSION } from '../types/shopping';

export const LoginView: React.FC = () => {
  const { authBusy, authError, isFirebaseConfigured, signInWithGoogle, clearAuthError } =
    useShoppingStore();
  const isOnline = useOnlineStatus();

  return (
    <div className="min-h-screen bg-[#F7F8F7] text-[#141816] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white border border-zinc-200/80 shadow-sm p-7 sm:p-8 space-y-6">
        {/* Brand */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-emerald-700 text-white flex items-center justify-center shadow-sm">
            <CheckSquare className="w-7 h-7 stroke-[2.25]" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-zinc-900 flex items-baseline justify-center gap-2">
              <span className={isDevDatabase ? 'bg-yellow-300 px-2 py-0.5 rounded-md' : ''}>
                {isDevDatabase ? 'appCompras-dev' : 'appCompras'}
              </span>
              <span className="text-xs font-semibold text-zinc-400 tabular-nums">
                v{APP_VERSION}
              </span>
            </h1>
            <p className="mt-1.5 text-sm text-zinc-500 leading-relaxed">
              {AUTHORIZED_EMAILS.length > 0
                ? 'Aplicación privada de acceso exclusivo. Inicia sesión con la cuenta de Google autorizada.'
                : 'Inicia sesión con Google para acceder a tus listas de la compra sincronizadas.'}
            </p>
          </div>
        </div>

        {/* Auth error banner */}
        {authError && (
          <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 text-sm text-red-800 flex items-start justify-between gap-3">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Cerrar error"
              className="p-1 text-red-500 hover:text-red-800 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Offline warning on first sign-in */}
        {!isOnline && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 flex items-start gap-2.5 leading-relaxed">
            <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              <strong>Sin conexión a internet.</strong> Necesitas estar conectado para iniciar
              sesión la primera vez. Después podrás usar la app sin cobertura.
            </span>
          </div>
        )}

        {!isFirebaseConfigured ? (
          <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs text-red-800 leading-relaxed">
            Firebase no está configurado en esta aplicación. Añade las credenciales de Firebase para
            habilitar el inicio de sesión.
          </div>
        ) : (
          <button
            type="button"
            disabled={authBusy || !isOnline}
            onClick={() => void signInWithGoogle()}
            className="w-full min-h-[48px] rounded-2xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-zinc-200 disabled:text-zinc-500 px-5 py-3 text-sm font-semibold text-white flex items-center justify-center gap-2.5 shadow-xs transition-colors active:scale-[0.99]"
          >
            <LogIn className="w-4 h-4 shrink-0" />
            <span>{authBusy ? 'Conectando...' : 'Iniciar sesión con Google'}</span>
          </button>
        )}

        {/* Offline capability info */}
        <div className="pt-4 border-t border-zinc-100 space-y-2.5 text-xs text-zinc-500">
          <div className="flex items-start gap-2.5">
            <CloudOff className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Una vez iniciada la sesión, la app se mantiene abierta incluso sin cobertura y
              sincroniza tus cambios automáticamente al volver a tener internet.
            </p>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {AUTHORIZED_EMAILS.length > 0
                ? 'Acceso restringido únicamente al propietario en la app y en Firebase.'
                : 'Tus listas y productos se guardan de forma privada en tu cuenta de Firebase.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
