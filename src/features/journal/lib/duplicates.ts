import { artistKeys } from './artists.ts';
import { daysBetween, stubShowDate, type DateLike } from './dates.ts';

/** As much of a stub as is needed to tell whether two records are the same show. */
export interface ShowLike {
  id?: string;
  artistName?: string;
  showDate?: string;
  date?: DateLike;
}

/** A name reduced to its letters and digits, for "does one contain the other". */
function plainName(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * True when two records look like the same night: the same day or the day either side (a late
 * show can be dated after midnight), and either an act in common or one artist name containing
 * the other ("Fred Hersch" and "Fred Hersch & Esperanza Spalding").
 */
export function sameShow(a: ShowLike, b: ShowLike): boolean {
  const dayA = stubShowDate(a);
  const dayB = stubShowDate(b);
  if (!dayA || !dayB || Math.abs(daysBetween(dayA, dayB)) > 1) return false;
  const plainA = plainName(a.artistName ?? '');
  const plainB = plainName(b.artistName ?? '');
  if (plainA.length < 3 || plainB.length < 3) return false;
  const keysB = new Set(artistKeys(b.artistName ?? ''));
  return artistKeys(a.artistName ?? '').some((key) => keysB.has(key)) || plainA.includes(plainB) || plainB.includes(plainA);
}

/** The first existing record that is the same show as `show`, if any. */
export function findSameShow<T extends ShowLike>(show: ShowLike, existing: readonly T[]): T | null {
  return existing.find((e) => (!show.id || e.id !== show.id) && sameShow(show, e)) ?? null;
}
