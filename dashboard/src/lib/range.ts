export const RANGES = { '7d': 7, '30d': 30, '90d': 90 } as const;
export type RangeKey = keyof typeof RANGES;

export function parseRange(value: string | string[] | undefined): RangeKey {
  const v = Array.isArray(value) ? value[0] : value;
  return v === '7d' || v === '90d' ? v : '30d';
}

export interface DateWindow {
  key: RangeKey;
  days: number;
  /** Inclusive start (UTC midnight). */
  from: Date;
  /** Exclusive end (UTC midnight tomorrow). */
  to: Date;
}

export function windowFor(key: RangeKey, now: Date = new Date()): DateWindow {
  const days = RANGES[key];
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return { key, days, from: new Date(todayUtc - (days - 1) * 86_400_000), to: new Date(todayUtc + 86_400_000) };
}

/** Every UTC day label (YYYY-MM-DD) in the window, so charts show zero-days instead of gaps. */
export function dayLabels(window: DateWindow): string[] {
  return Array.from({ length: window.days }, (_, i) => new Date(window.from.getTime() + i * 86_400_000).toISOString().slice(0, 10));
}

export function fillDays<T extends { day: string }>(window: DateWindow, rows: T[], empty: NoInfer<Omit<T, 'day'>>): T[] {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  return dayLabels(window).map((day) => byDay.get(day) ?? ({ day, ...empty } as T));
}
