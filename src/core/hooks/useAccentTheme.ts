import { useSyncExternalStore } from 'react';
import {
  ACCENT_PRESET_LIST,
  ACCENT_THEMES,
  getDefaultAccentPreset,
  getStoredAccentPreset,
  resetAccentPreset,
  setAccentPreset,
  subscribeAccentTheme,
  type AccentPresetId,
  type AccentThemeDefinition,
} from '../theme/accentThemes';

export function useAccentTheme(): {
  preset: AccentPresetId;
  defaultPreset: AccentPresetId;
  isCustom: boolean;
  theme: AccentThemeDefinition;
  presets: readonly AccentThemeDefinition[];
  setPreset: (next: AccentPresetId) => void;
  resetPreset: () => AccentPresetId;
} {
  const preset = useSyncExternalStore(
    subscribeAccentTheme,
    getStoredAccentPreset,
    getDefaultAccentPreset
  );
  const defaultPreset = getDefaultAccentPreset();

  return {
    preset,
    defaultPreset,
    isCustom: preset !== defaultPreset,
    theme: ACCENT_THEMES[preset] ?? ACCENT_THEMES.emerald,
    presets: ACCENT_PRESET_LIST,
    setPreset: setAccentPreset,
    resetPreset: resetAccentPreset,
  };
}
