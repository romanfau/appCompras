import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteUser,
  getAdditionalUserInfo,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { enableNetwork } from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  isEmailAuthorized,
  isFirebaseConfigured,
  isTransientFirestoreUnavailable,
} from '../firebase/config';
import { getFirestoreErrorCode, type AsyncSyncErrorHandler } from '../firebase/firestoreHelpers';

export interface ToastMessage {
  id: string;
  message: string;
  tone?: 'neutral' | 'success' | 'warning' | 'error';
  undoLabel?: string;
  onUndo?: () => void;
}

export interface SyncMetaReport {
  hasPendingWrites: boolean;
  isFromCache: boolean;
}

export interface AppCoreContextValue {
  // Authentication
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  isFirebaseConfigured: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;

  // Connectivity, offline sync & database restore recovery
  hasPendingWrites: boolean;
  isFromCache: boolean;
  databaseRestoring: boolean;
  listenerEpoch: number;
  retryConnection: () => void;
  setDatabaseRestoring: React.Dispatch<React.SetStateAction<boolean>>;
  reportSyncMeta: (sourceKey: string, meta: SyncMetaReport) => void;
  resetSyncMeta: () => void;
  handleAsyncSyncError: AsyncSyncErrorHandler;

  // Global toast queue
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>, durationMs?: number) => void;
  dismissToast: (id: string) => void;
}

const AppCoreContext = createContext<AppCoreContextValue | null>(null);

/**
 * Reusable Layer-1 infrastructure provider:
 * - Google Authentication & allowlist verification (offline-resilient via IndexedDB)
 * - Global Toast notifications with automatic timer cleanup
 * - Firestore connectivity, offline sync completion feedback, and transient restore recovery
 *
 * Strictly domain-agnostic: knows nothing about any feature collections or UI.
 */
