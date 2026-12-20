import { APP_CONFIG } from '../config/appConfig';

const LAST_URL_STORAGE_KEY = `${APP_CONFIG.storagePrefix}last_url_v1`;

/**
 * Returns the clean active http(s) URL where the app is currently running,
 * or empty string if unavailable.
 */
export function getLiveAppUrl(): string {
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    /^https?:\/\//i.test(window.location.origin)
  ) {
    const cleanPath =
      window.location.pathname === '/' ? '' : window.location.pathname.replace(/\/$/, '');
    return `${window.location.origin}${cleanPath}`;
  }
  return '';
}

/**
 * Persists the current live http(s) URL so Settings can still show the last
 * used URL when the PWA is opened offline.
 */
export function rememberActiveAppUrl(): void {
  const liveUrl = getLiveAppUrl();
  if (!liveUrl) return;
  try {
    localStorage.setItem(LAST_URL_STORAGE_KEY, liveUrl);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Pure reader (no side effects during render) for the URL shown in Settings.
 */
export function getDisplayAppUrl(isOnline: boolean): string {
  const liveUrl = getLiveAppUrl();
  let storedUrl = '';
  try {
    storedUrl = localStorage.getItem(LAST_URL_STORAGE_KEY) || '';
  } catch {
    // Ignore storage errors
  }

  if (isOnline) {
    return liveUrl || storedUrl || APP_CONFIG.productionUrl;
  }
  return storedUrl || liveUrl || APP_CONFIG.productionUrl;
}
