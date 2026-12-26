import {
  ACCENT_PRESET_LIST,
  getAccentToneVariants,
  type AccentPresetId,
} from '../../../core/theme/accentThemes';

export { APP_VERSION } from '../../../core/config/appConfig';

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
  comment: string;
  createdAt: number;
  updatedAt: number;
}

export type PersistedView =
  | { tab: 'todo' }
  | { tab: 'favorites' }
  | { tab: 'list'; listId: string };

export type SortPrefsMap = Record<string, SortMode | HistorySortMode>;

export interface UserSettings {
  seededDefaults: boolean;
  accentPreset: AccentPresetId;
  sortPrefs: SortPrefsMap;
  lastAddListIds: string[];
  lastView: PersistedView;
}

export interface UserSettingsPresence {
  accentPreset: boolean;
  sortPrefs: boolean;
  lastAddListIds: boolean;
  lastView: boolean;
}

export interface UserSettingsSnapshotMeta {
  exists: boolean;
  hasLegacyDefaultSort: boolean;
  needsBackfill: boolean;
  present: UserSettingsPresence;
}

export interface EnrichedEntry {
  entry: ListEntry;
  product: CatalogProduct;
  list: ShoppingList;
}

export interface LocationColorOption {
  id: AccentPresetId;
  hex: string;
  label: string;
}

/**
 * Unified 8-color location palette matching `ACCENT_PRESET_LIST` in exact
 * colors and high-contrast order. When more than 8 locations exist, tone
 * variants from `getAccentToneVariants()` differentiate additional lists.
 */
export const LOCATION_COLORS: readonly LocationColorOption[] = ACCENT_PRESET_LIST.map((theme) => ({
  id: theme.id,
  hex: theme.swatch,
  label: theme.label,
}));

/**
 * Picks the next visually distinct color for a new location:
 * 1. First assigns unused base colors from the 8 unified presets in order.
 * 2. Once all 8 base colors are used, assigns unused dark/light tone variants
 *    from those same color families.
 */
export function pickNextLocationColor(existingColors: readonly string[]): string {
  const used = new Set(existingColors.map((c) => c.trim().toLowerCase()));

  for (const base of LOCATION_COLORS) {
    if (!used.has(base.hex.toLowerCase())) {
      return base.hex;
    }
  }

  for (const toneId of ['dark', 'light'] as const) {
    for (const base of LOCATION_COLORS) {
      const variant = getAccentToneVariants(base.id).find((t) => t.id === toneId);
      if (variant && !used.has(variant.hex.toLowerCase())) {
        return variant.hex;
      }
    }
  }

  return LOCATION_COLORS[existingColors.length % LOCATION_COLORS.length].hex;
}

export const DEFAULT_LOCATIONS: Array<{ slug: string; name: string; color: string; order: number }> = [
  { slug: 'sanagus', name: 'SanAgus', color: '#059669', order: 0 },
  { slug: 'sejas', name: 'Sejas', color: '#2563eb', order: 1 },
];

// Blueprint validation constants synced verbatim with firebase-blueprint.json & firestore.rules
export const FIELD_LIMITS = {
  LIST_NAME_MAX: 60,
  PRODUCT_NAME_MAX: 100,
  QUANTITY_MAX: 40,
  COMMENT_MAX: 160,
  ID_MAX: 128,
  SETTINGS_MAP_MAX: 50,
  SETTINGS_LIST_MAX: 50,
  HEX_COLOR_REGEX: /^#[0-9a-fA-F]{6}$/,
  SAFE_ID_REGEX: /^[a-zA-Z0-9_-]+$/,
} as const;
