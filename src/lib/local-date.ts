/**
 * Local-calendar dates as "yyyy-MM-dd".
 *
 * Never `toISOString().slice(0, 10)` for "today": that is the UTC date, which
 * is yesterday until 01:00/02:00 in Europe and tomorrow in the evening in the
 * Americas. Everything the user thinks of as a day (today's agenda, once-a-day
 * gates, plan weeks) is a LOCAL day.
 */

/** The local calendar date of `d`. */
export function localIso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Today's local date. A function, not a constant: this is a PWA people leave
 * open on a phone, and a module-level value would still claim yesterday after
 * midnight.
 */
export function localToday(): string {
  return localIso(new Date());
}

/** Local midnight of a "yyyy-MM-dd" (or the date part of a longer ISO string). */
export function parseLocalDate(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00`);
}

/** `iso` shifted by whole days, staying on the local calendar (DST-safe). */
export function addDaysIso(iso: string, days: number): string {
  const d = parseLocalDate(iso);
  d.setDate(d.getDate() + days);
  return localIso(d);
}
