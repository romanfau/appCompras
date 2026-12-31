import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  LogOut,
  RefreshCw,
  Server,
  UserCircle2,
  X,
} from 'lucide-react';
import { APP_CONFIG, getAccessModeSummary, getAppBranding } from '../../config/appConfig';
import {
  firebaseProjectId,
  firestoreDatabaseId,
  isDevDatabase,
  offlinePersistenceEnabled,
} from '../../firebase/config';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { usePWAUpdate } from '../../hooks/usePWAUpdate';
import { useAppCore } from '../../store/useAppCore';
import { getDisplayAppUrl, rememberActiveAppUrl } from '../../utils/appUrl';
import { copyTextToClipboard } from '../../utils/clipboard';
import { ConfirmDialog } from '../ConfirmDialog';
import { AppearanceAndInstallSubcard } from './AppearanceAndInstallSubcard';
import { SettingsSection } from './SettingsSection';

export interface OfflineQueueStatusConfig {
  pendingCount: number;
  isSyncing: boolean;
  onSyncNow: () => Promise<void> | void;
}

interface AccountAndSystemCardProps {
  /** Optional list of domain Firestore collection names to display in the system subcard. */
  collections?: readonly string[];
  /** Optional LWW offline queue status & manual sync trigger subcard. */
  offlineQueue?: OfflineQueueStatusConfig;
}

/**
 * Reusable template card: Account identity, app name/version/description,
 * network/PWA/IndexedDB status, LWW offline queue status, new-version update
 * trigger, active URL (persisted for offline), Firebase project & DB separation
 * details, multi-user allowlist display, accent color selector, and PWA install guide.
 */
