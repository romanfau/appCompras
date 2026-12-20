/**
 * 60-second safety margin when writing historical client timestamps (e.g. undo
 * check-off, JSON import, or prod->dev clone) so minor device clock skew never
 * violates `lastCheckedAt <= request.time` in Firestore Security Rules.
 */
export const SAFE_CLOCK_SKEW_MS = 60_000;

export function clampPastTimestampMillis(rawMs: number): number {
  const safeMaxMs = Date.now() - SAFE_CLOCK_SKEW_MS;
  return Math.max(0, Math.min(rawMs, safeMaxMs));
}
