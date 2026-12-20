import { registerSW } from 'virtual:pwa-register';

export interface PwaUpdateState {
  updateAvailable: boolean;
  dismissed: boolean;
  checking: boolean;
  updating: boolean;
  lastCheckedAt: number | null;
}

type Listener = () => void;

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000; // Check every 30 min while open

let state: PwaUpdateState = {
  updateAvailable: false,
  dismissed: false,
  checking: false,
  updating: false,
  lastCheckedAt: null,
};

let initialized = false;
let triggerUpdateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
const listeners = new Set<Listener>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function setState(patch: Partial<PwaUpdateState>): void {
  state = { ...state, ...patch };
  emit();
}

/**
 * Registers the Vite PWA service worker in `prompt` mode so newly deployed
 * builds surface a clean "Nueva versión disponible" notice instead of
 * interrupting the user unexpectedly or remaining hidden.
 */
export function initPwaUpdateManager(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  triggerUpdateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      setState({ updateAvailable: true, dismissed: false, checking: false });
    },
    onRegisteredSW(_swUrl, registration) {
      swRegistration = registration ?? null;
      if (!registration) return;

      // Check for new builds when returning to the app from background (iOS/Android PWA)
      const checkIfOnline = () => {
        if (navigator.onLine && !document.hidden) {
          void registration.update().catch(() => {
            // Ignore transient network errors
          });
        }
      };

      window.setInterval(checkIfOnline, UPDATE_CHECK_INTERVAL_MS);
      document.addEventListener('visibilitychange', checkIfOnline);
      window.addEventListener('online', checkIfOnline);
    },
    onRegisterError(error) {
      console.warn('Service Worker registration error:', error);
    },
  });
}

export function subscribePwaUpdate(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPwaUpdateState(): PwaUpdateState {
  return state;
}

export async function applyPwaUpdate(): Promise<void> {
  if (!triggerUpdateSW) {
    window.location.reload();
    return;
  }
  setState({ updating: true });
  try {
    await triggerUpdateSW(true);
  } catch {
    window.location.reload();
  }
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
    let reg = swRegistration;
    if (!reg && 'serviceWorker' in navigator) {
      reg = (await navigator.serviceWorker.getRegistration()) ?? null;
      swRegistration = reg;
    }
    if (reg) {
      await reg.update();
      // Give the browser a brief moment to transition a newly fetched SW into waiting
      await new Promise((resolve) => window.setTimeout(resolve, 350));
      if (reg.waiting) {
        setState({
          updateAvailable: true,
          dismissed: false,
          checking: false,
          lastCheckedAt: Date.now(),
        });
        return 'update-available';
      }
    }
    setState({ checking: false, lastCheckedAt: Date.now() });
    return state.updateAvailable ? 'update-available' : 'up-to-date';
  } catch {
    setState({ checking: false, lastCheckedAt: Date.now() });
    return 'up-to-date';
  }
}
