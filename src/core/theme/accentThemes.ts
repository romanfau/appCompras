import { APP_CONFIG } from '../config/appConfig';
import { subscribeCrossTabStorage } from '../sync/offlineLwwQueue';
import { syncDynamicAppIcon } from './dynamicAppIcon';

export type AccentPresetId =
  | 'emerald'
  | 'blue'
  | 'amber'
  | 'violet'
  | 'teal'
  | 'rose'
  | 'indigo'
  | 'black';

export type AccentShade =
  | '50'
  | '100'
  | '200'
  | '300'
  | '400'
  | '500'
  | '600'
  | '700'
  | '800'
  | '900'
  | '950';

export interface AccentThemeDefinition {
  id: AccentPresetId;
  label: string;
  swatch: string;
  shades: Record<AccentShade, string>;
}

export interface AccentToneVariant {
  id: 'light' | 'base' | 'dark';
  label: string;
  hex: string;
}

/**
 * Curated, high-contrast brand accent palettes for the template, ordered to
 * maximize visual separation between adjacent colors.
 * Changing `theme.accentPreset` in `/app.identity.json` switches the default
 * palette for the entire application, and users can also preview/override it
 * locally in Settings.
 */
export const ACCENT_THEMES: Record<AccentPresetId, AccentThemeDefinition> = {
  emerald: {
    id: 'emerald',
    label: 'Esmeralda',
    swatch: '#059669',
    shades: {
      50: '#ecfdf5',
      100: '#d1fae5',
      200: '#a7f3d0',
      300: '#6ee7b7',
      400: '#34d399',
      500: '#10b981',
      600: '#059669',
      700: '#047857',
      800: '#065f46',
      900: '#064e3b',
      950: '#022c22',
    },
  },
  blue: {
    id: 'blue',
    label: 'Azul',
    swatch: '#2563eb',
    shades: {
      50: '#eff6ff',
      100: '#dbeafe',
      200: '#bfdbfe',
      300: '#93c5fd',
      400: '#60a5fa',
      500: '#3b82f6',
      600: '#2563eb',
      700: '#1d4ed8',
      800: '#1e40af',
      900: '#1e3a8a',
      950: '#172554',
    },
  },
  amber: {
    id: 'amber',
    label: 'Ámbar',
    swatch: '#d97706',
    shades: {
      50: '#fffbeb',
      100: '#fef3c7',
      200: '#fde68a',
      300: '#fcd34d',
      400: '#fbbf24',
      500: '#f59e0b',
      600: '#d97706',
      700: '#b45309',
      800: '#92400e',
      900: '#78350f',
      950: '#451a03',
    },
  },
  violet: {
    id: 'violet',
    label: 'Violeta',
    swatch: '#7c3aed',
    shades: {
      50: '#f5f3ff',
      100: '#ede9fe',
      200: '#ddd6fe',
      300: '#c4b5fd',
      400: '#a78bfa',
      500: '#8b5cf6',
      600: '#7c3aed',
      700: '#6d28d9',
      800: '#5b21b6',
      900: '#4c1d95',
      950: '#2e1065',
    },
  },
  teal: {
    id: 'teal',
    label: 'Turquesa',
    swatch: '#0d9488',
    shades: {
      50: '#f0fdfa',
      100: '#ccfbf1',
      200: '#99f6e4',
      300: '#5eead4',
      400: '#2dd4bf',
      500: '#14b8a6',
      600: '#0d9488',
      700: '#0f766e',
      800: '#115e59',
      900: '#134e4a',
      950: '#042f2e',
    },
  },
  rose: {
    id: 'rose',
    label: 'Rosa',
    swatch: '#e11d48',
    shades: {
      50: '#fff1f2',
      100: '#ffe4e6',
      200: '#fecdd3',
      300: '#fda4af',
      400: '#fb7185',
      500: '#f43f5e',
      600: '#e11d48',
      700: '#be123c',
      800: '#9f1239',
      900: '#881337',
      950: '#4c0519',
    },
  },
  indigo: {
    id: 'indigo',
    label: 'Índigo',
    swatch: '#4f46e5',
    shades: {
      50: '#eef2ff',
      100: '#e0e7ff',
      200: '#c7d2fe',
      300: '#a5b4fc',
      400: '#818cf8',
      500: '#6366f1',
      600: '#4f46e5',
      700: '#4338ca',
      800: '#3730a3',
      900: '#312e81',
      950: '#1e1b4b',
    },
  },
  black: {
    id: 'black',
    label: 'Negro',
    swatch: '#171717',
    shades: {
      50: '#fafafa',
      100: '#f5f5f5',
      200: '#e5e5e5',
      300: '#d4d4d4',
      400: '#d4d4d4',
      500: '#404040',
      600: '#171717',
      700: '#0a0a0a',
      800: '#0a0a0a',
      900: '#050505',
      950: '#000000',
    },
  },
};

export const ACCENT_PRESET_LIST: readonly AccentThemeDefinition[] = Object.values(ACCENT_THEMES);

/**
 * Returns 3 high-contrast tone variants for any accent family so apps with
 * more categories/items than base colors can differentiate them cleanly while
 * keeping text and badges legible on both light and white surfaces.
 */
