import { APP_CONFIG } from '../../../core/config/appConfig';
import type { HistorySortMode, SortMode } from '../types/shopping';

const SORT_PREFS_STORAGE_KEY = `${APP_CONFIG.storagePrefix}sort_prefs_v1`;

type SortPrefsMap = Record<string, string>;

function readPrefsMap(): SortPrefsMap {
  try {
    const raw = localStorage.getItem(SORT_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SortPrefsMap) : {};
  } catch {
    return {};
  }
}

function writePrefsMap(next: SortPrefsMap): void {
  try {
    localStorage.setItem(SORT_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function getSavedSort(scopeKey: string, fallback: SortMode = 'updatedAt'): SortMode {
  const value = readPrefsMap()[scopeKey];
  if (value === 'alpha' || value === 'updatedAt') {
    return value;
  }
  return fallback;
}

export function saveSort(scopeKey: string, mode: SortMode): void {
  const current = readPrefsMap();
  current[scopeKey] = mode;
  writePrefsMap(current);
}

export function getSavedHistorySort(): HistorySortMode {
  const value = readPrefsMap()['history'];
  if (value === 'lastCheckedAt' || value === 'updatedAt' || value === 'alpha') {
    return value;
  }
  return 'lastCheckedAt';
}

export function saveHistorySort(mode: HistorySortMode): void {
  const current = readPrefsMap();
  current['history'] = mode;
  writePrefsMap(current);
}
