import type { StubRecord } from '@/types';
import { artistKeys, artistLabel } from './artists';
import { chronological, daysBetween, parseIsoDay, stubShowDate } from './dates';

/** Where "home" is, for the map and for counting shows out of town. */
export interface Home {
  city: string;
  state?: string;
  lat: number;
  lng: number;
}

export interface Ranked {
  label: string;
  count: number;
  /** True for the "Other (7)" row that gathers the long tail. */
  other?: boolean;
}

export interface CityCount {
  /** "Richmond, VA" */
  label: string;
  count: number;
  geo: { lat: number; lng: number } | null;
  /** True for the home city. */
  home: boolean;
  /** Too far from home to fit on a regional map; listed under it instead. */
  far: boolean;
}

export interface Stats {
  /** Shows in view: attended, and matching the filters. */
  count: number;
  /** "YYYY-MM-DD" of the earliest show in view. */
  firstDay: string | null;
  artists: number;
  venues: number;
  busiestMonth: { month: string; count: number } | null;
  mostSeen: { artist: string; count: number } | null;
  longestGap: { days: number; from: StubRecord; to: StubRecord } | null;
  /** Null when no home city is known. */
  outOfTown: { count: number; percent: number } | null;
  averageRating: { value: number; rated: number } | null;
  /** Every month from the first show to the last, including months with none. */
  byMonth: { month: string; count: number }[];
  cities: CityCount[];
  genres: Ranked[];
  venuesRanked: Ranked[];
  /** Monday first. */
  weekdays: { label: string; long: string; count: number }[];
  gaps: { label: string; count: number }[];
  people: Ranked[];
  repeats: { artist: string; count: number }[];
  highlights: Ranked[];
}

export interface StatsFilters {
  year: string;
  person: string;
}

/** Cities farther than this from home are listed under the map, not drawn on it. */
export const FAR_MILES = 500;

const WEEKDAYS: [string, string][] = [
  ['Mon', 'Monday'], ['Tue', 'Tuesday'], ['Wed', 'Wednesday'], ['Thu', 'Thursday'],
  ['Fri', 'Friday'], ['Sat', 'Saturday'], ['Sun', 'Sunday'],
];

const GAP_BINS: [string, number, number][] = [
  ['Same day', 0, 0],
  ['1 to 7 days', 1, 7],
  ['8 to 14 days', 8, 14],
  ['15 to 30 days', 15, 30],
  ['31 to 60 days', 31, 60],
  ['61 days or more', 61, Infinity],
];

/** Miles between two points on the globe. */
export function milesBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}

