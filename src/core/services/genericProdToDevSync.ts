import {
  collection,
  doc,
  getDocs,
  query,
  where,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { isDevelopmentRuntime } from '../config/appConfig';
import {
  DEV_FIRESTORE_DATABASE_ID,
  firestoreDatabaseId,
  isDevDatabase,
  isTransientFirestoreUnavailable,
  PROD_FIRESTORE_DATABASE_ID,
  type ProdSyncSourceDb,
} from '../firebase/config';
import { commitChunkedBatches, type BatchWriteOp } from '../firebase/firestoreHelpers';

export interface ProdToDevSyncResult {
  ok: boolean;
  migrated: number;
  message: string;
  transientError?: boolean;
}

export interface ProdToDevWriteStage<TContext> {
  /** Logical identifier for this stage (used for counts summary). */
  name: string;
  /** Builds the Firestore batch operations for this stage using the source snapshots and shared context. */
  buildOps: (params: {
    uid: string;
    targetDb: Firestore;
    sourceDocs: Record<string, QueryDocumentSnapshot[]>;
    context: TContext;
  }) => { ops: BatchWriteOp[]; count: number; subCounts?: Record<string, number> };
}

export interface GenericProdToDevSyncOptions<TContext> {
  uid: string;
  targetDb: Firestore;
  source: ProdSyncSourceDb;
  /** Collection names to read from production (filtered by ownerId == uid). */
  collectionsToRead: readonly string[];
  /**
   * Ordered delete stages to wipe development cleanly while respecting
   * referential integrity (e.g. child collections first, parents second).
   */
  deleteStages: ReadonlyArray<readonly string[]>;
  /**
   * Ordered write stages committed sequentially with `awaitServerAck: true`
   * so parent documents exist before child documents validate `existsAfter`.
   */
  writeStages: ReadonlyArray<ProdToDevWriteStage<TContext>>;
  /** Creates mutable context shared across write stages (e.g. ID remap tables). */
  createContext: () => TContext;
  /** Optional post-copy hook (e.g. updating per-user settings document). */
  afterSync?: (params: {
    uid: string;
    targetDb: Firestore;
    source: ProdSyncSourceDb;
    context: TContext;
  }) => Promise<void>;
  /** Formats the user-facing success summary message. */
  formatSummary: (params: {
    counts: Record<string, number>;
    targetDbId: string;
    sourceDbId: string;
  }) => string;
  /** Optional owner field name (defaults to 'ownerId'). */
  ownerField?: string;
  /** Timeout for reading production snapshot (defaults to 12000ms). */
  readTimeoutMs?: number;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

/**
 * ============================================================================
 * GENERIC ONE-WAY PRODUCTION -> DEVELOPMENT CLONE ENGINE (/core/services)
 * ============================================================================
 * Enforces strict compile- and runtime-level safety invariants so Production
 * is strictly read-only and NEVER modified:
 * 1. Refuses to execute outside `isDevelopmentRuntime()`.
 * 2. Refuses unless active target DB is `DEV_FIRESTORE_DATABASE_ID`.
 * 3. Refuses unless source handle is `PROD_FIRESTORE_DATABASE_ID` and distinct from `targetDb`.
 * 4. Reads Production completely BEFORE touching Development; aborts if Production is empty.
 * 5. Wipes Development in referentially safe stages, writes sanitized copies in ordered
 *    server-ACKed chunked batches, and runs optional post-sync cleanup.
 */
export async function runProdToDevSync<TContext>(
  options: GenericProdToDevSyncOptions<TContext>
): Promise<ProdToDevSyncResult> {
  const {
    uid,
    targetDb,
    source,
    collectionsToRead,
    deleteStages,
    writeStages,
    createContext,
    afterSync,
    formatSummary,
    ownerField = 'ownerId',
    readTimeoutMs = 12000,
  } = options;

  // Hard safety invariant: strictly one-way Prod -> Dev inside dev runtime only
  if (
    !isDevelopmentRuntime() ||
    !isDevDatabase ||
    firestoreDatabaseId !== DEV_FIRESTORE_DATABASE_ID ||
    source.id !== PROD_FIRESTORE_DATABASE_ID ||
    targetDb === source.db
  ) {
    return {
      ok: false,
      migrated: 0,
      message: 'La copia de producción a desarrollo solo está permitida en el entorno de desarrollo.',
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      migrated: 0,
      message: 'Conéctate a internet para copiar los datos.',
    };
  }

  try {
    // 1. Read Production snapshot completely BEFORE wiping Development
    const prodSnaps = await withTimeout(
      Promise.all(
        collectionsToRead.map((colName) =>
          getDocs(query(collection(source.db, colName), where(ownerField, '==', uid)))
        )
      ),
      readTimeoutMs
    );

    const sourceDocs: Record<string, QueryDocumentSnapshot[]> = {};
    let totalProdDocs = 0;
    collectionsToRead.forEach((colName, idx) => {
      const docs = prodSnaps[idx].docs;
      sourceDocs[colName] = docs;
      totalProdDocs += docs.length;
    });

    if (totalProdDocs === 0) {
      return {
        ok: true,
        migrated: 0,
        message: `La base de producción (${source.id}) está vacía; no se han borrado los datos de desarrollo.`,
      };
    }

    // 2. Read current Development collections to wipe cleanly
    const uniqueDeleteCols = Array.from(new Set(deleteStages.flat()));
    const devSnaps = await Promise.all(
      uniqueDeleteCols.map((colName) =>
        getDocs(query(collection(targetDb, colName), where(ownerField, '==', uid)))
      )
    );
    const devDocsByCol: Record<string, QueryDocumentSnapshot[]> = {};
    uniqueDeleteCols.forEach((colName, idx) => {
      devDocsByCol[colName] = devSnaps[idx].docs;
    });

    // 3. Wipe Development in ordered referential-integrity delete stages
    for (const stageCols of deleteStages) {
      const deleteOps: BatchWriteOp[] = [];
      for (const colName of stageCols) {
        const docs = devDocsByCol[colName] ?? [];
        for (const d of docs) {
          deleteOps.push((batch) => batch.delete(doc(targetDb, colName, d.id)));
        }
      }
      await commitChunkedBatches(targetDb, deleteOps, { awaitServerAck: true });
    }

    // 4. Write sanitized documents in ordered server-ACKed stages
    const context = createContext();
    const counts: Record<string, number> = {};
    let totalMigrated = 0;

    for (const stage of writeStages) {
      const result = stage.buildOps({ uid, targetDb, sourceDocs, context });
      await commitChunkedBatches(targetDb, result.ops, { awaitServerAck: true });
      counts[stage.name] = result.count;
      if (result.subCounts) {
        Object.entries(result.subCounts).forEach(([k, v]) => {
          counts[k] = v;
        });
      }
      totalMigrated += result.count;
    }

    // 5. Optional post-sync hook (e.g. clean up per-user settings document)
    if (afterSync) {
      await afterSync({ uid, targetDb, source, context });
    }

    return {
      ok: true,
      migrated: totalMigrated,
      message: formatSummary({
        counts,
        targetDbId: firestoreDatabaseId,
        sourceDbId: source.id,
      }),
    };
  } catch (err) {
    const transient = isTransientFirestoreUnavailable(err);
    return {
      ok: false,
      migrated: 0,
      transientError: transient,
      message: transient
        ? `La base de datos ${firestoreDatabaseId} o ${source.id} no responde en este momento. Inténtalo en un par de minutos.`
        : `No se pudieron copiar los datos desde ${source.id}.`,
    };
  }
}
