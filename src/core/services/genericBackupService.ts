/**
 * ============================================================================
 * GENERIC JSON BACKUP ENGINE (/core/services)
 * ============================================================================
 * Reusable serialization, size-bound validation, section presence checks, and
 * import preview inspection for any domain feature built on this template.
 */
export const DEFAULT_MAX_BACKUP_BYTES = 5 * 1024 * 1024; // 5 MB safety cap
export const DEFAULT_MAX_IMPORT_ITEMS = 5000;

export type BackupEnvelope<TSections extends Record<string, unknown[]>> = {
  version: string;
  exportedAt: string;
} & TSections;

export type ParsedBackupEnvelopeResult<TKey extends string> =
  | {
      ok: true;
      version: string | null;
      exportedAt: string | null;
      sections: Record<TKey, unknown[]>;
      counts: Record<TKey, number>;
      totalItems: number;
    }
  | {
      ok: false;
      message: string;
    };

export type BackupInspectionResult =
  | {
      ok: true;
      summary: string;
      totalItems: number;
    }
  | {
      ok: false;
      message: string;
    };

/**
 * Wraps domain sections inside a versioned, timestamped JSON envelope.
 */
export function serializeBackupJson<TSections extends Record<string, unknown[]>>(
  version: string,
  sections: TSections
): string {
  const payload: BackupEnvelope<TSections> = {
    version,
    exportedAt: new Date().toISOString(),
    ...sections,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates raw JSON text against size limits, valid JSON syntax, required
 * array sections, and total record bounds before domain sanitization runs.
 */
export function parseBackupEnvelope<TKey extends string>(
  jsonText: string,
  options: {
    requiredSections: readonly TKey[];
    maxBytes?: number;
    maxTotalItems?: number;
  }
): ParsedBackupEnvelopeResult<TKey> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BACKUP_BYTES;
  const maxTotalItems = options.maxTotalItems ?? DEFAULT_MAX_IMPORT_ITEMS;

  if (jsonText.length > maxBytes) {
    const mb = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
    return {
      ok: false,
      message: `El archivo JSON supera el tamaño máximo permitido (${mb} MB).`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, message: 'El archivo JSON no tiene un formato válido.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: 'El archivo JSON no tiene una estructura de objeto válida.' };
  }

  const record = parsed as Record<string, unknown>;
  const sections = {} as Record<TKey, unknown[]>;
  const counts = {} as Record<TKey, number>;
  let totalItems = 0;

  for (const key of options.requiredSections) {
    const value = record[key];
    if (!Array.isArray(value)) {
      return {
        ok: false,
        message: `El archivo no contiene las secciones esperadas (${options.requiredSections.join(', ')}).`,
      };
    }
    sections[key] = value;
    counts[key] = value.length;
    totalItems += value.length;
  }

  if (totalItems > maxTotalItems) {
    return {
      ok: false,
      message: `El archivo supera el límite máximo de ${maxTotalItems} registros por importación.`,
    };
  }

  return {
    ok: true,
    version: typeof record.version === 'string' ? record.version : null,
    exportedAt: typeof record.exportedAt === 'string' ? record.exportedAt : null,
    sections,
    counts,
    totalItems,
  };
}

/**
 * Lightweight pre-import inspection used by BackupAndDevToolsCard to display a
 * human-readable record breakdown in the confirmation dialog before importing.
 */
export function inspectBackupSections<TKey extends string>(
  jsonText: string,
  options: {
    requiredSections: readonly TKey[];
    sectionLabels: Record<TKey, string>;
    maxBytes?: number;
    maxTotalItems?: number;
  }
): BackupInspectionResult {
  const envelope = parseBackupEnvelope(jsonText, options);
  if (!envelope.ok) {
    return { ok: false, message: envelope.message };
  }

  const parts = options.requiredSections.map(
    (key) => `${envelope.counts[key]} ${options.sectionLabels[key]}`
  );
  const summary =
    parts.length <= 1
      ? (parts[0] ?? '0 registros')
      : `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}`;

  return {
    ok: true,
    summary,
    totalItems: envelope.totalItems,
  };
}
