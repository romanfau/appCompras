export type SortMode = 'updatedAt' | 'alpha';
export type HistorySortMode = 'lastCheckedAt' | 'updatedAt' | 'alpha';
export type ViewTab = 'todo' | 'list' | 'favorites' | 'settings';

export interface ShoppingList {
  id: string;
  ownerId: string;
  name: string;
  color: string;
  order: number;
  createdAt: number; // Unix ms for unified UI sorting
  updatedAt: number;
}

export interface CatalogProduct {
  id: string;
  ownerId: string;
  name: string;
  normalizedName: string;
  isFavorite: boolean;
  lastCheckedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ListEntry {
  id: string;
  ownerId: string;
  listId: string;
  productId: string;
  quantity: string;
  createdAt: number;
  updatedAt: number;
}

export interface UserSettings {
  defaultSort: SortMode;
  seededDefaults: boolean;
}

export interface EnrichedEntry {
  entry: ListEntry;
  product: CatalogProduct;
  list: ShoppingList;
}

export interface ToastMessage {
  id: string;
  message: string;
  tone?: 'neutral' | 'success' | 'warning' | 'error';
  undoLabel?: string;
  onUndo?: () => void;
}

export interface AppBackupPayload {
  version: string;
  exportedAt: string;
  settings: {
    defaultSort: SortMode;
  };
  lists: Array<{
    id: string;
    name: string;
    color: string;
    order: number;
    createdAt: number;
    updatedAt: number;
  }>;
  products: Array<{
    id: string;
    name: string;
    normalizedName: string;
    isFavorite: boolean;
    lastCheckedAt: number | null;
    createdAt: number;
    updatedAt: number;
  }>;
  entries: Array<{
    id: string;
    listId: string;
    productId: string;
    quantity: string;
    createdAt: number;
    updatedAt: number;
  }>;
}

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.17';

export const LOCATION_COLORS: Array<{ hex: string; label: string }> = [
  { hex: '#059669', label: 'Esmeralda' },
  { hex: '#2563EB', label: 'Azul cobalto' },
  { hex: '#D97706', label: 'Ámbar' },
  { hex: '#DC2626', label: 'Rojo coral' },
  { hex: '#7C3AED', label: 'Violeta' },
  { hex: '#0891B2', label: 'Turquesa' },
  { hex: '#DB2777', label: 'Frambuesa' },
  { hex: '#4F46E5', label: 'Índigo' },
  { hex: '#65A30D', label: 'Oliva' },
  { hex: '#475569', label: 'Pizarra' },
];

export const DEFAULT_LOCATIONS: Array<{ slug: string; name: string; color: string; order: number }> = [
  { slug: 'sanagus', name: 'SanAgus', color: '#059669', order: 0 },
  { slug: 'sejas', name: 'Sejas', color: '#2563EB', order: 1 },
];

// Blueprint validation constants synced verbatim with firebase-blueprint.json
export const FIELD_LIMITS = {
  LIST_NAME_MAX: 60,
  PRODUCT_NAME_MAX: 100,
  QUANTITY_MAX: 40,
  ID_MAX: 128,
  HEX_COLOR_REGEX: /^#[0-9a-fA-F]{6}$/,
  SAFE_ID_REGEX: /^[a-zA-Z0-9_-]+$/,
} as const;
