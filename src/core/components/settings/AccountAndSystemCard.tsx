import React, { useEffect, useState } from 'react';
import { Check, LogOut, Palette, RefreshCw, RotateCcw, Smartphone, Wifi, WifiOff, X } from 'lucide-react';
import { APP_CONFIG, getAccessModeSummary, getAppBranding } from '../../config/appConfig';
import {
  firebaseProjectId,
  firestoreDatabaseId,
  isDevDatabase,
  offlinePersistenceEnabled,
} from '../../firebase/config';
import { useAccentTheme } from '../../hooks/useAccentTheme';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { usePWAUpdate } from '../../hooks/usePWAUpdate';
import { useAppCore } from '../../store/useAppCore';
import { getDisplayAppUrl, rememberActiveAppUrl } from '../../utils/appUrl';
import { ConfirmDialog } from '../ConfirmDialog';
import { PWAInstallButton } from '../PWAInstallButton';

interface AccountAndSystemCardProps {
  /** Optional 1-based section number (defaults to 1). */
  sectionNumber?: number;
  /** Optional list of domain Firestore collection names to display in the system strip. */
  collections?: readonly string[];
}

/**
 * Reusable template card: Account identity, app name/version/description,
 * network/PWA/IndexedDB status, new-version update trigger, active URL
 * (persisted for offline), Firebase project & DB separation details,
 * multi-user allowlist display, accent color selector, and PWA install.
 */
