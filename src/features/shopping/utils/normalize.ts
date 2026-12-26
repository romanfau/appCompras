import { FIELD_LIMITS } from '../types/shopping';

/**
 * Normalizes a product name for anti-duplicate catalog lookups:
 * trims whitespace, collapses internal spaces, removes accents/diacritics, and lowercases.
 */
export function normalizeProductName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .slice(0, FIELD_LIMITS.PRODUCT_NAME_MAX);
}

/**
 * Cleans and clamps a display name to blueprint maxLength.
 */
export function sanitizeName(raw: string, maxLength: number): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, maxLength);
}

/**
 * Cleans flexible text quantity; empty defaults strictly to "1".
 */
export function sanitizeQuantity(raw: string | undefined | null): string {
  const cleaned = (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, FIELD_LIMITS.QUANTITY_MAX);
  return cleaned.length > 0 ? cleaned : '1';
}

/**
 * Cleans an optional per-entry comment (e.g. offer/discount note);
 * collapses whitespace/newlines and clamps to FIELD_LIMITS.COMMENT_MAX.
 */
export function sanitizeComment(raw: string | undefined | null): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, FIELD_LIMITS.COMMENT_MAX);
}

/**
 * Increments or decrements a numeric or leading-integer quantity (e.g. "1", "2 litros").
 */
export function stepQuantity(current: string, delta: 1 | -1): string {
  const trimmed = current.trim();
  const match = trimmed.match(/^(\d+)(\s+\S.*)?$/);
  if (match) {
    const num = Number.parseInt(match[1], 10);
    const suffix = match[2] ?? '';
    const next = Math.max(1, num + delta);
    return `${next}${suffix}`;
  }
  return delta > 0 ? '2' : '1';
}

/**
 * Strict quantity display rule:
 * - If quantity is exactly "1", show ONLY product name (e.g., "Leche").
 * - Otherwise, show concatenated with parentheses (e.g., "Leche (2)", "Carne picada (500 g)").
 */
export function formatProductDisplay(name: string, quantity: string): {
  showQuantity: boolean;
  quantityText: string;
  fullLabel: string;
} {
  const q = sanitizeQuantity(quantity);
  if (q === '1') {
    return { showQuantity: false, quantityText: '', fullLabel: name };
  }
  return { showQuantity: true, quantityText: q, fullLabel: `${name} (${q})` };
}

/**
 * Generates a Firestore-safe document ID matching ^[a-zA-Z0-9_\-]+$ and <= 128 chars.
 */
export function makeSafeId(prefix: string, scope?: string): string {
  const safeScope = (scope ?? 'loc').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'loc';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${safeScope}_${rand}`.slice(0, FIELD_LIMITS.ID_MAX);
}

/**
 * Deterministic ID for an active list entry: guarantees uniqueness per (listId, productId)
 * even across offline writes and concurrent devices.
 */
export function makeEntryId(listId: string, productId: string): string {
  const raw = `${listId}__${productId}`;
  if (raw.length <= FIELD_LIMITS.ID_MAX && FIELD_LIMITS.SAFE_ID_REGEX.test(raw)) {
    return raw;
  }
  const cleanList = listId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  const cleanProd = productId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  return `${cleanList}__${cleanProd}`;
}

export function sanitizeHexColor(hex: string): string {
  const cleaned = hex.trim();
  return FIELD_LIMITS.HEX_COLOR_REGEX.test(cleaned) ? cleaned : '#059669';
}

/**
 * Clean Spanish relative timestamp for catalog history and metadata.
 */
export function formatRelativeTimeEs(timestampMs: number | null): string {
  if (!timestampMs) return 'Sin tachar todavía';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 45) return 'Hace un momento';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Hace ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Hace ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Ayer';
  if (diffDays < 7) return `Hace ${diffDays} días`;
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(timestampMs));
}

/**
 * Always displays an explicit Spanish short date with year (e.g. "21 nov 2026")
 * instead of relative phrases like "Hace 4 días".
 */
export function formatShortDateEs(timestampMs: number | null): string {
  if (!timestampMs) return 'Sin tachar todavía';
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
    .format(new Date(timestampMs))
    .replace(/\./g, '');
}

export function compareAlphaEs(a: string, b: string): number {
  return a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true });
}
