import React from 'react';
import { ShoppingCart } from 'lucide-react';
import { CoreSettingsLayout, SettingsSection } from '../../../core/components/settings/CoreSettingsLayout';
import { SHOPPING_COLLECTIONS } from '../config/collections';
import { useShoppingStore } from '../store/useShoppingStore';
import { CatalogManagerSection } from './settings/CatalogManagerSection';
import { LocationsManagerSection } from './settings/LocationsManagerSection';

const COLLECTION_LIST = Object.values(SHOPPING_COLLECTIONS);

/**
 * Shopping Settings view built declaratively on top of the reusable
 * `<CoreSettingsLayout />` 3-card shell:
 *   - Cuenta, Aplicación y Apariencia (core)
 *   - Gestión de Compras (Ubicaciones + Catálogo subcards)
 *   - Respaldo y Mantenimiento (core)
 */
export const SettingsView: React.FC = () => {
  const {
    lists,
    products,
    offlinePendingCount,
    isSyncingOfflineQueue,
    syncOfflineQueueNow,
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
      offlineQueue={{
        pendingCount: offlinePendingCount,
        isSyncing: isSyncingOfflineQueue,
        onSyncNow: syncOfflineQueueNow,
      }}
      sections={[
        () => (
          <SettingsSection
            key="shopping"
            id="settings-shopping-heading"
            icon={<ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5 text-accent-600 shrink-0" />}
            title="Gestión de Compras"
            subtitle="Administra tus ubicaciones/tiendas y la memoria completa del catálogo de productos."
            headerRight={
              <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200/80 px-2.5 py-1 rounded-lg tabular-nums shrink-0">
                {lists.length} {lists.length === 1 ? 'ubicación' : 'ubicaciones'} ·{' '}
                {products.length} {products.length === 1 ? 'producto' : 'productos'}
              </span>
            }
          >
            <LocationsManagerSection />
            <CatalogManagerSection />
          </SettingsSection>
        ),
      ]}
      backup={{
        backupDescription:
          'Descarga en un archivo JSON tus ubicaciones, catálogo, favoritos y listas pendientes.',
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