export const AppCoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!isFirebaseConfigured);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [hasPendingWrites, setHasPendingWrites] = useState<boolean>(false);
  const [isFromCache, setIsFromCache] = useState<boolean>(false);
  const [databaseRestoring, setDatabaseRestoring] = useState<boolean>(false);
  const [listenerEpoch, setListenerEpoch] = useState<number>(0);

  const syncMetaBySourceRef = useRef<Map<string, SyncMetaReport>>(new Map());
  const hadOfflinePendingWritesRef = useRef<boolean>(false);
  const popupSignInInFlightRef = useRef<boolean>(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>, durationMs = 4200) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
      const timer = window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        toastTimersRef.current.delete(id);
      }, durationMs);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const retryConnection = useCallback(() => {
    setListenerEpoch((prev) => prev + 1);
  }, []);

  const reportSyncMeta = useCallback((sourceKey: string, meta: SyncMetaReport) => {
    syncMetaBySourceRef.current.set(sourceKey, meta);
    let anyPending = false;
    let anyCache = false;
    syncMetaBySourceRef.current.forEach((entry) => {
      if (entry.hasPendingWrites) anyPending = true;
      if (entry.isFromCache) anyCache = true;
    });
    setHasPendingWrites(anyPending);
    setIsFromCache(anyCache);
  }, []);

  const resetSyncMeta = useCallback(() => {
    syncMetaBySourceRef.current.clear();
    setHasPendingWrites(false);
    setIsFromCache(false);
    setDatabaseRestoring(false);
    hadOfflinePendingWritesRef.current = false;
  }, []);

  // Handles delayed failures when IndexedDB offline writes replay upon reconnection
  const handleAsyncSyncError = useCallback<AsyncSyncErrorHandler>(
    (error) => {
      if (isTransientFirestoreUnavailable(error)) {
        // Offline connectivity is already surfaced by OfflineBanner; only show
        // the Firestore restore notice when the browser is actually online.
        if (typeof navigator === 'undefined' || navigator.onLine) {
          setDatabaseRestoring(true);
        }
        return;
      }
      const code = getFirestoreErrorCode(error);
      if (code === 'not-found') {
        pushToast(
          {
            message:
              'Un cambio hecho sin conexión no se aplicó porque el elemento ya había sido eliminado en otro dispositivo.',
            tone: 'warning',
          },
          5500
        );
        return;
      }
      pushToast(
        {
          message:
            'No se pudo sincronizar un cambio pendiente con Firebase. Se ha restaurado el estado del servidor.',
          tone: 'error',
        },
        5500
      );
    },
    [pushToast]
  );

  // Nudge Firestore to reconnect immediately when browser regains signal
  useEffect(() => {
    if (!isFirebaseConfigured || !user || !db) return;
    const firestore = db;

    const handleOnline = () => {
      void enableNetwork(firestore).catch(() => {
        // Ignore if already enabled or transient
      });
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user]);

  // Confirm to the user when queued offline writes finish uploading to Firebase
  useEffect(() => {
    if (!user) {
      hadOfflinePendingWritesRef.current = false;
      return;
    }
    const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
    if (hasPendingWrites && (isOfflineNow || isFromCache)) {
      hadOfflinePendingWritesRef.current = true;
      return;
    }
    if (!isOfflineNow && !hasPendingWrites && !isFromCache && hadOfflinePendingWritesRef.current) {
      hadOfflinePendingWritesRef.current = false;
      pushToast({
        message: 'Cambios sin conexión sincronizados con Firebase.',
        tone: 'success',
      });
    }
  }, [user, hasPendingWrites, isFromCache, pushToast]);

  // Auth Listener (restores persisted user from IndexedDB even offline)
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser) {
        if (!nextUser.emailVerified || !isEmailAuthorized(nextUser.email)) {
          setUser(null);
          setAuthReady(true);
          // If an interactive popup sign-in is in progress, let signInWithGoogle()
          // inspect `isNewUser` and delete newly created unauthorized accounts cleanly
          // before signing out so Authentication stays free of stray records.
          if (popupSignInInFlightRef.current) {
            return;
          }
          setAuthError(
            `Acceso restringido: esta aplicación es de uso privado y la cuenta ${nextUser.email ?? 'seleccionada'} no tiene permiso para entrar.`
          );
          await firebaseSignOut(auth!);
          return;
        }
        setAuthError(null);
        setUser(nextUser);
      } else {
        setUser(null);
        resetSyncMeta();
      }
      setAuthReady(true);
    });

    return () => unsubscribe();
  }, [resetSyncMeta]);

  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      setAuthError('Firebase no está configurado en esta aplicación.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAuthError('Necesitas conexión a internet para iniciar sesión por primera vez.');
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    popupSignInInFlightRef.current = true;
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (!result.user.emailVerified || !isEmailAuthorized(result.user.email)) {
        const isNewUser = getAdditionalUserInfo(result)?.isNewUser === true;
        if (isNewUser) {
          // Delete brand-new unauthorized accounts immediately so they do not
          // pollute Firebase Authentication, while never deleting pre-existing
          // accounts that may belong to other apps in a shared Firebase project.
          try {
            await deleteUser(result.user);
          } catch {
            // Fall back to sign-out below if deletion fails transiently
          }
        }
        if (auth.currentUser) {
          await firebaseSignOut(auth);
        }
        setAuthError(
          `Acceso restringido: esta aplicación es de uso privado y la cuenta ${result.user.email ?? 'seleccionada'} no tiene permiso para entrar.`
        );
        return;
      }
      pushToast({
        message: `Sesión iniciada como ${result.user.displayName || result.user.email}`,
        tone: 'success',
      });
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        // Silent cancel
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'El navegador bloqueó la ventana de Google. Permite ventanas emergentes e inténtalo de nuevo.'
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Sin conexión a internet. Conéctate para iniciar sesión por primera vez.');
      } else {
        setAuthError('No se pudo iniciar sesión con Google. Revisa tu conexión e inténtalo de nuevo.');
      }
    } finally {
      popupSignInInFlightRef.current = false;
      setAuthBusy(false);
    }
  }, [pushToast]);

  const signOut = useCallback(async () => {
    if (!auth) return;
    setAuthBusy(true);
    try {
      await firebaseSignOut(auth);
      pushToast({ message: 'Sesión cerrada.', tone: 'neutral' });
    } finally {
      setAuthBusy(false);
    }
  }, [pushToast]);

  const value = useMemo<AppCoreContextValue>(
    () => ({
      user,
      authReady,
      authBusy,
      authError,
      isFirebaseConfigured,
      signInWithGoogle,
      signOut,
      clearAuthError,
      hasPendingWrites,
      isFromCache,
      databaseRestoring,
      listenerEpoch,
      retryConnection,
      setDatabaseRestoring,
      reportSyncMeta,
      resetSyncMeta,
      handleAsyncSyncError,
      toasts,
      pushToast,
      dismissToast,
    }),
    [
      user,
      authReady,
      authBusy,
      authError,
      signInWithGoogle,
      signOut,
      clearAuthError,
      hasPendingWrites,
      isFromCache,
      databaseRestoring,
      listenerEpoch,
      retryConnection,
      reportSyncMeta,
      resetSyncMeta,
      handleAsyncSyncError,
      toasts,
      pushToast,
      dismissToast,
    ]
  );

  return <AppCoreContext.Provider value={value}>{children}</AppCoreContext.Provider>;
};

export function useAppCore(): AppCoreContextValue {
  const ctx = useContext(AppCoreContext);
  if (!ctx) {
    throw new Error('useAppCore debe usarse dentro de AppCoreProvider');
  }
  return ctx;
}
