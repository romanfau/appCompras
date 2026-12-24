import { APP_CONFIG } from '../../../core/config/appConfig';
import type { HistorySortMode, SortMode, ViewTab } from '../types/shopping';

const LAST_VIEW_STORAGE_KEY = `${APP_CONFIG.storagePrefix}last_view_v1`;
const SORT_PREFS_STORAGE_KEY = `${APP_CONFIG.storagePrefix}sort_prefs_v1`;
const LAST_ADD_LISTS_STORAGE_KEY = `${APP_CONFIG.storagePrefix}last_add_lists_v1`;

export type PersistedView =
  | { tab: 'todo' }
  | { tab: 'favorites' }
  | { tab: 'list'; listId: string };

type SortPrefsMap = Record<string, string>;

export function loadLastView(): { tab: ViewTab; listId: string | null } {
  try {
    const raw = localStorage.getItem(LAST_VIEW_STORAGE_KEY);
    if (!raw) return { tab: 'todo', listId: null };
    const parsed = JSON.parse(raw) as Partial<PersistedView>;
    if (parsed.tab === 'list' && typeof parsed.listId === 'string' && parsed.listId.trim()) {
      return { tab: 'list', listId: parsed.listId };
    }
    if (parsed.tab === 'favorites') {
      return { tab: 'favorites', listId: null };
    }
    return { tab: 'todo', listId: null };
  } catch {
    return { tab: 'todo', listId: null };
  }
}

export function saveLastView(view: PersistedView): void {
  try {
    localStorage.setItem(LAST_VIEW_STORAGE_KEY, JSON.stringify(view));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function readSortPrefsMap(): SortPrefsMap {
  try {
    const raw = localStorage.getItem(SORT_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SortPrefsMap) : {};
  } catch {
    return {};
  }
}

function writeSortPrefsMap(next: SortPrefsMap): void {
  try {
    localStorage.setItem(SORT_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function getSavedSort(scopeKey: string, fallback: SortMode = 'updatedAt'): SortMode {
  const value = readSortPrefsMap()[scopeKey];
  if (value === 'alpha' || value === 'updatedAt') {
    return value;
  }
  return fallback;
}

export function saveSort(scopeKey: string, mode: SortMode): void {
  const current = readSortPrefsMap();
  current[scopeKey] = mode;
  writeSortPrefsMap(current);
}

export function getSavedHistorySort(): HistorySortMode {
  const value = readSortPrefsMap()['history'];
  if (value === 'lastCheckedAt' || value === 'updatedAt' || value === 'alpha') {
    return value;
  }
  return 'lastCheckedAt';
}

export function saveHistorySort(mode: HistorySortMode): void {
  const current = readSortPrefsMap();
  current['history'] = mode;
  writeSortPrefsMap(current);
}

export function getSavedAddListIds(): string[] {
  try {
    const raw = localStorage.getItem(LAST_ADD_LISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  } catch {
    return [];
  }
}

export function saveAddListIds(listIds: readonly string[]): void {
  try {
    const clean = listIds.filter((id) => typeof id === 'string' && id.trim().length > 0);
    if (clean.length === 0) return;
    localStorage.setItem(LAST_ADD_LISTS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