export const AccountAndSystemCard: React.FC<AccountAndSystemCardProps> = ({
  collections = [],
  offlineQueue,
}) => {
  const { user, authBusy, authError, hasPendingWrites, signOut, clearAuthError, pushToast } =
    useAppCore();
  const isOnline = useOnlineStatus();
  const { isInstalled, swStatus } = usePWAInstall();
  const { updateAvailable, availableVersion, checking, updating, applyUpdate, checkForUpdate } =
    usePWAUpdate();
  const [confirmOfflineSignOut, setConfirmOfflineSignOut] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const copyResetTimerRef = useRef<number | null>(null);

  // Keep last active online URL saved cleanly inside an effect (never during render)
  useEffect(() => {
    if (isOnline) {
      rememberActiveAppUrl();
    }
  }, [isOnline]);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const currentAppUrl = getDisplayAppUrl(isOnline);
  const accessMode = getAccessModeSummary();
  const { displayName } = getAppBranding(isDevDatabase);

  const handleCopyAppUrl = async () => {
    const copied = await copyTextToClipboard(currentAppUrl);
    if (copied) {
      setCopiedUrl(true);
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = window.setTimeout(() => {
        copyResetTimerRef.current = null;
        setCopiedUrl(false);
      }, 2000);
      pushToast({ message: 'URL copiada al portapapeles.', tone: 'success' });
    } else {
      pushToast({ message: 'No se pudo copiar la URL automáticamente.', tone: 'warning' });
    }
  };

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
    <SettingsSection
      id="settings-auth-heading"
      icon={<UserCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-accent-600 shrink-0" />}
      title="Cuenta, Aplicación y Apariencia"
      subtitle="Acceso con Google, estado de sincronización, entorno Firebase y personalización."
    >
      {/* Subcard 1: Google Account + App Identity & Update */}
      <div className="p-3 sm:p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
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
                className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0 bg-white"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-slate-900 text-accent-400 font-bold text-sm flex items-center justify-center shrink-0">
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
              className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto rounded-lg border border-slate-200 bg-white hover:border-rose-300 hover:text-rose-600 hover:bg-rose-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-display text-sm font-bold tracking-tight text-slate-900">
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100/70 disabled:text-slate-400 px-3 py-1.5 text-xs font-semibold text-accent-700 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                  <span>{checking ? 'Comprobando...' : 'Buscar actualización'}</span>
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Subcard 2: Runtime Status & Firebase Infrastructure */}
      <div className="p-3 sm:p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
          <Server className="w-3.5 h-3.5 text-accent-600 shrink-0" />
          <span>Estado y entorno Firebase</span>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-5 gap-y-3">
          <div>
            <dt className="text-[11px] text-slate-500">Estado de red</dt>
            <dd className="mt-0.5 text-xs sm:text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
              {isOnline ? (
                <>
                  <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>En línea</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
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
            <dd className="mt-0.5 text-xs sm:text-sm font-bold text-slate-900">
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
            <dd className="mt-0.5 text-xs sm:text-sm font-bold text-slate-900">
              {offlinePersistenceEnabled ? 'IndexedDB activa' : 'Estándar'}
            </dd>
            <p className="text-[11px] text-slate-500 mt-0.5">Firebase Firestore local</p>
          </div>
        </dl>

        <dl className="pt-3 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-x-5 gap-y-3">
          <div className="sm:col-span-3">
            <dt className="text-[11px] text-slate-500">URL de la aplicación</dt>
            <dd className="mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span className="font-mono text-xs font-semibold text-slate-900 break-all">
                {currentAppUrl}
              </span>
              <button
                type="button"
                onClick={() => void handleCopyAppUrl()}
                aria-label="Copiar URL al portapapeles"
                title={copiedUrl ? 'URL copiada' : 'Copiar URL'}
                className={`p-1 rounded-md border transition-colors shrink-0 cursor-pointer ${
                  copiedUrl
                    ? 'border-accent-600 bg-accent-600 text-white'
                    : 'border-accent-200 bg-accent-50 text-accent-600 hover:bg-accent-100 hover:text-accent-700 hover:border-accent-300'
                }`}
              >
                {copiedUrl ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </dd>
            {!isOnline && (
              <p className="text-[11px] text-slate-500 mt-0.5">
                Última URL utilizada (sin conexión)
              </p>
            )}
          </div>

          <div>
            <dt className="text-[11px] text-slate-500">Proyecto Firebase</dt>
            <dd className="mt-0.5 font-mono text-xs font-semibold text-slate-900 break-all">
              {firebaseProjectId}
            </dd>
          </div>

          <div>
            <dt className="text-[11px] text-slate-500">Base de datos</dt>
            <dd className="mt-0.5 font-mono text-xs font-semibold text-slate-900">
              {firestoreDatabaseId}
            </dd>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isDevDatabase ? 'Desarrollo / pruebas' : 'Producción'}
            </p>
          </div>

          <div>
            <dt className="text-[11px] text-slate-500">Aislamiento y seguridad</dt>
            <dd className="mt-0.5 text-xs font-bold text-slate-900">{accessMode.title}</dd>
            <p className="text-[11px] text-slate-500 mt-0.5 break-all">{accessMode.detail}</p>
          </div>

          {collections.length > 0 && (
            <div className="sm:col-span-3 pt-2.5 border-t border-slate-200/80">
              <dt className="text-[11px] text-slate-500">
                Colecciones Firestore ({collections.length})
              </dt>
              <dd className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] font-medium text-slate-700">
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
      </div>

      {/* Subcard 3: LWW Offline Queue Status & Manual Sync */}
      {offlineQueue && (
        <div className="p-3 sm:p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Clock
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                offlineQueue.pendingCount > 0 ? 'text-amber-600' : 'text-accent-600'
              }`}
            />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                {offlineQueue.isSyncing
                  ? `Cola offline Last-Write-Wins: Sincronizando (${offlineQueue.pendingCount} ${
                      offlineQueue.pendingCount === 1 ? 'pendiente' : 'pendientes'
                    })`
                  : offlineQueue.pendingCount === 0
                    ? 'Cola offline Last-Write-Wins: Al día (0 pendientes)'
                    : `Cola offline Last-Write-Wins: ${offlineQueue.pendingCount} ${
                        offlineQueue.pendingCount === 1 ? 'pendiente' : 'pendientes'
                      }`}
              </p>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                Los cambios sin conexión se resuelven priorizando el timestamp más reciente.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!isOnline || offlineQueue.isSyncing}
            onClick={() => void offlineQueue.onSyncNow()}
            className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto rounded-lg border border-slate-200 bg-white hover:bg-slate-100/70 disabled:opacity-50 disabled:cursor-not-allowed px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${offlineQueue.isSyncing ? 'animate-spin' : ''}`}
            />
            <span>{offlineQueue.isSyncing ? 'Sincronizando...' : 'Sincronizar ahora'}</span>
          </button>
        </div>
      )}

      {/* Subcard 4: Accent Color & PWA Install Guide (closes the App section) */}
      <AppearanceAndInstallSubcard />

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
    </SettingsSection>
  );
};
