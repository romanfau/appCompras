import React from 'react';
import { CoreSettingsLayout } from '../../../core/components/settings/CoreSettingsLayout';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import { useShoppingStore } from '../store/useShoppingStore';
import { CatalogManagerSection } from './settings/CatalogManagerSection';
import { LocationsManagerSection } from './settings/LocationsManagerSection';

const COLLECTION_LIST = Object.values(SHOPPING_COLLECTIONS);

/**
 * Shopping Settings view built declaratively on top of the reusable
 * `<CoreSettingsLayout />` template shell.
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
    <CoreSettingsLayout
      collections={COLLECTION_LIST}
      sections={[
        (n) => <LocationsManagerSection key="locations" sectionNumber={n} />,
        (n) => <CatalogManagerSection key="catalog" sectionNumber={n} />,
      ]}
      backup={{
        backupDescription:
          'Exporta o restaura tus ubicaciones, catálogo, favoritos y listas pendientes.',
        exportBackupJson,
        inspectBackupJson,
        importBackupJson,
        canSyncProdToDev,
        isSyncingProdToDev,
        syncProdToDev,
        onLoadSampleData: loadSampleData,
        sampleDataDescription:
          'Añade productos de ejemplo en SanAgus y Sejas sin borrar los tuyos.',
      }}
    />
  );
};
