import type { StubRecord, StubVisibility } from '@/types';
import { compareByShowDate, parseIsoDay, stubShowDate } from './dates';
import { flatSongs, songCount } from './setlist';

export interface ShowFilters {
  /** Free text: artist, venue, city, genre and song titles. Every word must match. */
  query: string;
  year: string;
  genre: string;
  venue: string;
  /** A companion's name. */
  person: string;
  minRating: number;
  visibility: StubVisibility | 'all';
  hasSetlist: boolean;
  hasPhotos: boolean;
  /** Imported shows that were not an exact match and should be looked over. */
  needsChecking: boolean;
}

export const NO_FILTERS: ShowFilters = {
  query: '',
  year: 'all',
  genre: 'all',
  venue: 'all',
  person: 'all',
  minRating: 0,
  visibility: 'all',
  hasSetlist: false,
  hasPhotos: false,
  needsChecking: false,
};

/** Lower-case, without accents, so "beyonce" finds "Beyoncé". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase();
}

export function needsChecking(stub: Pick<StubRecord, 'import'>): boolean {
  return !!stub.import && stub.import.confidence !== 'exact';
}

export function photoCountOf(stub: Pick<StubRecord, 'photos' | 'photoCount'>): number {
  return stub.photos?.length ?? stub.photoCount ?? 0;
}

/** A show the owner said they were going to, whose day has now passed. */
export function isPastGoing(stub: Pick<StubRecord, 'status' | 'showDate' | 'date'>, today: Date): boolean {
  if (stub.status !== 'going') return false;
  const day = stubShowDate(stub);
  if (!day) return false;
  const midnightToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return parseIsoDay(day) < midnightToday;
}

function haystack(stub: StubRecord): string {
  return fold([
    stub.artistName,
    stub.venueName,
    stub.city,
    stub.state,
    stub.genre,
    ...flatSongs(stub.setlist).map((s) => s.title),
  ].filter(Boolean).join('\n'));
}

export function filterStubs(stubs: readonly StubRecord[], filters: ShowFilters): StubRecord[] {
  const words = fold(filters.query).split(/\s+/).filter(Boolean);
  return stubs.filter((stub) => {
    if (filters.year !== 'all' && stubShowDate(stub).slice(0, 4) !== filters.year) return false;
    if (filters.genre !== 'all' && (stub.genre ?? '') !== filters.genre) return false;
    if (filters.venue !== 'all' && stub.venueName !== filters.venue) return false;
    if (filters.person !== 'all' && !(stub.companions ?? []).includes(filters.person)) return false;
    if (filters.minRating > 0 && (stub.rating ?? 0) < filters.minRating) return false;
    if (filters.visibility !== 'all' && stub.visibility !== filters.visibility) return false;
    if (filters.hasSetlist && songCount(stub.setlist) === 0) return false;
    if (filters.hasPhotos && photoCountOf(stub) === 0) return false;
    if (filters.needsChecking && !needsChecking(stub)) return false;
    if (words.length > 0) {
      const text = haystack(stub);
      if (!words.every((word) => text.includes(word))) return false;
    }
    return true;
  });
}

/** How many filters are narrowing the list, not counting the search box. */
export function activeFilterCount(filters: ShowFilters): number {
  return [
    filters.year !== 'all',
    filters.genre !== 'all',
    filters.venue !== 'all',
    filters.person !== 'all',
    filters.minRating > 0,
    filters.visibility !== 'all',
    filters.hasSetlist,
    filters.hasPhotos,
    filters.needsChecking,
  ].filter(Boolean).length;
}

export interface Facets {
  /** Newest first. */
  years: string[];
  genres: string[];
  venues: string[];
  people: string[];
}

const sorted = (values: Iterable<string>): string[] =>
  Array.from(new Set(values)).filter(Boolean).sort((a, b) => a.localeCompare(b));

/** The choices to offer in each filter, taken from the stubs themselves. */
export function facetsOf(stubs: readonly StubRecord[]): Facets {
  return {
    years: sorted(stubs.map((s) => stubShowDate(s).slice(0, 4))).reverse(),
    genres: sorted(stubs.map((s) => s.genre ?? '')),
    venues: sorted(stubs.map((s) => s.venueName)),
    people: sorted(stubs.flatMap((s) => s.companions ?? [])),
  };
}

export type SortKey = 'date' | 'artist' | 'venue' | 'city' | 'genre' | 'rating';
export type SortDirection = 'ascending' | 'descending';

/** Sort a copy of the list. Ties fall back to show date, newest first. */
export function sortStubs(stubs: readonly StubRecord[], key: SortKey, direction: SortDirection): StubRecord[] {
  const flip = direction === 'ascending' ? 1 : -1;
  const byText = (pick: (s: StubRecord) => string | undefined) => (a: StubRecord, b: StubRecord): number =>
    (pick(a) ?? '').localeCompare(pick(b) ?? '', undefined, { sensitivity: 'base' });
  const compare: Record<SortKey, (a: StubRecord, b: StubRecord) => number> = {
    date: compareByShowDate,
    artist: byText((s) => s.artistName.replace(/^the\s+/i, '')),
    venue: byText((s) => s.venueName),
    city: byText((s) => s.city),
    genre: byText((s) => s.genre),
    rating: (a, b) => (a.rating ?? 0) - (b.rating ?? 0),
  };
  return stubs.slice().sort((a, b) => compare[key](a, b) * flip || compareByShowDate(b, a));
}

/** Stubs grouped by the year of the show, newest year first, newest show first inside each. */
export function groupByYear(stubs: readonly StubRecord[]): { year: string; stubs: StubRecord[] }[] {
  const groups = new Map<string, StubRecord[]>();
  for (const stub of stubs.slice().sort((a, b) => compareByShowDate(b, a))) {
    const year = stubShowDate(stub).slice(0, 4) || 'Undated';
    const group = groups.get(year);
    if (group) group.push(stub);
    else groups.set(year, [stub]);
  }
  return Array.from(groups, ([year, list]) => ({ year, stubs: list }))
    .sort((a, b) => (a.year === 'Undated' ? 1 : b.year === 'Undated' ? -1 : b.year.localeCompare(a.year)));
}
