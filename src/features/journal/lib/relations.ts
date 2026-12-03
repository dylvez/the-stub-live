import type { StubRecord } from '@/types';
import { artistKeys, artistLabel } from './artists';
import { chronological, daysBetween, stubShowDate } from './dates';

export interface ShowRelations {
  /** The show before this one, and the one after, by date. */
  previous: StubRecord | null;
  next: StubRecord | null;
  /** Days since the previous show; null for the first show. */
  daysSinceLast: number | null;
  /** Other shows on the same day (a festival day, or a double header). */
  sameDay: StubRecord[];
  /** Other shows with an act in common, oldest first. */
  otherTimes: StubRecord[];
  /** Other shows at the same venue, newest first. */
  alsoAtVenue: StubRecord[];
  /** "Your 3rd time seeing Thundercat": the headline act, and which time this was. */
  timesSeen: { artist: string; nth: number; total: number } | null;
}

/** 1 becomes "1st", 22 becomes "22nd". */
export function ordinal(n: number): string {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (suffixes[(v - 20) % 10] ?? suffixes[v] ?? suffixes[0]);
}

/**
 * How one show sits among the rest of the owner's archive. Shows the owner only said they
 * were going to are left out of the counts, unless it is the show being looked at.
 */
export function relationsFor(stub: StubRecord, all: readonly StubRecord[]): ShowRelations {
  const pool = chronological(all.filter((s) => s.id === stub.id || s.status !== 'going'));
  const index = pool.findIndex((s) => s.id === stub.id);
  const day = stubShowDate(stub);
  const others = pool.filter((s) => s.id !== stub.id);

  const previous = index > 0 ? pool[index - 1] : null;
  const next = index >= 0 && index < pool.length - 1 ? pool[index + 1] : null;
  const previousDay = previous ? stubShowDate(previous) : '';

  const keys = artistKeys(stub.artistName);
  const sharesAct = (s: StubRecord): boolean => {
    const theirs = new Set(artistKeys(s.artistName));
    return keys.some((k) => theirs.has(k));
  };
  const otherTimes = others.filter(sharesAct);

  let timesSeen: ShowRelations['timesSeen'] = null;
  if (keys.length > 0 && index >= 0) {
    const headliner = keys[0];
    const withHeadliner = pool.filter((s) => artistKeys(s.artistName).includes(headliner));
    if (withHeadliner.length > 1) {
      timesSeen = {
        artist: artistLabel(headliner, [stub.artistName]),
        nth: withHeadliner.findIndex((s) => s.id === stub.id) + 1,
        total: withHeadliner.length,
      };
    }
  }

  const venue = stub.venueName.trim().toLowerCase();
  return {
    previous,
    next,
    daysSinceLast: day && previousDay ? daysBetween(previousDay, day) : null,
    sameDay: day ? others.filter((s) => stubShowDate(s) === day) : [],
    otherTimes,
    alsoAtVenue: venue
      ? others.filter((s) => s.venueName.trim().toLowerCase() === venue && stubShowDate(s) !== day).reverse()
      : [],
    timesSeen,
  };
}
