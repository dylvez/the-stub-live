import { chronological, stubShowDate, type Dated } from './dates';

interface FestStub extends Dated {
  venueName?: string;
}

export interface Festival<T extends FestStub = FestStub> {
  /** "Venue name|2026" */
  key: string;
  name: string;
  year: string;
  /** Short stamp for cards: "Newport Jazz Fest ’26". */
  short: string;
  /** Every set the user saw there that year, in running order. */
  sets: T[];
}

const FESTIVAL_NAME = /festival|fest\b/i;

/** The festival a stub would belong to, before checking how many sets there are. */
export function festivalKey(stub: FestStub): string | null {
  const venue = (stub.venueName ?? '').trim();
  const year = stubShowDate(stub).slice(0, 4);
  if (!venue || !year || !FESTIVAL_NAME.test(venue)) return null;
  return `${venue}|${year}`;
}

/**
 * Festivals are derived, never stored: a venue whose name says "festival" or "fest", with two
 * or more of the user's stubs in the same year. One stub per set, grouped here.
 */
export function findFestivals<T extends FestStub>(stubs: readonly T[]): Map<string, Festival<T>> {
  const groups = new Map<string, T[]>();
  for (const stub of stubs) {
    const key = festivalKey(stub);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(stub);
    else groups.set(key, [stub]);
  }

  const festivals = new Map<string, Festival<T>>();
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const split = key.lastIndexOf('|');
    const name = key.slice(0, split);
    const year = key.slice(split + 1);
    festivals.set(key, {
      key,
      name,
      year,
      short: `${name.replace(/\bFestival\b/, 'Fest')} ’${year.slice(2)}`,
      sets: chronological(group),
    });
  }
  return festivals;
}

/** The festival this stub is part of, or null. */
export function festivalOf<T extends FestStub>(stub: T, stubs: readonly T[]): Festival<T> | null {
  const key = festivalKey(stub);
  if (!key) return null;
  return findFestivals(stubs).get(key) ?? null;
}
