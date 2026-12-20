import React from 'react';
import { AccountAndSystemCard } from '../../../core/components/settings/AccountAndSystemCard';
import { BackupAndDevToolsCard } from '../../../core/components/settings/BackupAndDevToolsCard';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import { useShoppingStore } from '../store/useShoppingStore';
import { CatalogManagerSection } from './settings/CatalogManagerSection';
import { LocationsManagerSection } from './settings/LocationsManagerSection';

const COLLECTION_LIST = Object.values(SHOPPING_COLLECTIONS);

/**
 * Settings screen composed from reusable template sections (/core) plus
 * app-specific domain management sections (/features/shopping).
 */
export const SettingsView: React.FC = () => {
  const {
    exportBackupJson,
    inspectBackupJson,
    importBackupJson,
    canSyncProdToDev,
    isSyncingProdToDev,
    syncProdToDev,
    loadSampleData,
  } = useShoppingStore();

  return (
    <div className="space-y-6 max-w-5xl pb-8">
      <AccountAndSystemCard collections={COLLECTION_LIST} />
      <LocationsManagerSection />
      <CatalogManagerSection />
      <BackupAndDevToolsCard
        backupDescription="Exporta o restaura tus ubicaciones, catálogo, favoritos y listas pendientes."
        exportBackupJson={exportBackupJson}
        inspectBackupJson={inspectBackupJson}
        importBackupJson={importBackupJson}
        canSyncProdToDev={canSyncProdToDev}
        isSyncingProdToDev={isSyncingProdToDev}
        syncProdToDev={syncProdToDev}
        onLoadSampleData={loadSampleData}
        sampleDataDescription="Añade productos de ejemplo en SanAgus y Sejas sin borrar los tuyos."
      />
    </div>
  );
};
