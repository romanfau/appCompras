import type {
  CatalogProduct,
  EnrichedEntry,
  ListEntry,
  ShoppingList,
  SortMode,
} from '../types/shopping';
import { compareAlphaEs, formatProductDisplay, normalizeProductName } from './normalize';

/**
 * Pure selector returning enriched, filtered, and sorted pending entries for
 * either "Todo" (`activeListId === null`) or a specific real location.
 * Shared by ShoppingListView and plain-text clipboard export so both always
 * reflect the exact same visible items and order.
 */
export function selectVisibleEntries(params: {
  lists: readonly ShoppingList[];
  products: readonly CatalogProduct[];
  entries: readonly ListEntry[];
  activeListId: string | null;
  searchFilter: string;
  sortMode: SortMode;
}): EnrichedEntry[] {
  const { lists, products, entries, activeListId, searchFilter, sortMode } = params;
  const productMap = new Map(products.map((p) => [p.id, p]));
  const listMap = new Map(lists.map((l) => [l.id, l]));
  const normFilter = normalizeProductName(searchFilter);

  const result: EnrichedEntry[] = [];
  for (const entry of entries) {
    if (activeListId && entry.listId !== activeListId) continue;
    const product = productMap.get(entry.productId);
    const list = listMap.get(entry.listId);
    // Strict rule: entries must belong to an existing real list and valid catalog product
    if (!product || !list) continue;

    if (normFilter) {
      const matchesProd = product.normalizedName.includes(normFilter);
      const matchesList = normalizeProductName(list.name).includes(normFilter);
      const matchesComment =
        Boolean(entry.comment) && normalizeProductName(entry.comment).includes(normFilter);
      if (!matchesProd && !matchesList && !matchesComment) continue;
    }

    result.push({ entry, product, list });
  }

  result.sort((a, b) => {
    if (sortMode === 'alpha') {
      const cmp = compareAlphaEs(a.product.name, b.product.name);
      if (cmp !== 0) return cmp;
      return compareAlphaEs(a.list.name, b.list.name);
    }
    const aMod = Math.max(a.entry.updatedAt, a.product.updatedAt);
    const bMod = Math.max(b.entry.updatedAt, b.product.updatedAt);
    return bMod - aMod;
  });

  return result;
}

/**
 * Formats the currently visible pending shopping entries as clean plain text
 * ready to paste into WhatsApp, Notes, or messaging apps.
 * - Single location: `Location (N)` followed by `- Product (qty)`.
 * - Todo view: groups entries by location in the user's configured list order,
 *   preserving each location's current item sort order.
 */
export function formatShoppingListAsText(params: {
  activeList: ShoppingList | null;
  lists: readonly ShoppingList[];
  items: readonly EnrichedEntry[];
  searchFilter?: string;
}): string {
  const { activeList, lists, items, searchFilter } = params;
  if (items.length === 0) return '';

  const trimmedFilter = searchFilter?.trim() ?? '';
  const filterSuffix = trimmedFilter ? ` · "${trimmedFilter}"` : '';

  const formatLine = (item: EnrichedEntry): string => {
    const base = `- ${formatProductDisplay(item.product.name, item.entry.quantity).fullLabel}`;
    const comment = item.entry.comment?.trim();
    return comment ? `${base} — ${comment}` : base;
  };

  if (activeList) {
    const header = `${activeList.name} (${items.length}${filterSuffix})`;
    const lines = items.map(formatLine);
    return [header, ...lines].join('\n');
  }

  const grouped = new Map<string, EnrichedEntry[]>();
  for (const item of items) {
    let bucket = grouped.get(item.list.id);
    if (!bucket) {
      bucket = [];
      grouped.set(item.list.id, bucket);
    }
    bucket.push(item);
  }

  const sections: string[] = [`Lista de la compra (${items.length}${filterSuffix})`];
  for (const loc of lists) {
    const bucket = grouped.get(loc.id);
    if (!bucket || bucket.length === 0) continue;
    const lines = bucket.map(formatLine);
    sections.push([`${loc.name} (${bucket.length})`, ...lines].join('\n'));
  }

  return sections.join('\n\n');
}
