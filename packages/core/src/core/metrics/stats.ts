import type { DurationStats } from './types.ts';

const WEEK_MS = 7 * 86_400_000;

/** Median of a non-empty sorted list; the mean of the two middle values when the count is even. */
function median(sorted: readonly number[]): number {
  const mid = Math.floor(sorted.length / 2);
  const low = sorted[mid - 1] ?? 0;
  const high = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? high : (low + high) / 2;
}

/** Nearest-rank percentile of a non-empty sorted list. */
function percentile(sorted: readonly number[], p: number): number {
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[rank - 1] ?? 0;
}

export function durationStats(values: readonly number[]): DurationStats {
  if (values.length === 0) {
    return { count: 0, medianMs: null, p85Ms: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  return { count: sorted.length, medianMs: median(sorted), p85Ms: percentile(sorted, 0.85) };
}

/** Monday 00:00 UTC of the week that holds `ms`. */
export function weekStart(ms: number): number {
  const day = new Date(ms);
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return (
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) - sinceMonday * 86_400_000
  );
}

export function weekLabel(startMs: number): string {
  return new Date(startMs).toISOString().slice(0, 10);
}

export { WEEK_MS };
