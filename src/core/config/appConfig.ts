import appIdentity from '../../../app.identity.json';

/**
 * ============================================================================
 * CENTRALIZED APPLICATION & TEMPLATE CONFIGURATION
 * ============================================================================
 * Reads branding, PWA manifest metadata, theme tokens, authorized users, and
 * Firebase database IDs from `/app.identity.json` (the single source of truth
 * shared between Vite/PWA build and the React runtime).
 */
export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.5.1';

export const APP_CONFIG = {
  appName: appIdentity.appName,
  devAppName: appIdentity.devAppName,
  shortName: appIdentity.shortName,
  devShortName: appIdentity.devShortName,
  titleSubtitle: appIdentity.titleSubtitle,
  description: appIdentity.description,
  manifestDescription: appIdentity.manifestDescription,
  version: APP_VERSION,
  productionUrl: appIdentity.productionUrl,
  storagePrefix: appIdentity.storagePrefix,
  collectionPrefix: appIdentity.collectionPrefix,
  lang: appIdentity.lang,
  theme: appIdentity.theme,

  /**
   * Multi-user access allowlist (client-side gate).
   * - 0 emails: open to any verified Google account (strictly isolated per UID).
   * - 1 email: exclusive single-owner access.
   * - 2+ emails: restricted multi-user access (isolated per UID).
   * MUST stay mirrored in `firestore.rules` -> `authorizedEmails()`.
   */
  authorizedEmails: appIdentity.authorizedEmails as readonly string[],

  /** Firebase project & isolated database IDs */
  firebase: appIdentity.firebase,
} as const;

/**
 * Determines whether the current browser runtime should operate in development
 * mode (`devDatabaseId`, accent dev highlight, and dev-only maintenance tools).
 *
 * Automatically returns `true` for:
 * - Vite dev server (`import.meta.env.DEV`)
 * - Local hosts (`localhost`, `127.0.0.1`, `*.local`)
 * - AI Studio previews and published apps (`ais-dev-*`, `ais-pre-*`, `*.ai.studio`)
 *
 * Returns `false` for production deployments (e.g., Firebase Hosting `*.web.app`).
 */
export function isDevelopmentRuntime(): boolean {
  if (import.meta.env?.DEV) return true;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.local') ||
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-') ||
      host === 'ai.studio' ||
      host.endsWith('.ai.studio')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether an authenticated Google email is allowed to access this app.
 */
export function isEmailAuthorized(email: string | null | undefined): boolean {
  if (APP_CONFIG.authorizedEmails.length === 0) return true;
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return APP_CONFIG.authorizedEmails.some(
    (allowed) => allowed.trim().toLowerCase() === normalized
  );
}

/**
 * Human-readable access mode summary for Settings & Login screens.
 */
export function getAccessModeSummary(): {
  mode: 'open' | 'single' | 'multi';
  title: string;
  detail: string;
} {
  const count = APP_CONFIG.authorizedEmails.length;
  if (count === 0) {
    return {
      mode: 'open',
      title: 'Datos privados',
      detail: `${APP_CONFIG.collectionPrefix}* · por usuario`,
    };
  }
  if (count === 1) {
    return {
      mode: 'single',
      title: 'Acceso exclusivo',
      detail: `Solo ${APP_CONFIG.authorizedEmails[0]} · ${APP_CONFIG.collectionPrefix}*`,
    };
  }
  return {
    mode: 'multi',
    title: `Acceso restringido (${count} cuentas)`,
    detail: `${APP_CONFIG.authorizedEmails.join(', ')} · ${APP_CONFIG.collectionPrefix}*`,
  };
}

/**
 * Returns the app display name and full document title for the active environment.
 */
export function getAppBranding(isDev: boolean): {
  displayName: string;
  documentTitle: string;
} {
  const displayName = isDev ? APP_CONFIG.devAppName : APP_CONFIG.appName;
  return {
    displayName,
    documentTitle: `${displayName} v${APP_CONFIG.version} — ${APP_CONFIG.titleSubtitle}`,
  };
}