export function getAccentToneVariants(presetId: AccentPresetId): readonly AccentToneVariant[] {
  const theme = ACCENT_THEMES[presetId];
  if (presetId === 'black') {
    return [
      { id: 'light', label: 'Gris medio', hex: '#737373' },
      { id: 'dark', label: 'Carbón', hex: '#404040' },
      { id: 'base', label: 'Negro', hex: theme.swatch },
    ];
  }
  return [
    { id: 'light', label: 'Claro', hex: theme.shades['500'] },
    { id: 'base', label: 'Base', hex: theme.shades['600'] },
    { id: 'dark', label: 'Oscuro', hex: theme.shades['800'] },
  ];
}

/**
 * Resolves the accent preset family that owns a given hex color (matching
 * either its base swatch or any of its tone variants).
 */
export function findAccentPresetByHex(hex: string): AccentPresetId | null {
  const normalized = hex.trim().toLowerCase();
  for (const theme of ACCENT_PRESET_LIST) {
    if (theme.swatch.toLowerCase() === normalized) {
      return theme.id;
    }
    const tones = getAccentToneVariants(theme.id);
    if (tones.some((t) => t.hex.toLowerCase() === normalized)) {
      return theme.id;
    }
  }
  return null;
}

export const ACCENT_STORAGE_KEY = `${APP_CONFIG.storagePrefix}accent_preset_v1`;

type ThemeListener = () => void;
type AccentPersistenceHandler = (preset: AccentPresetId) => void;

const listeners = new Set<ThemeListener>();
let persistenceHandler: AccentPersistenceHandler | null = null;
let crossTabListenerAttached = false;

function emitChange(): void {
  listeners.forEach((fn) => fn());
}

export function isValidAccentPreset(value: unknown): value is AccentPresetId {
  return typeof value === 'string' && value in ACCENT_THEMES;
}

export function normalizeAccentPreset(value: unknown): AccentPresetId | null {
  if (isValidAccentPreset(value)) return value;
  // Smooth upgrade path for devices that previously selected removed 'slate'
  if (value === 'slate') return 'black';
  return null;
}

export function getDefaultAccentPreset(): AccentPresetId {
  const configured = APP_CONFIG.theme.accentPreset;
  return normalizeAccentPreset(configured) ?? 'emerald';
}

export function getStoredAccentPreset(): AccentPresetId {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = normalizeAccentPreset(localStorage.getItem(ACCENT_STORAGE_KEY));
      if (saved) {
        return saved;
      }
    }
  } catch {
    // Ignore private-mode storage errors
  }
  return getDefaultAccentPreset();
}

function writeLocalAccentPreset(safePreset: AccentPresetId): void {
  try {
    if (typeof localStorage !== 'undefined') {
      if (safePreset === getDefaultAccentPreset()) {
        localStorage.removeItem(ACCENT_STORAGE_KEY);
      } else {
        localStorage.setItem(ACCENT_STORAGE_KEY, safePreset);
      }
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function applyAccentPreset(preset: AccentPresetId): void {
  if (typeof document === 'undefined') return;
  const theme = ACCENT_THEMES[preset] ?? ACCENT_THEMES.emerald;
  const root = document.documentElement;
  root.dataset.accent = theme.id;
  (Object.keys(theme.shades) as AccentShade[]).forEach((shade) => {
    root.style.setProperty(`--accent-${shade}`, theme.shades[shade]);
  });
  void syncDynamicAppIcon(theme.swatch, theme.id === getDefaultAccentPreset());
}

export function initAccentTheme(): AccentPresetId {
  const preset = getStoredAccentPreset();
  applyAccentPreset(preset);
  if (!crossTabListenerAttached && typeof window !== 'undefined') {
    crossTabListenerAttached = true;
    subscribeCrossTabStorage([ACCENT_STORAGE_KEY], () => {
      const synced = getStoredAccentPreset();
      applyAccentPreset(synced);
      emitChange();
    });
  }
  return preset;
}

/**
 * Registers an optional cloud persistence callback invoked only when the user
 * explicitly changes or resets the accent preset (never on remote cloud sync).
 */
export function registerAccentPersistenceHandler(
  handler: AccentPersistenceHandler | null
): () => void {
  persistenceHandler = handler;
  return () => {
    if (persistenceHandler === handler) {
      persistenceHandler = null;
    }
  };
}

/**
 * Applies a remote cloud-synced accent preset to the local cache and DOM
 * without triggering the cloud persistence handler (preventing write loops).
 */
export function syncAccentPresetFromCloud(value: unknown): AccentPresetId | null {
  const safePreset = normalizeAccentPreset(value);
  if (!safePreset) return null;

  const currentStored = getStoredAccentPreset();
  const currentDom =
    typeof document !== 'undefined' ? document.documentElement.dataset.accent : undefined;
  if (currentStored === safePreset && currentDom === safePreset) {
    return safePreset;
  }

  writeLocalAccentPreset(safePreset);
  applyAccentPreset(safePreset);
  emitChange();
  return safePreset;
}

export function setAccentPreset(preset: AccentPresetId): void {
  const safePreset = isValidAccentPreset(preset) ? preset : getDefaultAccentPreset();
  writeLocalAccentPreset(safePreset);
  applyAccentPreset(safePreset);
  emitChange();
  persistenceHandler?.(safePreset);
}

export function resetAccentPreset(): AccentPresetId {
  const fallback = getDefaultAccentPreset();
  setAccentPreset(fallback);
  return fallback;
}

export function subscribeAccentTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
