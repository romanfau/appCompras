import React from 'react';
import { CheckSquare, CloudOff, LogIn, ShieldCheck, WifiOff, X } from 'lucide-react';
import { APP_CONFIG, getAccessModeSummary, getAppBranding } from '../config/appConfig';
import { isDevDatabase } from '../firebase/config';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useAppCore } from '../store/useAppCore';

export const LoginView: React.FC = () => {
  const { authBusy, authError, isFirebaseConfigured, signInWithGoogle, clearAuthError } =
    useAppCore();
  const isOnline = useOnlineStatus();
  const { displayName } = getAppBranding(isDevDatabase);
  const accessMode = getAccessModeSummary();

  const subtitle =
    accessMode.mode === 'single'
      ? 'Aplicación privada de acceso exclusivo. Inicia sesión con la cuenta de Google autorizada.'
      : accessMode.mode === 'multi'
        ? 'Aplicación privada de acceso restringido. Inicia sesión con una cuenta de Google autorizada.'
        : 'Inicia sesión con Google para acceder a tus datos sincronizados.';

  const securityNotice =
    accessMode.mode === 'single'
      ? 'Acceso restringido únicamente al propietario en la app y en Firebase.'
      : accessMode.mode === 'multi'
        ? 'Acceso restringido únicamente a las cuentas autorizadas en la app y en Firebase.'
        : 'Tus datos se guardan de forma privada en tu cuenta de Firebase.';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-6 sm:p-7 space-y-5 animate-slide-up">
        {/* Brand */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-13 h-13 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 flex items-center justify-center shadow-inner">
            <CheckSquare className="w-6 h-6 stroke-[2.25]" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 flex items-baseline justify-center gap-2">
              <span
                className={
                  isDevDatabase
                    ? 'bg-amber-100 text-amber-950 border border-amber-200/90 px-2 py-0.5 rounded-md'
                    : ''
                }
              >
                {displayName}
              </span>
              <span className="text-xs font-semibold text-slate-400 tabular-nums">
                v{APP_CONFIG.version}
              </span>
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed">{subtitle}</p>
          </div>
        </div>

        {/* Auth error banner */}
        {authError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start justify-between gap-2.5">
            <span className="leading-relaxed">{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              aria-label="Cerrar error"
              className="p-1 text-rose-500 hover:text-rose-800 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Offline warning on first sign-in */}
        {!isOnline && (
          <div className="rounded-xl bg-amber-50 border border-amber-200/80 p-3 text-xs text-amber-900 flex items-start gap-2.5 leading-relaxed">
            <WifiOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              <strong>Sin conexión a internet.</strong> Necesitas estar conectado para iniciar
              sesión la primera vez. Después podrás usar la app sin cobertura.
            </span>
          </div>
        )}

        {!isFirebaseConfigured ? (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-800 leading-relaxed">
            Firebase no está configurado en esta aplicación. Añade las credenciales de Firebase para
            habilitar el inicio de sesión.
          </div>
        ) : (
          <button
            type="button"
            disabled={authBusy || !isOnline}
            onClick={() => void signInWithGoogle()}
            className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 text-xs sm:text-sm font-bold text-white flex items-center justify-center gap-2 shadow-sm shadow-emerald-600/20 transition-colors active:scale-[0.99] cursor-pointer"
          >
            <LogIn className="w-4 h-4 shrink-0" />
            <span>{authBusy ? 'Conectando...' : 'Iniciar sesión con Google'}</span>
          </button>
        )}

        {/* Offline & security info */}
        <div className="pt-4 border-t border-slate-100 space-y-2.5 text-xs text-slate-500">
          <div className="flex items-start gap-2">
            <CloudOff className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Una vez iniciada la sesión, la app se mantiene abierta incluso sin cobertura y
              sincroniza tus cambios automáticamente al volver a tener internet.
            </p>
          </div>
          <div className="flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <p className="leading-relaxed">{securityNotice}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
