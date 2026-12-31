import { collectionName } from '../../../core/firebase/config';

/**
 * Domain-specific Firestore collection names for the Shopping feature,
 * built dynamically from `APP_CONFIG.collectionPrefix`.
 */
export const SHOPPING_COLLECTIONS = {
  LISTS: collectionName('lists'),
  PRODUCTS: collectionName('products'),
  ENTRIES: collectionName('entries'),
  CONFIG: collectionName('config'),
} as const;

/**
 * Legacy collection name replaced by `SHOPPING_COLLECTIONS.CONFIG` in v1.5.0.
 * Kept outside `SHOPPING_COLLECTIONS` solely for automatic one-time migration
 * and cleanup of existing documents in both dev and prod databases.
 */
export const LEGACY_SETTINGS_COLLECTION = collectionName('settings');
