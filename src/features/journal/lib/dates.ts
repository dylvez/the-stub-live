/** Anything a stub's `date`-like fields can hold: a Firestore Timestamp, an ISO string or a Date. */
export type DateLike = { toDate: () => Date } | string | Date | null | undefined;

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number): string => String(n).padStart(2, '0');

/** The date fields of a stub, loosely typed so plain objects work in tests and scripts. */
export interface Dated {
  showDate?: string;
  date?: DateLike;
  sortIndex?: number;
}

/** True for a real calendar day written "YYYY-MM-DD". */
export function isIsoDay(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = ISO_DAY.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** A Date as "YYYY-MM-DD" on the local calendar. */
export function toIsoDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "YYYY-MM-DD" as a Date at local midnight. Use for display and day arithmetic. */
export function parseIsoDay(iso: string): Date {
  const m = ISO_DAY.exec(iso);
  if (!m) return new Date(NaN);
  return new Date(+m[1], +m[2] - 1, +m[3]);
}

/**
 * "YYYY-MM-DD" as a Date at noon UTC. Stubs store this in `date` beside `showDate`, so the
 * Timestamp falls on the same calendar day in every US time zone.
 */
export function noonUtc(iso: string): Date {
  const m = ISO_DAY.exec(iso);
  if (!m) return new Date(NaN);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
}

/** Turn a Timestamp, ISO string or Date into a Date, or null when there is nothing usable. */
export function toDate(value: DateLike): Date | null {
  if (!value) return null;
  let d: Date;
  if (value instanceof Date) d = value;
  else if (typeof value === 'string') d = isIsoDay(value) ? parseIsoDay(value) : new Date(value);
  else if (typeof value.toDate === 'function') d = value.toDate();
  else return null;
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * The day of the show as "YYYY-MM-DD": `showDate` when the stub has one, otherwise the local
 * calendar day of `date`. Returns "" when the stub has no usable date.
 */
export function stubShowDate(stub: Dated): string {
  if (isIsoDay(stub.showDate)) return stub.showDate;
  const d = toDate(stub.date);
  return d ? toIsoDay(d) : '';
}

/** Whole days from one "YYYY-MM-DD" to another. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const a = parseIsoDay(from);
  const b = parseIsoDay(to);
  // Compare as UTC days so a daylight-saving change between the two never shifts the count.
  const utc = (d: Date): number => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** Oldest first; shows on the same day keep their running order. Undated stubs go last. */
export function compareByShowDate(a: Dated, b: Dated): number {
  const da = stubShowDate(a);
  const db = stubShowDate(b);
  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return da < db ? -1 : 1;
  }
  return (a.sortIndex ?? 0) - (b.sortIndex ?? 0);
}

/** A copy of the list, oldest show first. */
export function chronological<T extends Dated>(stubs: readonly T[]): T[] {
  return stubs.slice().sort(compareByShowDate);
}