export const AccountAndSystemCard: React.FC<AccountAndSystemCardProps> = ({
  sectionNumber = 1,
  collections = [],
}) => {
  const { user, authBusy, authError, hasPendingWrites, signOut, clearAuthError, pushToast } =
    useAppCore();
  const isOnline = useOnlineStatus();
  const { isInstalled, swStatus } = usePWAInstall();
  const { updateAvailable, availableVersion, checking, updating, applyUpdate, checkForUpdate } =
    usePWAUpdate();
  const {
    preset: activeAccentPreset,
    isCustom: isCustomAccent,
    theme: activeAccentTheme,
    presets: accentPresets,
    setPreset: setAccentPreset,
    resetPreset: resetAccentPreset,
  } = useAccentTheme();
  const [confirmOfflineSignOut, setConfirmOfflineSignOut] = useState(false);

  // Keep last active online URL saved cleanly inside an effect (never during render)
  useEffect(() => {
    if (isOnline) {
      rememberActiveAppUrl();
    }
  }, [isOnline]);

  const currentAppUrl = getDisplayAppUrl(isOnline);
  const accessMode = getAccessModeSummary();
  const { displayName } = getAppBranding(isDevDatabase);

  const userInitials = (user?.displayName || user?.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  const handleManualUpdateCheck = async () => {
    const result = await checkForUpdate();
    if (result === 'update-available') {
      pushToast({
        message: 'Nueva versión lista. Pulsa "Actualizar ahora" para aplicarla.',
        tone: 'success',
      });
    } else if (result === 'offline') {
      pushToast({
        message: 'Conéctate a internet para comprobar si hay una nueva versión.',
        tone: 'warning',
      });
    } else {
      pushToast({
        message: `Ya tienes la última versión (v${APP_CONFIG.version}).`,
        tone: 'neutral',
      });
    }
  };

  return (
    <section aria-labelledby="settings-auth-heading" className="space-y-2.5">
      <div>
        <h2 id="settings-auth-heading" className="text-sm sm:text-base font-bold text-slate-900">
          {sectionNumber}. Cuenta, Sincronización y Aplicación
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Acceso con Google, estado de la PWA y detalles del proyecto Firebase.
        </p>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        {/* Account Row */}
        <div className="p-4 space-y-3.5">
          {authError && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 flex items-start justify-between gap-2.5">
              <span>{authError}</span>
              <button
                type="button"
                onClick={clearAuthError}
                aria-label="Cerrar error"
                className="p-1 text-rose-500 hover:text-rose-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName ?? 'Usuario'}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-slate-900 text-accent-400 font-bold text-sm flex items-center justify-center shrink-0">
                  {userInitials}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {user?.displayName || 'Cuenta de Google'}
                </p>
                <p className="text-xs text-slate-500 truncate">{user?.email}</p>
              </div>
            </div>

            <div className="shrink-0">
              <button
                type="button"
                disabled={authBusy}
                onClick={() => {
                  if (!isOnline || hasPendingWrites) {
                    setConfirmOfflineSignOut(true);
                  } else {
                    void signOut();
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto rounded-lg border border-slate-200 bg-white hover:border-rose-300 hover:text-rose-600 hover:bg-rose-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </div>
        </div>

        {/* App Identity: Name, Version, Manifest Description & Update Trigger */}
        <div className="px-4 py-3.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-900">
                {displayName}
              </span>
              <span className="font-display text-xs font-bold text-accent-700 tabular-nums">
                v{APP_CONFIG.version}
              </span>
              <span aria-hidden="true" className="text-slate-300 text-xs select-none">
                ·
              </span>
              <span className="text-[11px] text-slate-500">
                {isDevDatabase ? 'Entorno de desarrollo' : 'Entorno de producción'}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {APP_CONFIG.manifestDescription}
            </p>
          </div>

          <div className="shrink-0">
            {updateAvailable ? (
              <button
                type="button"
                disabled={updating}
                onClick={() => void applyUpdate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${updating ? 'animate-spin' : ''}`} />
                <span>
                  {updating
                    ? 'Actualizando...'
                    : availableVersion
                      ? `Actualizar a v${availableVersion}`
                      : 'Actualizar ahora'}
                </span>
              </button>
            ) : (
              isOnline && (
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void handleManualUpdateCheck()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:text-slate-400 px-3 py-1.5 text-xs font-semibold text-accent-700 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                  <span>{checking ? 'Comprobando...' : 'Buscar actualización'}</span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Connectivity & Runtime Display Strip */}
        <dl className="px-4 py-3.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-x-5 gap-y-3.5">

          <div>
            <dt className="text-[11px] text-slate-500">Estado de red</dt>
            <dd className="mt-0.5 text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
              {isOnline ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>En línea</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>Sin conexión</span>
                </>
              )}
            </dd>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isOnline
                ? hasPendingWrites
                  ? 'Sincronizando cambios...'
                  : 'Todo sincronizado'
                : 'Cambios en cola local'}
            </p>
          </div>

          <div>
            <dt className="text-[11px] text-slate-500">Modo de ejecución</dt>
            <dd className="mt-0.5 text-sm font-bold text-slate-900">
              {isInstalled ? 'PWA instalada' : 'Navegador web'}
            </dd>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {swStatus === 'active'
                ? 'Caché offline activa'
                : swStatus === 'registering'
                  ? 'Preparando caché offline...'
                  : 'Sin Service Worker'}
            </p>
          </div>

          <div>
            <dt className="text-[11px] text-slate-500">Persistencia offline</dt>
            <dd className="mt-0.5 text-sm font-bold text-slate-900">
              {offlinePersistenceEnabled ? 'IndexedDB activa' : 'Estándar'}
            </dd>
            <p className="text-[11px] text-slate-500 mt-0.5">Firebase Firestore local</p>
          </div>
        </dl>

        {/* App URL & Firebase Infrastructure Display Grid */}
        <dl className="px-4 py-3.5 border-t border-slate-100 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-3 gap-x-5 gap-y-3.5">
          <div className="sm:col-span-3 pb-2.5 border-b border-slate-200/70">
            <dt className="text-[11px] text-slate-500">URL de la aplicación</dt>
            <dd className="mt-0.5 font-mono text-xs sm:text-sm font-semibold text-slate-900 break-all">
              {currentAppUrl}
            </dd>
            {!isOnline && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Última URL utilizada (sin conexión)
              </p>
            )}
          </div>

          <div>
            <dt className="text-[11px] text-slate-500">Proyecto Firebase</dt>
            <dd className="mt-0.5 font-mono text-xs sm:text-sm font-semibold text-slate-900 break-all">
              {firebaseProjectId}
            </dd>
          </div>

          <div>
            <dt className="text-[11px] text-slate-500">Base de datos</dt>
            <dd className="mt-0.5 font-mono text-xs sm:text-sm font-semibold text-slate-900">
              {firestoreDatabaseId}
            </dd>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isDevDatabase ? 'Desarrollo / pruebas' : 'Producción'}
            </p>
          </div>

          <div>
            <dt className="text-[11px] text-slate-500">Aislamiento y seguridad</dt>
            <dd className="mt-0.5 text-xs sm:text-sm font-bold text-slate-900">
              {accessMode.title}
            </dd>
            <p className="text-[11px] text-slate-500 mt-0.5 break-all">{accessMode.detail}</p>
          </div>

          {collections.length > 0 && (
            <div className="sm:col-span-3 pt-2.5 border-t border-slate-200/70">
              <dt className="text-[11px] text-slate-500">
                Colecciones Firestore ({collections.length})
              </dt>
              <dd className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs font-medium text-slate-700">
                {collections.map((colName, idx) => (
                  <React.Fragment key={colName}>
                    {idx > 0 && (
                      <span aria-hidden="true" className="text-slate-300 select-none">
                        ·
                      </span>
                    )}
                    <span>{colName}</span>
                  </React.Fragment>
                ))}
              </dd>
            </div>
          )}
        </dl>

        {/* Accent Color Selector (parameterized via app.identity.json + local override) */}
        <div className="px-4 py-3.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Palette className="w-3.5 h-3.5 text-accent-600 shrink-0" />
              <span>Color de acento</span>
              <span className="font-normal text-slate-500">· {activeAccentTheme.label}</span>
            </div>
            <p className="text-[11px] text-slate-500">
              Personaliza el color principal en este dispositivo (por defecto desde{' '}
              <span className="font-mono">app.identity.json</span>).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div role="radiogroup" aria-label="Color de acento" className="flex flex-wrap items-center gap-1.5">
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
                className="ml-1 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-600 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restablecer</span>
              </button>
            )}
          </div>
        </div>

        {/* PWA Install & Home Screen Guidance */}
        <div className="px-4 py-3.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-xs text-slate-600 leading-relaxed">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Smartphone className="w-3.5 h-3.5 text-accent-600 shrink-0" />
              <span>Instalar en tu pantalla de inicio (uso sin cobertura)</span>
            </div>
            <p>
              <strong>iOS (Safari):</strong> <em>Compartir</em> →{' '}
              <em>Añadir a pantalla de inicio</em>
              <span aria-hidden="true" className="mx-1.5 text-slate-300">
                ·
              </span>
              <strong>Android (Chrome):</strong> Menú <em>⋮</em> → <em>Instalar aplicación</em>
            </p>
          </div>
          <div className="shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOfflineSignOut}
        title="¿Cerrar sesión ahora?"
        description={
          !isOnline
            ? 'Ahora mismo estás sin conexión. Si cierras sesión necesitarás conexión a internet para volver a iniciar sesión y entrar en tus datos.'
            : 'Hay cambios pendientes de sincronizarse con Firebase. Espera unos segundos o confirma si quieres cerrar sesión igualmente.'
        }
        confirmLabel="Cerrar sesión"
        onCancel={() => setConfirmOfflineSignOut(false)}
        onConfirm={async () => {
          setConfirmOfflineSignOut(false);
          await signOut();
        }}
      />
    </section>
  );
};
