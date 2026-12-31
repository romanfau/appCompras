import React, { useEffect } from 'react';
import { CheckSquare, RefreshCw } from 'lucide-react';
import { APP_CONFIG, getAppBranding } from '../config/appConfig';
import { firestoreDatabaseId, isDevDatabase } from '../firebase/config';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useAppCore } from '../store/useAppCore';
import { rememberActiveAppUrl } from '../utils/appUrl';
import { ConnectivityBadge, OfflineBanner } from './ConnectivityBadge';
import { LoginView } from './LoginView';
import { ToastContainer } from './ToastContainer';
import { UpdateAvailableBanner } from './UpdateAvailableBanner';

export interface CoreLayoutProps {
  /** Custom icon shown in the header, loading splash, and login card. */
  brandIcon?: React.ReactNode;
  /** Invoked when the user clicks the top-left brand wordmark. */
  onBrandClick?: () => void;
  /** Invoked when the user clicks the top-right avatar or connectivity badge. */
  onSettingsClick?: () => void;
  /** Highlights the top-right user avatar when the Settings view is active. */
  isSettingsActive?: boolean;
  /** Optional extra header elements placed before the connectivity badge. */
  headerActions?: React.ReactNode;
  /** Optional sticky sub-header bar rendered flush beneath the dark top header. */
  subHeader?: React.ReactNode;
  /** Optional floating action button (e.g., mobile thumb-zone CTA). */
  floatingAction?: React.ReactNode;
  /** Optional modals, sheets, or dialogs mounted outside `<main>`. */
  overlays?: React.ReactNode;
  /** Optional touch gesture handlers attached to the main workspace container. */
  mainTouchHandlers?: Pick<
    React.HTMLAttributes<HTMLElement>,
    'onTouchStart' | 'onTouchMove' | 'onTouchEnd' | 'onTouchCancel'
  >;
  /** Main workspace content rendered inside `<main>`. */
  children: React.ReactNode;
}

/**
 * Reusable template shell:
 * - Syncs document title & remembers active online URL for offline display.
 * - Renders the auth restoration splash while Firebase Auth hydrates.
 * - Gates unauthenticated users behind `<LoginView />`.
 * - Provides the sticky dark header (brand + dev badge + version, connectivity
 *   badge, avatar-only Settings trigger), PWA update & offline banners,
 *   transient Firestore restore notice, `<main>` container, and `<ToastContainer />`.
 */
