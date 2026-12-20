import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import appletFirebaseConfig from '../../../firebase-applet-config.json';
import {
  APP_CONFIG,
  isDevelopmentRuntime,
  isEmailAuthorized,
} from '../config/appConfig';

/**
 * ============================================================================
 * FIREBASE INITIALIZATION, ISOLATION & DEV/PROD SEPARATION
 * ============================================================================
 * - Loads public web credentials from `firebase-applet-config.json`.
 * - Automatically routes dev/preview/ai.studio traffic to `devDatabaseId`
 *   and production Hosting traffic to `prodDatabaseId`.
 * - Persists Google Auth and Firestore cache in IndexedDB for full offline use.
 * - Namespaces all Firestore collections with `APP_CONFIG.collectionPrefix`.
 */
interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  firestoreDatabaseId?: string;
}

export const PROD_FIRESTORE_DATABASE_ID = APP_CONFIG.firebase.prodDatabaseId;
export const DEV_FIRESTORE_DATABASE_ID = APP_CONFIG.firebase.devDatabaseId;
export const AUTHORIZED_EMAILS = APP_CONFIG.authorizedEmails;
export { isEmailAuthorized };

const resolvedProjectId = appletFirebaseConfig.projectId || '';

function resolveFirestoreDatabaseId(): string {
  // Hard isolation guard: development, localhost, and AI Studio runtimes on the
  // managed project MUST always use the development database and can never be
  // redirected to production via an accidental build-time env var.
  if (resolvedProjectId === APP_CONFIG.firebase.managedProjectId && isDevelopmentRuntime()) {
    return DEV_FIRESTORE_DATABASE_ID;
  }
  const envOverride = (
    import.meta.env?.VITE_FIRESTORE_DATABASE_ID as string | undefined
  )?.trim();
  if (envOverride) {
    return envOverride;
  }
  if (resolvedProjectId === APP_CONFIG.firebase.managedProjectId) {
    return PROD_FIRESTORE_DATABASE_ID;
  }
  return appletFirebaseConfig.firestoreDatabaseId || '(default)';
}

const resolvedConfig: FirebaseWebConfig = {
  apiKey: appletFirebaseConfig.apiKey || '',
  authDomain: appletFirebaseConfig.authDomain || '',
  projectId: resolvedProjectId,
  storageBucket: appletFirebaseConfig.storageBucket || '',
  messagingSenderId: appletFirebaseConfig.messagingSenderId || '',
  appId: appletFirebaseConfig.appId || '',
  firestoreDatabaseId: resolveFirestoreDatabaseId(),
};

/**
 * Builds a namespaced Firestore collection name using `APP_CONFIG.collectionPrefix`
 * so this app never collides with other apps sharing the same Firebase project.
 */
export function collectionName(suffix: string): string {
  return `${APP_CONFIG.collectionPrefix}${suffix}`;
}

export const isFirebaseConfigured = Boolean(
  resolvedConfig.apiKey &&
    resolvedConfig.projectId &&
    resolvedConfig.projectId !== 'remixed-project-id' &&
    resolvedConfig.appId
);

export const firebaseProjectId = resolvedConfig.projectId;
export const firestoreDatabaseId = resolvedConfig.firestoreDatabaseId || '(default)';
export const isDevDatabase = firestoreDatabaseId === DEV_FIRESTORE_DATABASE_ID;

export interface ProdSyncSourceDb {
  id: string;
  db: Firestore;
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let prodSyncSourceDb: ProdSyncSourceDb | null = null;
let googleProvider: GoogleAuthProvider | null = null;
let offlinePersistenceEnabled = false;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApps()[0] : initializeApp(resolvedConfig);

  // Persistent Auth storage so signed-in sessions restore seamlessly offline
  try {
    auth = initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    auth = getAuth(app);
  }

  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });

  const dbId = resolvedConfig.firestoreDatabaseId || undefined;
  try {
    db = initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      dbId
    );
    offlinePersistenceEnabled = true;
  } catch {
    db = dbId ? getFirestore(app, dbId) : getFirestore(app);
  }

  // Read-only production database handle available ONLY in dev mode
  // for the explicit manual "Copiar datos de producción a desarrollo" tool.
  if (
    resolvedConfig.projectId === APP_CONFIG.firebase.managedProjectId &&
    dbId === DEV_FIRESTORE_DATABASE_ID
  ) {
    try {
      prodSyncSourceDb = {
        id: PROD_FIRESTORE_DATABASE_ID,
        db: getFirestore(app, PROD_FIRESTORE_DATABASE_ID),
      };
    } catch {
      prodSyncSourceDb = null;
    }
  }
}

export { app, auth, db, prodSyncSourceDb, googleProvider, offlinePersistenceEnabled };

export function isTransientFirestoreUnavailable(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const code = (error as { code?: string } | null)?.code ?? '';
  return (
    msg.includes('undergoing a restore') ||
    msg.includes('client is offline') ||
    msg.includes('Failed to get document') ||
    code === 'unavailable'
  );
}

// ============================================================================
// Startup Connection Check
// ============================================================================
async function testConnection() {
  if (!db) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn(
        `Firestore (${firestoreDatabaseId}) aún no está disponible (sin conexión o en proceso de restauración).`
      );
    }
  }
}
if (isFirebaseConfigured && typeof window !== 'undefined') {
  void testConnection();
}

// ============================================================================
// Structured Firestore Error Handling
// ============================================================================
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
