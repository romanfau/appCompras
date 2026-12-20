import { collectionName } from '../../../core/firebase/config';

/**
 * Domain-specific Firestore collection names for the Shopping feature,
 * built dynamically from `APP_CONFIG.collectionPrefix`.
 */
export const SHOPPING_COLLECTIONS = {
  LISTS: collectionName('lists'),
  PRODUCTS: collectionName('products'),
  ENTRIES: collectionName('entries'),
  SETTINGS: collectionName('settings'),
} as const;
