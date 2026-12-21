import { registerSW } from 'virtual:pwa-register';
import { APP_CONFIG } from '../config/appConfig';

export interface PwaUpdateState {
  updateAvailable: boolean;
  availableVersion: string | null;
  dismissed: boolean;
  checking: boolean;
  updating: boolean;
  lastCheckedAt: number | null;
}

type Listener = () => void;

const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000; // Check every 15 min while open
const AUTO_CHECK_MIN_GAP_MS = 15 * 1000; // Debounce rapid focus/visibility events

let state: PwaUpdateState = {
  updateAvailable: false,
  availableVersion: null,
  dismissed: false,
  checking: false,
  updating: false,
  lastCheckedAt: null,
};

let initialized = false;
let triggerUpdateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let lastAutoCheckAt = 0;
let reloadingForUpdate = false;
const listeners = new Set<Listener>();
const observedRegistrations = new WeakSet<ServiceWorkerRegistration>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function setState(patch: Partial<PwaUpdateState>): void {
  state = { ...state, ...patch };
  emit();
}

function getVersionJsonUrl(): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}version.json?t=${Date.now()}`;
}

/**
 * Fetches the uncached `/version.json` emitted on each build to detect newer
 * production deployments immediately — even when the browser throttles SW
 * revalidation or after a hard reload (`Ctrl+F5`) where no SW controller is attached.
 */
async function fetchRemoteVersion(): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(getVersionJsonUrl(), {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { version?: unknown };
    if (typeof data.version === 'string' && data.version.trim().length > 0) {
      return data.version.trim();
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function watchInstallingWorker(
  worker: ServiceWorker,
  onInstalled: () => void
): void {
  const handleStateChange = () => {
    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
      onInstalled();
    }
  };
  worker.addEventListener('statechange', handleStateChange);
  handleStateChange();
}

function markUpdateAvailable(remoteVersion?: string | null): void {
  const nextVersion =
    remoteVersion && remoteVersion !== APP_CONFIG.version ? remoteVersion : state.availableVersion;
  const isNewDetection =
    !state.updateAvailable || (Boolean(nextVersion) && nextVersion !== state.availableVersion);
  setState({
    updateAvailable: true,
    availableVersion: nextVersion,
    dismissed: isNewDetection ? false : state.dismissed,
    checking: false,
  });
}

function attachRegistrationListeners(registration: ServiceWorkerRegistration): void {
  if (observedRegistrations.has(registration)) return;
  observedRegistrations.add(registration);

  const markUpdateReady = () => {
    markUpdateAvailable();
    void fetchRemoteVersion().then((remoteVersion) => {
      if (remoteVersion && remoteVersion !== APP_CONFIG.version) {
        markUpdateAvailable(remoteVersion);
      }
    });
  };

  if (registration.waiting) {
    markUpdateReady();
  }

  if (registration.installing) {
    watchInstallingWorker(registration.installing, markUpdateReady);
  }

  registration.addEventListener('updatefound', () => {
    if (registration.installing) {
      watchInstallingWorker(registration.installing, markUpdateReady);
    }
  });
}

async function waitForWaitingWorker(
  registration: ServiceWorkerRegistration,
  timeoutMs = 7000
): Promise<boolean> {
  if (registration.waiting) return true;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const cleanups: Array<() => void> = [];
    const finish = (result: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (graceTimer !== null) window.clearTimeout(graceTimer);
      registration.removeEventListener('updatefound', onUpdateFound);
      cleanups.forEach((fn) => fn());
      resolve(result);
    };

    const monitor = (worker: ServiceWorker | null) => {
      if (!worker) return;
      const onState = () => {
        if (worker.state === 'installed') {
          finish(Boolean(registration.waiting || navigator.serviceWorker.controller));
        } else if (worker.state === 'redundant') {
          finish(false);
        }
      };
      worker.addEventListener('statechange', onState);
      cleanups.push(() => worker.removeEventListener('statechange', onState));
      onState();
    };

    const onUpdateFound = () => monitor(registration.installing);
    registration.addEventListener('updatefound', onUpdateFound);

    const timer = window.setTimeout(() => {
      finish(Boolean(registration.waiting));
    }, timeoutMs);

    let graceTimer: number | null = null;
    if (registration.installing) {
      monitor(registration.installing);
    } else {
      // Give the browser a short window after `update()` to spawn `installing`
      graceTimer = window.setTimeout(() => {
        if (!registration.installing && !registration.waiting) {
          finish(false);
        }
      }, 900);
    }
  });
}

async function getActiveRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (swRegistration) return swRegistration;
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = (await navigator.serviceWorker.getRegistration()) ?? null;
      swRegistration = reg;
      return reg;
    } catch {
      return null;
    }
  }
  return null;
}

async function runBackgroundCheck(force = false): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (typeof document !== 'undefined' && document.hidden && !force) return;

  const now = Date.now();
  if (!force && now - lastAutoCheckAt < AUTO_CHECK_MIN_GAP_MS) return;
  lastAutoCheckAt = now;

  const [reg, remoteVersion] = await Promise.all([
    getActiveRegistration(),
    fetchRemoteVersion(),
  ]);

  const remoteIsNewer = Boolean(remoteVersion && remoteVersion !== APP_CONFIG.version);

  if (remoteIsNewer) {
    markUpdateAvailable(remoteVersion);
    setState({ lastCheckedAt: Date.now() });
  } else {
    setState({ lastCheckedAt: Date.now() });
  }

  if (reg) {
    if (reg.waiting) {
      markUpdateAvailable(remoteIsNewer ? remoteVersion : null);
      return;
    }
    try {
      await reg.update();
      if (reg.waiting) {
        markUpdateAvailable(remoteIsNewer ? remoteVersion : null);
      }
    } catch {
      // Ignore transient network errors
    }
  }
}

/**
 * Registers the Vite PWA service worker in `prompt` mode and runs an immediate
 * update check on startup, window focus, tab resume, and reconnection so newly
 * deployed production builds surface the "Nueva versión disponible" banner
 * reliably on the first visit.
 */
export function initPwaUpdateManager(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  triggerUpdateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      markUpdateAvailable();
      void fetchRemoteVersion().then((remoteVersion) => {
        if (remoteVersion && remoteVersion !== APP_CONFIG.version) {
          markUpdateAvailable(remoteVersion);
        }
      });
    },
    onRegisteredSW(_swUrl, registration) {
      swRegistration = registration ?? null;
      if (registration) {
        attachRegistrationListeners(registration);
      }
      // Immediately check on startup once the SW registration resolves
      void runBackgroundCheck(true);
    },
    onRegisterError(error) {
      console.warn('Service Worker registration error:', error);
      // Even if SW registration fails, still probe version.json
      void runBackgroundCheck(true);
    },
  });

  // Safety probe in case onRegisteredSW takes a moment (e.g. after Ctrl+F5)
  window.setTimeout(() => {
    if (lastAutoCheckAt === 0) {
      void runBackgroundCheck(true);
    }
  }, 1500);

  const handleResume = () => {
    if (!document.hidden && navigator.onLine) {
      void runBackgroundCheck(false);
    }
  };

  window.setInterval(() => void runBackgroundCheck(false), UPDATE_CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', handleResume);
  window.addEventListener('focus', handleResume);
  window.addEventListener('online', () => void runBackgroundCheck(true));
}

export function subscribePwaUpdate(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPwaUpdateState(): PwaUpdateState {
  return state;
}

function reloadOnce(): void {
  if (reloadingForUpdate) return;
  reloadingForUpdate = true;
  window.location.reload();
}

export async function applyPwaUpdate(): Promise<void> {
  if (typeof window === 'undefined') return;
  setState({ updating: true });

  const reg = await getActiveRegistration();

  // Ensure any waiting/installing SW finishes and takes control cleanly
  if (reg && !reg.waiting) {
    try {
      await reg.update();
      await waitForWaitingWorker(reg, 4000);
    } catch {
      // Proceed to fallback reload below
    }
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true });
  }

  try {
    if (reg?.waiting) {
      // Trigger SKIP_WAITING via vite-plugin-pwa or directly on the waiting worker
      if (triggerUpdateSW) {
        await triggerUpdateSW(true);
      } else {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      // Safety fallback in case controllerchange doesn't fire in some browsers
      window.setTimeout(reloadOnce, 2500);
      return;
    }

    // No waiting SW (e.g. page loaded via Ctrl+F5 bypassing SW, or stale precache):
    // clear Workbox precaches (never touches IndexedDB/Firestore) so the next load is guaranteed fresh.
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.includes('workbox-precache'))
          .map((name) => caches.delete(name))
      );
    }
  } catch {
    // Fall through to reload
  }

  reloadOnce();
}

export function dismissPwaUpdate(): void {
  setState({ dismissed: true });
}

export async function checkForPwaUpdate(): Promise<'update-available' | 'up-to-date' | 'offline'> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'offline';
  }
  if (state.updateAvailable) {
    setState({ dismissed: false });
    return 'update-available';
  }

  setState({ checking: true });
  try {
    const [reg, remoteVersion] = await Promise.all([
      getActiveRegistration(),
      fetchRemoteVersion(),
    ]);

    const remoteIsNewer = Boolean(remoteVersion && remoteVersion !== APP_CONFIG.version);

    if (reg) {
      try {
        await reg.update();
      } catch {
        // Continue with version.json result
      }
      const hasWaiting = await waitForWaitingWorker(reg, remoteIsNewer ? 5000 : 1500);
      if (hasWaiting || remoteIsNewer) {
        setState({
          updateAvailable: true,
          availableVersion: remoteIsNewer ? remoteVersion : state.availableVersion,
          dismissed: false,
          checking: false,
          lastCheckedAt: Date.now(),
        });
        return 'update-available';
      }
    } else if (remoteIsNewer) {
      setState({
        updateAvailable: true,
        availableVersion: remoteVersion,
        dismissed: false,
        checking: false,
        lastCheckedAt: Date.now(),
      });
      return 'update-available';
    }

    setState({ checking: false, lastCheckedAt: Date.now() });
    return state.updateAvailable ? 'update-available' : 'up-to-date';
  } catch {
    setState({ checking: false, lastCheckedAt: Date.now() });
    return 'up-to-date';
  }
}