function counter(values: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/** Most first; ties in alphabetical order. */
function ranked(counts: Map<string, number>): Ranked[] {
  return Array.from(counts, ([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Keep the top rows and gather the rest into one "Other (n)" row, n rows in all. */
export function fold(rows: Ranked[], n: number): Ranked[] {
  if (rows.length <= n) return rows;
  const rest = rows.slice(n - 1);
  return [
    ...rows.slice(0, n - 1),
    { label: `Other (${rest.length})`, count: rest.reduce((total, row) => total + row.count, 0), other: true },
  ];
}

const sameText = (a: string | undefined, b: string | undefined): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

function cityLabel(stub: StubRecord): string {
  if (!stub.city) return '';
  const region = stub.state || (stub.country && stub.country !== 'US' ? stub.country : '');
  return region ? `${stub.city}, ${region}` : stub.city;
}

/** The shows the stats are about: attended ones, narrowed by year and by who came. */
export function showsInView(stubs: readonly StubRecord[], filters: StatsFilters): StubRecord[] {
  return chronological(stubs.filter((stub) => {
    if (stub.status === 'going') return false;
    if (!stubShowDate(stub)) return false;
    if (filters.year !== 'all' && stubShowDate(stub).slice(0, 4) !== filters.year) return false;
    if (filters.person !== 'all' && !(stub.companions ?? []).includes(filters.person)) return false;
    return true;
  }));
}

/** Every number on the stats page, from the shows in view (oldest first). */
export function computeStats(shows: readonly StubRecord[], home: Home | null): Stats {
  const days = shows.map((s) => stubShowDate(s));

  // Artists: a double bill counts for each act, once per show.
  const artistCounts = counter(shows.flatMap((s) => Array.from(new Set(artistKeys(s.artistName)))));
  const artistRank = ranked(artistCounts);
  const names = shows.map((s) => s.artistName);
  const top = artistRank[0];

  // Months: every month from the first show to the last.
  const monthCounts = counter(days.map((d) => d.slice(0, 7)));
  const byMonth: Stats['byMonth'] = [];
  if (days.length > 0) {
    let [year, month] = days[0].slice(0, 7).split('-').map(Number);
    const [lastYear, lastMonth] = days[days.length - 1].slice(0, 7).split('-').map(Number);
    while (year < lastYear || (year === lastYear && month <= lastMonth)) {
      const key = `${year}-${String(month).padStart(2, '0')}`;
      byMonth.push({ month: key, count: monthCounts.get(key) ?? 0 });
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
  }
  const busiest = ranked(monthCounts)[0];

  // Gaps between one show and the next.
  const gapDays: number[] = [];
  let longestGap: Stats['longestGap'] = null;
  for (let i = 1; i < shows.length; i++) {
    const gap = daysBetween(days[i - 1], days[i]);
    gapDays.push(gap);
    if (!longestGap || gap > longestGap.days) longestGap = { days: gap, from: shows[i - 1], to: shows[i] };
  }

  // Cities.
  const cityGroups = new Map<string, { count: number; geo: CityCount['geo']; stub: StubRecord }>();
  for (const stub of shows) {
    const label = cityLabel(stub);
    if (!label) continue;
    const group = cityGroups.get(label);
    if (group) {
      group.count += 1;
      group.geo ??= stub.geo ?? null;
    } else {
      cityGroups.set(label, { count: 1, geo: stub.geo ?? null, stub });
    }
  }
  const isHome = (stub: StubRecord): boolean =>
    !!home && sameText(stub.city, home.city) && (!home.state || !stub.state || sameText(stub.state, home.state));
  const cityRows = Array.from(cityGroups, ([label, g]) => ({ label, count: g.count, geo: g.geo, home: isHome(g.stub) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  // "Far" is measured from home, or from the busiest city when there is no home.
  const centre = home ?? cityRows.find((c) => c.geo)?.geo ?? null;
  const cities: CityCount[] = cityRows.map((c) => ({
    ...c,
    far: !!centre && !!c.geo && milesBetween(centre, c.geo) > FAR_MILES,
  }));

  const away = home ? shows.filter((s) => !!s.city && !isHome(s)).length : 0;
  const rated = shows.filter((s) => (s.rating ?? 0) > 0);

  const weekdayCounts = new Array<number>(7).fill(0);
  for (const day of days) weekdayCounts[(parseIsoDay(day).getDay() + 6) % 7] += 1;

  return {
    count: shows.length,
    firstDay: days[0] ?? null,
    artists: artistCounts.size,
    venues: new Set(shows.map((s) => s.venueName.trim().toLowerCase()).filter(Boolean)).size,
    busiestMonth: busiest ? { month: busiest.label, count: busiest.count } : null,
    mostSeen: top && top.count > 1 ? { artist: artistLabel(top.label, names), count: top.count } : null,
    longestGap,
    outOfTown: home && shows.length > 0 ? { count: away, percent: Math.round((away / shows.length) * 100) } : null,
    averageRating: rated.length > 0
      ? { value: Math.round((rated.reduce((sum, s) => sum + (s.rating ?? 0), 0) / rated.length) * 10) / 10, rated: rated.length }
      : null,
    byMonth,
    cities,
    genres: fold(ranked(counter(shows.map((s) => s.genre || 'Unknown'))), 9),
    venuesRanked: fold(ranked(counter(shows.map((s) => s.venueName || 'Unknown'))), 10),
    weekdays: WEEKDAYS.map(([label, long], i) => ({ label, long, count: weekdayCounts[i] })),
    gaps: GAP_BINS.map(([label, min, max]) => ({ label, count: gapDays.filter((d) => d >= min && d <= max).length })),
    people: ranked(counter(shows.flatMap((s) => s.companions ?? []))),
    repeats: artistRank.filter((r) => r.count > 1).map((r) => ({ artist: artistLabel(r.label, names), count: r.count })),
    highlights: ranked(counter(shows.flatMap((s) => s.highlights ?? []))).slice(0, 8),
  };
}

/** "2023-08" as "Aug 2023" (or "August 2023"). */
export function monthName(month: string, style: 'short' | 'long' = 'short'): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m - 1, 1).toLocaleDateString('en-US', { month: style, year: 'numeric' });
}
