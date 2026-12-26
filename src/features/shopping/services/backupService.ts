import { clampPastTimestampMillis } from '../../../core/utils/timeHelpers';
import {
  inspectBackupSections,
  parseBackupEnvelope,
  serializeBackupJson,
  type BackupInspectionResult,
} from '../../../core/services/genericBackupService';
import {
  APP_VERSION,
  FIELD_LIMITS,
  type CatalogProduct,
  type ListEntry,
  type ShoppingList,
} from '../types/shopping';
import {
  makeEntryId,
  makeSafeId,
  normalizeProductName,
  sanitizeComment,
  sanitizeHexColor,
  sanitizeName,
  sanitizeQuantity,
} from '../utils/normalize';

const SHOPPING_BACKUP_SECTIONS = ['lists', 'products', 'entries'] as const;

const SHOPPING_SECTION_LABELS: Record<(typeof SHOPPING_BACKUP_SECTIONS)[number], string> = {
  lists: 'ubicaciones',
  products: 'productos',
  entries: 'pendientes',
};

export function buildBackupJson(params: {
  lists: ShoppingList[];
  products: CatalogProduct[];
  entries: ListEntry[];
}): string {
  return serializeBackupJson(APP_VERSION, {
    lists: params.lists.map((l) => ({
      id: l.id,
      name: l.name,
      color: l.color,
      order: l.order,
      createdAt: l.createdAt,
      updatedAt: l.updatedAt,
    })),
    products: params.products.map((p) => ({
      id: p.id,
      name: p.name,
      normalizedName: p.normalizedName,
      isFavorite: p.isFavorite,
      lastCheckedAt: p.lastCheckedAt,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    })),
    entries: params.entries.map((e) => ({
      id: e.id,
      listId: e.listId,
      productId: e.productId,
      quantity: e.quantity,
      comment: sanitizeComment(e.comment),
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    })),
  });
}

export function inspectShoppingBackupJson(jsonText: string): BackupInspectionResult {
  return inspectBackupSections(jsonText, {
    requiredSections: SHOPPING_BACKUP_SECTIONS,
    sectionLabels: SHOPPING_SECTION_LABELS,
  });
}

export type ParsedBackupResult =
  | {
      ok: true;
      lists: ShoppingList[];
      products: CatalogProduct[];
      entries: ListEntry[];
    }
  | {
      ok: false;
      message: string;
    };

/**
 * Domain adapter on top of `genericBackupService`:
 * Sanitizes, deduplicates, and enforces referential integrity on Shopping lists,
 * catalog products, and active entries. Compatible with legacy backups that
 * included `settings.defaultSort`.
 */
export function parseAndSanitizeBackupJson(params: {
  jsonText: string;
  uid: string;
  existingLists: ShoppingList[];
  existingProducts: CatalogProduct[];
}): ParsedBackupResult {
  const { jsonText, uid, existingLists, existingProducts } = params;

  const envelope = parseBackupEnvelope(jsonText, {
    requiredSections: SHOPPING_BACKUP_SECTIONS,
  });
  if (!envelope.ok) {
    return { ok: false, message: envelope.message };
  }

  const now = Date.now();
  const listIdMap = new Map<string, string>();
  const importedLists: ShoppingList[] = [];
  const seenListNames = new Set<string>();

  envelope.sections.lists.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rawList = item as Record<string, unknown>;
    const name = sanitizeName(String(rawList.name ?? ''), FIELD_LIMITS.LIST_NAME_MAX);
    const norm = normalizeProductName(name);
    if (!name || !norm || seenListNames.has(norm)) return;
    seenListNames.add(norm);
    const existingList = existingLists.find((l) => normalizeProductName(l.name) === norm);
    const newId = existingList ? existingList.id : makeSafeId('lst', uid);
    if (rawList.id !== undefined && rawList.id !== null) {
      listIdMap.set(String(rawList.id), newId);
    }
    importedLists.push({
      id: newId,
      ownerId: uid,
      name,
      color: sanitizeHexColor(String(rawList.color ?? '#059669')),
      order:
        typeof rawList.order === 'number' && Number.isFinite(rawList.order)
          ? Math.max(0, Math.min(10000, Math.floor(rawList.order)))
          : idx,
      createdAt:
        typeof rawList.createdAt === 'number' && Number.isFinite(rawList.createdAt)
          ? rawList.createdAt
          : now,
      updatedAt: now,
    });
  });

  const productIdMap = new Map<string, string>();
  const importedProducts: CatalogProduct[] = [];
  const seenProductNorms = new Set<string>();

  envelope.sections.products.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const rawProd = item as Record<string, unknown>;
    const name = sanitizeName(String(rawProd.name ?? ''), FIELD_LIMITS.PRODUCT_NAME_MAX);
    const norm = normalizeProductName(name);
    if (!name || !norm || seenProductNorms.has(norm)) return;
    seenProductNorms.add(norm);
    const existingProd = existingProducts.find((p) => p.normalizedName === norm);
    const newId = existingProd ? existingProd.id : makeSafeId('prd', uid);
    if (rawProd.id !== undefined && rawProd.id !== null) {
      productIdMap.set(String(rawProd.id), newId);
    }
    importedProducts.push({
      id: newId,
      ownerId: uid,
      name,
      normalizedName: norm,
      isFavorite: Boolean(rawProd.isFavorite),
      lastCheckedAt:
        typeof rawProd.lastCheckedAt === 'number' && Number.isFinite(rawProd.lastCheckedAt)
          ? clampPastTimestampMillis(rawProd.lastCheckedAt)
          : null,
      createdAt:
        typeof rawProd.createdAt === 'number' && Number.isFinite(rawProd.createdAt)
          ? rawProd.createdAt
          : now,
      updatedAt: now,
    });
  });

  const importedEntries: ListEntry[] = [];
  const seenEntryIds = new Set<string>();

  envelope.sections.entries.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const rawEntry = item as Record<string, unknown>;
    if (rawEntry.listId == null || rawEntry.productId == null) return;
    const mappedListId = listIdMap.get(String(rawEntry.listId));
    const mappedProductId = productIdMap.get(String(rawEntry.productId));
    if (!mappedListId || !mappedProductId) return;
    const entryId = makeEntryId(mappedListId, mappedProductId);
    if (seenEntryIds.has(entryId)) return;
    seenEntryIds.add(entryId);
    importedEntries.push({
      id: entryId,
      ownerId: uid,
      listId: mappedListId,
      productId: mappedProductId,
      quantity: sanitizeQuantity(String(rawEntry.quantity ?? '1')),
      comment: sanitizeComment(typeof rawEntry.comment === 'string' ? rawEntry.comment : ''),
      createdAt:
        typeof rawEntry.createdAt === 'number' && Number.isFinite(rawEntry.createdAt)
          ? rawEntry.createdAt
          : now,
      updatedAt: now,
    });
  });

  return {
    ok: true,
    lists: importedLists,
    products: importedProducts,
    entries: importedEntries,
  };
}
