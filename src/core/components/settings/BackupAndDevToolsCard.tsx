import React, { useRef, useState } from 'react';
import { Database, Download, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { APP_CONFIG } from '../../config/appConfig';
import {
  firestoreDatabaseId,
  isDevDatabase,
  PROD_FIRESTORE_DATABASE_ID,
} from '../../firebase/config';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import type { BackupInspectionResult } from '../../services/genericBackupService';
import { useAppCore } from '../../store/useAppCore';
import { ConfirmDialog } from '../ConfirmDialog';

interface PendingJsonImport {
  fileName: string;
  text: string;
  summary: string;
}

export interface BackupAndDevToolsCardProps {
  /** Optional 1-based section number automatically assigned by CoreSettingsLayout. */
  sectionNumber?: number;
  /** Section heading without leading number (defaults to "Otros ajustes y mantenimiento"). */
  sectionTitle?: string;
  /** Short domain description for JSON backup export/import. */
  backupDescription?: string;
  /** Builds the full JSON backup string for download. */
  exportBackupJson: () => string;
  /** Pre-validates and summarizes a selected JSON file before showing the confirmation dialog. */
  inspectBackupJson: (jsonText: string) => BackupInspectionResult;
  /** Persists a confirmed JSON backup into Firestore. */
  importBackupJson: (jsonText: string) => Promise<{ ok: boolean; message: string }>;
  /** Whether Prod -> Dev clean copy is available in this runtime. */
  canSyncProdToDev: boolean;
  /** Whether a Prod -> Dev copy is currently running. */
  isSyncingProdToDev: boolean;
  /** Triggers the one-way Prod -> Dev clean copy. */
  syncProdToDev: () => Promise<{ ok: boolean; migrated: number; message: string }>;
  /** Optional dev-only sample data loader. */
  onLoadSampleData?: () => Promise<void>;
  /** Short description for the dev-only sample data button. */
  sampleDataDescription?: string;
}

/**
 * Reusable, domain-agnostic template card:
 * JSON Backup Export/Import + dev-only Production -> Development clean database
 * copy + optional dev-only sample data loader.
 */
export const BackupAndDevToolsCard: React.FC<BackupAndDevToolsCardProps> = ({
  sectionNumber,
  sectionTitle = 'Otros ajustes y mantenimiento',
  backupDescription = 'Exporta o restaura tus datos en formato JSON.',
  exportBackupJson,
  inspectBackupJson,
  importBackupJson,
  canSyncProdToDev,
  isSyncingProdToDev,
  syncProdToDev,
  onLoadSampleData,
  sampleDataDescription = 'Añade datos de ejemplo sin borrar los tuyos.',
}) => {
  const { pushToast } = useAppCore();
  const isOnline = useOnlineStatus();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmSyncProdToDev, setConfirmSyncProdToDev] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingJsonImport | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const handleExport = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `${APP_CONFIG.appName}-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    pushToast({ message: 'Copia de seguridad JSON descargada.', tone: 'success' });
  };

  const handleSelectImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const inspection = inspectBackupJson(text);
      if (!inspection.ok) {
        pushToast({ message: inspection.message, tone: 'error' });
        return;
      }
      setPendingImport({
        fileName: file.name,
        text,
        summary: inspection.summary,
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    const payload = pendingImport;
    setPendingImport(null);
    setIsImporting(true);
    try {
      const res = await importBackupJson(payload.text);
      if (!res.ok) {
        pushToast({ message: res.message, tone: 'error' });
      }
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <section aria-labelledby="settings-other-heading" className="space-y-2.5">
      <div>
        <h2 id="settings-other-heading" className="text-sm sm:text-base font-bold text-slate-900">
          {typeof sectionNumber === 'number' ? `${sectionNumber}. ${sectionTitle}` : sectionTitle}
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          {isDevDatabase
            ? 'Copias de seguridad JSON y herramientas de desarrollo.'
            : 'Copias de seguridad JSON para exportar o restaurar tus datos.'}
        </p>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-xs p-4 space-y-4">
        {/* Backup Export / Import */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-slate-700">Copia de seguridad (JSON)</p>
            <p className="text-[11px] text-slate-500">{backupDescription}</p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-accent-600" />
              <span>Exportar JSON</span>
            </button>
            <button
              type="button"
              disabled={!isOnline || isImporting}
              title={
                !isOnline
                  ? 'Conéctate a internet para importar una copia de seguridad'
                  : 'Importar datos desde un archivo JSON'
              }
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:bg-slate-100 disabled:text-slate-400 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              {isImporting ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-500" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span>{isImporting ? 'Importando...' : 'Importar JSON'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleSelectImportFile(e)}
              className="hidden"
            />
          </div>
        </div>

        {/* Dev-only: Clean copy from Production -> Development */}
        {isDevDatabase && canSyncProdToDev && (
          <div className="pt-3.5 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-slate-700">
                  Copiar datos de producción a desarrollo
                </p>
                <p className="text-[11px] text-slate-500">
                  Limpia <span className="font-mono">{firestoreDatabaseId}</span> y copia
                  exactamente los datos de{' '}
                  <span className="font-mono">{PROD_FIRESTORE_DATABASE_ID}</span> sin modificar
                  producción.
                </p>
              </div>
              <button
                type="button"
                disabled={!isOnline || isSyncingProdToDev}
                onClick={() => setConfirmSyncProdToDev(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 disabled:bg-slate-200 disabled:text-slate-400 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSyncingProdToDev ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Database className="w-3.5 h-3.5" />
                )}
                <span>{isSyncingProdToDev ? 'Copiando...' : 'Copiar ahora'}</span>
              </button>
            </div>
            {syncFeedback && (
              <p
                className={`text-[11px] rounded-lg px-2.5 py-1.5 ${
                  syncFeedback.ok
                    ? 'bg-accent-50 text-accent-800 border border-accent-200/70'
                    : 'bg-slate-50 text-slate-600 border border-slate-200'
                }`}
              >
                {syncFeedback.message}
              </p>
            )}
          </div>
        )}

        {/* Dev-only: Optional Sample Data Loader */}
        {isDevDatabase && onLoadSampleData && (
          <div className="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-slate-700">Datos de prueba</p>
              <p className="text-[11px] text-slate-500">{sampleDataDescription}</p>
            </div>
            <button
              type="button"
              onClick={() => void onLoadSampleData()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>Cargar ejemplo</span>
            </button>
          </div>
        )}
      </div>

      {/* Confirmation dialog before importing JSON into the active database */}
      <ConfirmDialog
        open={Boolean(pendingImport)}
        title={`¿Importar copia en ${firestoreDatabaseId}?`}
        description={
          pendingImport
            ? `Se importarán ${pendingImport.summary} desde "${pendingImport.fileName}" en la base de datos ${firestoreDatabaseId} (${isDevDatabase ? 'desarrollo' : 'PRODUCCIÓN'}). Los elementos coincidentes se actualizarán sin borrar los demás.`
            : ''
        }
        confirmLabel="Importar ahora"
        onCancel={() => setPendingImport(null)}
        onConfirm={() => void handleConfirmImport()}
      />

      {isDevDatabase && (
        <ConfirmDialog
          open={confirmSyncProdToDev}
          title="¿Reemplazar desarrollo con producción?"
          description={`Se limpiarán todos los datos actuales de ${firestoreDatabaseId} (incluidos registros de prueba o extra) y se copiarán exactamente los datos de ${PROD_FIRESTORE_DATABASE_ID}. La base de producción no se modificará.`}
          confirmLabel="Limpiar y copiar"
          onCancel={() => setConfirmSyncProdToDev(false)}
          onConfirm={async () => {
            setConfirmSyncProdToDev(false);
            setSyncFeedback(null);
            const res = await syncProdToDev();
            setSyncFeedback({ ok: res.ok && res.migrated > 0, message: res.message });
          }}
        />
      )}
    </section>
  );
};
