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
import appletFirebaseConfig from '../../firebase-applet-config.json';

/**
 * ============================================================================
 * CONFIGURACIÓN DE FIREBASE Y AISLAMIENTO DE DATOS (appCompras)
 * ============================================================================
 * Por defecto se cargan las credenciales de `firebase-applet-config.json`.
 * Si deseas usar tu propio proyecto de Firebase manualmente, rellena
 * `CUSTOM_FIREBASE_CONFIG` (o edita `firebase-applet-config.json`).
 * La sesión de Google y los datos de Firestore se persisten en IndexedDB
 * para permitir abrir y modificar las listas sin conexión a internet.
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

const CUSTOM_FIREBASE_CONFIG: Partial<FirebaseWebConfig> = {
  // apiKey: "",
  // authDomain: "",
  // projectId: "",
  // storageBucket: "",
  // messagingSenderId: "",
  // appId: "",
  // firestoreDatabaseId: "(default)",
};

export const PROD_FIRESTORE_DATABASE_ID = 'dbcompras';
export const DEV_FIRESTORE_DATABASE_ID = 'dbcompras-dev';
export const PREVIOUS_PROD_DATABASE_ID = 'appcompras';
export const PREVIOUS_DEV_DATABASE_ID = 'dev-appcompras';
export const LEGACY_FIRESTORE_DATABASE_ID = 'ai-studio-2a08325e-e034-414b-a7bf-ecfdae9ae348';
export const DEFAULT_FIRESTORE_DATABASE_ID = '(default)';

function isDevelopmentRuntime(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.local') ||
      host.startsWith('ais-dev-')
    ) {
      return true;
    }
  }
  return false;
}

const resolvedProjectId = CUSTOM_FIREBASE_CONFIG.projectId || appletFirebaseConfig.projectId || '';

function resolveFirestoreDatabaseId(): string {
  if (CUSTOM_FIREBASE_CONFIG.firestoreDatabaseId) {
    return CUSTOM_FIREBASE_CONFIG.firestoreDatabaseId;
  }
  const envOverride = (import.meta.env.VITE_FIRESTORE_DATABASE_ID as string | undefined)?.trim();
  if (envOverride) {
    return envOverride;
  }
  if (resolvedProjectId === 'nodal-world-wmn89') {
    return isDevelopmentRuntime() ? DEV_FIRESTORE_DATABASE_ID : PROD_FIRESTORE_DATABASE_ID;
  }
  return appletFirebaseConfig.firestoreDatabaseId || '(default)';
}

const resolvedConfig: FirebaseWebConfig = {
  apiKey: CUSTOM_FIREBASE_CONFIG.apiKey || appletFirebaseConfig.apiKey || '',
  authDomain: CUSTOM_FIREBASE_CONFIG.authDomain || appletFirebaseConfig.authDomain || '',
  projectId: resolvedProjectId,
  storageBucket: CUSTOM_FIREBASE_CONFIG.storageBucket || appletFirebaseConfig.storageBucket || '',
  messagingSenderId: CUSTOM_FIREBASE_CONFIG.messagingSenderId || appletFirebaseConfig.messagingSenderId || '',
  appId: CUSTOM_FIREBASE_CONFIG.appId || appletFirebaseConfig.appId || '',
  firestoreDatabaseId: resolveFirestoreDatabaseId(),
};

/**
 * LISTA BLANCA DE CORREOS AUTORIZADOS (Opcional)
 * - Déjalo vacío (`[]`) para permitir cualquier cuenta de Google verificada
 *   (cada usuario solo ve y modifica sus propios datos aislados por `ownerId`).
 * - Añade correos concretos (ej. `['tu-correo@gmail.com']`) para restringir
 *   el acceso únicamente a esas cuentas. Para máxima seguridad, replica la
 *   misma lista en `firestore.rules` dentro de `isVerified()`.
 */
export const AUTHORIZED_EMAILS: string[] = [];

export function isEmailAuthorized(email: string | null | undefined): boolean {
  if (AUTHORIZED_EMAILS.length === 0) return true;
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return AUTHORIZED_EMAILS.some((allowed) => allowed.trim().toLowerCase() === normalized);
}

/**
 * ESPACIO DE NOMBRES PROPIO (Aislamiento en proyectos Firebase compartidos)
 * Todas las colecciones están prefijadas con `appCompras_` para evitar
 * colisiones con otras aplicaciones en el mismo proyecto.
 */
export const COLLECTIONS = {
  LISTS: 'appCompras_lists',
  PRODUCTS: 'appCompras_products',
  ENTRIES: 'appCompras_entries',
  SETTINGS: 'appCompras_settings',
} as const;

export const isFirebaseConfigured = Boolean(
  resolvedConfig.apiKey &&
    resolvedConfig.projectId &&
    resolvedConfig.projectId !== 'remixed-project-id' &&
    resolvedConfig.appId
);

export const firebaseProjectId = resolvedConfig.projectId;
export const firestoreDatabaseId = resolvedConfig.firestoreDatabaseId || '(default)';
export const isDevDatabase = firestoreDatabaseId === DEV_FIRESTORE_DATABASE_ID;

export interface MigrationSourceDb {
  id: string;
  db: Firestore;
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
const migrationSourceDbs: MigrationSourceDb[] = [];
let googleProvider: GoogleAuthProvider | null = null;
let offlinePersistenceEnabled = false;

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApps()[0] : initializeApp(resolvedConfig);

  // Explicit persistent auth storage so the signed-in session restores offline without network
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
    // Fallback if Firestore was already initialized or IndexedDB is restricted
    db = dbId ? getFirestore(app, dbId) : getFirestore(app);
  }

  // Read-only source databases for one-way copy into the active database:
  // - In dev (dbcompras-dev): read from production (dbcompras), falling back to previous DBs
  // - In prod (dbcompras): read from previous production DB (appcompras), falling back to legacy DB
  if (resolvedConfig.projectId === 'nodal-world-wmn89' && dbId) {
    const candidateIds =
      dbId === DEV_FIRESTORE_DATABASE_ID
        ? [
            PROD_FIRESTORE_DATABASE_ID,
            PREVIOUS_PROD_DATABASE_ID,
            PREVIOUS_DEV_DATABASE_ID,
            LEGACY_FIRESTORE_DATABASE_ID,
            DEFAULT_FIRESTORE_DATABASE_ID,
          ]
        : dbId === PROD_FIRESTORE_DATABASE_ID
          ? [
              PREVIOUS_PROD_DATABASE_ID,
              LEGACY_FIRESTORE_DATABASE_ID,
              PREVIOUS_DEV_DATABASE_ID,
              DEFAULT_FIRESTORE_DATABASE_ID,
            ]
          : [];

    for (const sourceId of candidateIds) {
      if (sourceId === dbId) continue;
      try {
        migrationSourceDbs.push({ id: sourceId, db: getFirestore(app, sourceId) });
      } catch {
        // Ignore unavailable source database handle
      }
    }
  }
}

export { app, auth, db, migrationSourceDbs, googleProvider, offlinePersistenceEnabled };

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
// Startup Connection Check (per Firebase Integration guidelines)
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
if (isFirebaseConfigured) {
  void testConnection();
}

// ============================================================================
// Structured Firestore Error Handling (Mandatory)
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