export const CoreLayout: React.FC<CoreLayoutProps> = ({
  brandIcon,
  onBrandClick,
  onSettingsClick,
  isSettingsActive = false,
  headerActions,
  subHeader,
  floatingAction,
  overlays,
  mainTouchHandlers,
  children,
}) => {
  const { user, authReady, authBusy, databaseRestoring, retryConnection } = useAppCore();
  const isOnline = useOnlineStatus();
  const { displayName, documentTitle } = getAppBranding(isDevDatabase);

  useEffect(() => {
    document.title = documentTitle;
    rememberActiveAppUrl();
  }, [documentTitle]);

  const defaultSplashIcon = <CheckSquare className="w-6 h-6 stroke-[2.25]" />;
  const defaultHeaderIcon = <CheckSquare className="w-4.5 h-4.5 sm:w-5 sm:h-5 stroke-[2.25]" />;

  const userInitials = (user?.displayName || user?.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  // Auth hydration splash (online or offline IndexedDB session)
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col items-center justify-center gap-3 p-6">
        <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-700 text-accent-400 flex items-center justify-center shadow-md">
          {brandIcon ?? defaultSplashIcon}
        </div>
        <div
          className={`inline-flex items-baseline gap-1.5 ${
            isDevDatabase
              ? 'bg-accent-100 text-accent-950 border border-accent-200/90 px-2 py-0.5 rounded-md'
              : ''
          }`}
        >
          <span
            className={`font-display text-lg font-bold tracking-tight ${
              isDevDatabase ? 'text-accent-950' : 'text-slate-900'
            }`}
          >
            {displayName}
          </span>
          <span
            className={`text-[11px] font-semibold tabular-nums ${
              isDevDatabase ? 'text-accent-700' : 'text-slate-400'
            }`}
          >
            v{APP_CONFIG.version}
          </span>
        </div>
        <span className="text-xs text-slate-500">Cargando sesión...</span>
      </div>
    );
  }

  // Require Google Sign-In on first launch (no local fallback mode)
  if (!user) {
    return (
      <>
        <LoginView brandIcon={brandIcon} />
        <ToastContainer />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col">
      {/* Sticky Dark Top Header + Optional Sub-header */}
      <div className="sticky top-0 z-30">
        <header className="bg-slate-900 text-white shadow-md pt-safe">
          <div className="max-w-7xl mx-auto px-3 sm:px-4 lg:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-3">
          {/* Left: Brand Wordmark */}
          <button
            type="button"
            onClick={onBrandClick}
            className="flex items-center space-x-2.5 sm:space-x-3 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-400 rounded-xl cursor-pointer"
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-accent-500/20 border border-accent-500/40 flex items-center justify-center text-accent-400 shrink-0">
              {brandIcon ?? defaultHeaderIcon}
            </div>
            <span
              className={`inline-flex items-baseline gap-1.5 ${
                isDevDatabase
                  ? 'bg-accent-100 text-accent-950 border border-accent-200/90 px-2 py-0.5 rounded-md'
                  : ''
              }`}
            >
              <span
                className={`font-display text-base sm:text-lg font-bold tracking-tight leading-tight ${
                  isDevDatabase ? 'text-accent-950' : 'text-white'
                }`}
              >
                {displayName}
              </span>
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  isDevDatabase ? 'text-accent-700' : 'text-slate-400'
                }`}
              >
                v{APP_CONFIG.version}
              </span>
            </span>
          </button>

          {/* Right: Optional Actions + Connectivity Status + User Avatar (opens Settings) */}
          <div className="flex items-center space-x-2 shrink-0">
            {headerActions}
            <ConnectivityBadge compact onClick={onSettingsClick} />

            <button
              type="button"
              disabled={authBusy}
              onClick={onSettingsClick}
              title={
                isSettingsActive
                  ? 'Volver a la vista anterior'
                  : `Configuración · ${user.displayName || 'Usuario'} (${user.email || ''})`
              }
              aria-label={
                isSettingsActive
                  ? 'Cerrar Configuración y volver a la vista anterior'
                  : `Configuración y cuenta de ${user.displayName || user.email || 'usuario'}`
              }
              aria-current={isSettingsActive ? 'page' : undefined}
              className={`flex items-center justify-center p-0.5 rounded-full transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-400 ${
                isSettingsActive
                  ? 'ring-2 ring-accent-400'
                  : 'hover:ring-2 hover:ring-accent-400/60'
              }`}
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName ?? 'Usuario'}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full border border-accent-500/60 object-cover"
                />
              ) : (
                <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-700 text-accent-400 text-xs font-bold flex items-center justify-center border border-slate-600">
                  {userInitials}
                </span>
              )}
            </button>
          </div>
        </div>
        </header>
        {subHeader}
      </div>

      {/* Non-intrusive banner when a newer PWA version is ready to activate */}
      <UpdateAvailableBanner />

      {/* Discrete Offline Banner when browser has no signal */}
      <OfflineBanner />

      {/* Transient Firebase restore notice (auto-retries every few seconds when online) */}
      {databaseRestoring && isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="bg-amber-50 border-b border-amber-200/90 px-4 py-2 text-xs text-amber-900 flex flex-wrap items-center justify-center gap-2.5"
        >
          <RefreshCw className="w-3.5 h-3.5 shrink-0 text-amber-700 animate-spin" />
          <span>
            La base de datos <strong className="font-mono">{firestoreDatabaseId}</strong> está
            completando una restauración en Firebase. Reintentando conexión automáticamente...
          </span>
          <button
            type="button"
            onClick={retryConnection}
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
          >
            Reintentar ahora
          </button>
        </div>
      )}

      {/* Main Workspace */}
      <main
        {...mainTouchHandlers}
        className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 lg:px-6 pt-3 sm:pt-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] sm:pb-8 space-y-2.5 sm:space-y-3"
      >
        {children}
      </main>

      {floatingAction}
      {overlays}
      <ToastContainer />
    </div>
  );
};
