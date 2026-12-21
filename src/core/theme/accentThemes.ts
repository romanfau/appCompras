import { APP_CONFIG } from '../config/appConfig';

export type AccentPresetId =
  | 'emerald'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'teal'
  | 'amber'
  | 'rose'
  | 'slate';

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

/**
 * Curated, high-contrast brand accent palettes for the template.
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
  slate: {
    id: 'slate',
    label: 'Pizarra',
    swatch: '#475569',
    shades: {
      50: '#f8fafc',
      100: '#f1f5f9',
      200: '#e2e8f0',
      300: '#cbd5e1',
      400: '#94a3b8',
      500: '#64748b',
      600: '#475569',
      700: '#334155',
      800: '#1e293b',
      900: '#0f172a',
      950: '#020617',
    },
  },
};

export const ACCENT_PRESET_LIST: readonly AccentThemeDefinition[] = Object.values(ACCENT_THEMES);

const ACCENT_STORAGE_KEY = `${APP_CONFIG.storagePrefix}accent_preset_v1`;

type ThemeListener = () => void;
const listeners = new Set<ThemeListener>();

function emitChange(): void {
  listeners.forEach((fn) => fn());
}

export function isValidAccentPreset(value: unknown): value is AccentPresetId {
  return typeof value === 'string' && value in ACCENT_THEMES;
}

export function getDefaultAccentPreset(): AccentPresetId {
  const configured = APP_CONFIG.theme.accentPreset;
  return isValidAccentPreset(configured) ? configured : 'emerald';
}

export function getStoredAccentPreset(): AccentPresetId {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(ACCENT_STORAGE_KEY);
      if (isValidAccentPreset(saved)) {
        return saved;
      }
    }
  } catch {
    // Ignore private-mode storage errors
  }
  return getDefaultAccentPreset();
}

export function hasCustomAccentOverride(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(ACCENT_STORAGE_KEY);
      return isValidAccentPreset(saved) && saved !== getDefaultAccentPreset();
    }
  } catch {
    // Ignore
  }
  return false;
}

export function applyAccentPreset(preset: AccentPresetId): void {
  if (typeof document === 'undefined') return;
  const theme = ACCENT_THEMES[preset] ?? ACCENT_THEMES.emerald;
  const root = document.documentElement;
  root.dataset.accent = theme.id;
  (Object.keys(theme.shades) as AccentShade[]).forEach((shade) => {
    root.style.setProperty(`--accent-${shade}`, theme.shades[shade]);
  });
}

export function initAccentTheme(): AccentPresetId {
  const preset = getStoredAccentPreset();
  applyAccentPreset(preset);
  return preset;
}

export function setAccentPreset(preset: AccentPresetId): void {
  const safePreset = isValidAccentPreset(preset) ? preset : getDefaultAccentPreset();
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
  applyAccentPreset(safePreset);
  emitChange();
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
