import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import { computeStats, fold, milesBetween, monthName, showsInView, type Home } from './stats';

const RICHMOND: Home = { city: 'Richmond', state: 'VA', lat: 37.5407, lng: -77.436 };
const GEO = {
  Richmond: { lat: 37.5407, lng: -77.436 },
  Newport: { lat: 41.4901, lng: -71.3128 },
  Washington: { lat: 38.9072, lng: -77.0369 },
  London: { lat: 51.5072, lng: -0.1276 },
};

let n = 0;
const stub = (artistName: string, showDate: string, extra: Partial<StubRecord> = {}): StubRecord => ({
  id: `s${++n}`, userId: 'u', artistName, venueName: 'The National', date: '', showDate, city: 'Richmond', state: 'VA',
  geo: GEO.Richmond, genre: 'Funk', status: 'attended', visibility: 'private', createdAt: '', updatedAt: '', ...extra,
});

const all: StubRecord[] = [
  stub('Thundercat', '2022-09-04', { genre: 'Experimental', companions: ['Jordan'], rating: 5, highlights: ['Crowd energy'] }),
  stub('Cory Wong', '2023-02-21', { companions: ['Jordan', 'Friends'], rating: 4, highlights: ['Crowd energy', 'Surprise song'] }),
  stub('Marcus Miller', '2023-08-06', { venueName: 'Newport Jazz Festival', city: 'Newport', state: 'RI', geo: GEO.Newport, genre: 'Jazz', sortIndex: 0 }),
  stub('Julian Lage Trio', '2023-08-06', { venueName: 'Newport Jazz Festival', city: 'Newport', state: 'RI', geo: GEO.Newport, genre: 'Jazz', sortIndex: 1 }),
  stub('Thundercat / Channel Tres', '2023-08-12', { venueName: 'The Anthem', city: 'Washington', state: 'DC', geo: GEO.Washington, genre: 'Experimental', companions: ['Jamie'] }),
  stub('Coldplay', '2023-08-20', { venueName: 'Wembley Stadium', city: 'London', state: undefined, country: 'GB', geo: GEO.London, genre: 'Pop' }),
  stub('Julian Lage', '2024-01-10', { venueName: 'Modlin Center', genre: 'Jazz' }),
  stub('Snarky Puppy', '2027-03-12', { status: 'going' }),
  stub('Undated', '', { showDate: undefined }),
];

const view = (year = 'all', person = 'all'): StubRecord[] => showsInView(all, { year, person });

describe('showsInView', () => {
  it('leaves out going and undated stubs, oldest first', () => {
    expect(view().map((s) => s.artistName)).toEqual([
      'Thundercat', 'Cory Wong', 'Marcus Miller', 'Julian Lage Trio', 'Thundercat / Channel Tres', 'Coldplay', 'Julian Lage',
    ]);
  });

  it('filters by year and by who came', () => {
    expect(view('2023')).toHaveLength(5);
    expect(view('all', 'Jordan').map((s) => s.artistName)).toEqual(['Thundercat', 'Cory Wong']);
    expect(view('2022', 'Jamie')).toEqual([]);
  });
});

describe('computeStats', () => {
  const stats = computeStats(view(), RICHMOND);

  it('counts shows, artists and venues', () => {
    expect(stats.count).toBe(7);
    expect(stats.firstDay).toBe('2022-09-04');
    // Thundercat, Cory Wong, Marcus Miller, Julian Lage, Channel Tres, Coldplay
    expect(stats.artists).toBe(6);
    // The National, Newport Jazz Festival, The Anthem, Wembley Stadium, Modlin Center
    expect(stats.venues).toBe(5);
  });

  it('finds the busiest month and the most seen artist', () => {
    expect(stats.busiestMonth).toEqual({ month: '2023-08', count: 4 });
    // Julian Lage and Thundercat tie on two shows; the tie goes alphabetically.
    expect(stats.mostSeen).toEqual({ artist: 'Julian Lage', count: 2 });
  });

  it('finds the longest gap between consecutive shows', () => {
    expect(stats.longestGap?.days).toBe(170);
    expect(stats.longestGap?.from.artistName).toBe('Thundercat');
    expect(stats.longestGap?.to.artistName).toBe('Cory Wong');
  });

  it('counts shows away from home', () => {
    expect(stats.outOfTown).toEqual({ count: 4, percent: 57 });
  });

  it('averages only the shows that were rated', () => {
    expect(stats.averageRating).toEqual({ value: 4.5, rated: 2 });
  });

  it('lists every month from first to last, including empty ones', () => {
    expect(stats.byMonth).toHaveLength(17);
    expect(stats.byMonth[0]).toEqual({ month: '2022-09', count: 1 });
    expect(stats.byMonth[1]).toEqual({ month: '2022-10', count: 0 });
    expect(stats.byMonth.at(-1)).toEqual({ month: '2024-01', count: 1 });
    expect(stats.byMonth.reduce((total, m) => total + m.count, 0)).toBe(7);
  });

  it('ranks cities, marks home, and sets far ones aside', () => {
    expect(stats.cities.map((c) => [c.label, c.count, c.home, c.far])).toEqual([
      ['Richmond, VA', 3, true, false],
      ['Newport, RI', 2, false, false],
      ['London, GB', 1, false, true],
      ['Washington, DC', 1, false, false],
    ]);
  });

  it('ranks genres, venues and people', () => {
    expect(stats.genres).toEqual([
      { label: 'Jazz', count: 3 }, { label: 'Experimental', count: 2 }, { label: 'Funk', count: 1 }, { label: 'Pop', count: 1 },
    ]);
    expect(stats.venuesRanked[0]).toEqual({ label: 'Newport Jazz Festival', count: 2 });
    expect(stats.people).toEqual([{ label: 'Jordan', count: 2 }, { label: 'Friends', count: 1 }, { label: 'Jamie', count: 1 }]);
  });

  it('counts nights of the week, Monday first', () => {
    // Sun, Tue, Sun, Sun, Sat, Sun, Wed
    expect(stats.weekdays.map((d) => d.count)).toEqual([0, 1, 1, 0, 0, 1, 4]);
    expect(stats.weekdays[0]).toMatchObject({ label: 'Mon', long: 'Monday' });
  });

  it('sorts the gaps between shows into bins', () => {
    // 170, 166, 0, 6, 8, 143
    expect(stats.gaps).toEqual([
      { label: 'Same day', count: 1 },
      { label: '1 to 7 days', count: 1 },
      { label: '8 to 14 days', count: 1 },
      { label: '15 to 30 days', count: 0 },
      { label: '31 to 60 days', count: 0 },
      { label: '61 days or more', count: 3 },
    ]);
  });

  it('lists artists seen more than once, and the commonest highlights', () => {
    expect(stats.repeats).toEqual([{ artist: 'Julian Lage', count: 2 }, { artist: 'Thundercat', count: 2 }]);
    expect(stats.highlights).toEqual([{ label: 'Crowd energy', count: 2 }, { label: 'Surprise song', count: 1 }]);
  });

  it('leaves the travel figure out when there is no home, and still maps cities', () => {
    const noHome = computeStats(view(), null);
    expect(noHome.outOfTown).toBeNull();
    expect(noHome.cities.every((c) => !c.home)).toBe(true);
    // Far is then measured from the busiest city.
    expect(noHome.cities.find((c) => c.label === 'London, GB')?.far).toBe(true);
    expect(noHome.cities.find((c) => c.label === 'Newport, RI')?.far).toBe(false);
  });

  it('copes with no shows and with one show', () => {
    const none = computeStats([], RICHMOND);
    expect(none).toMatchObject({ count: 0, firstDay: null, artists: 0, venues: 0, busiestMonth: null, mostSeen: null, longestGap: null, outOfTown: null, averageRating: null, byMonth: [], cities: [], repeats: [] });
    const one = computeStats(view('2022'), RICHMOND);
    expect(one).toMatchObject({ count: 1, longestGap: null, mostSeen: null, outOfTown: { count: 0, percent: 0 } });
    expect(one.gaps.every((g) => g.count === 0)).toBe(true);
  });

  it('counts a stub with no city as neither home nor away', () => {
    const shows = showsInView([stub('A', '2025-01-01', { city: undefined, state: undefined, geo: undefined }), stub('B', '2025-01-02')], { year: 'all', person: 'all' });
    const s = computeStats(shows, RICHMOND);
    expect(s.outOfTown).toEqual({ count: 0, percent: 0 });
    expect(s.cities.map((c) => c.label)).toEqual(['Richmond, VA']);
  });
});

describe('helpers', () => {
  it('fold gathers the tail into one row', () => {
    const rows = [5, 4, 3, 2, 1].map((count, i) => ({ label: `r${i}`, count }));
    expect(fold(rows, 5)).toEqual(rows);
    expect(fold(rows, 3)).toEqual([{ label: 'r0', count: 5 }, { label: 'r1', count: 4 }, { label: 'Other (3)', count: 6, other: true }]);
  });

  it('milesBetween is about right', () => {
    expect(Math.round(milesBetween(GEO.Richmond, GEO.Washington))).toBeGreaterThan(90);
    expect(Math.round(milesBetween(GEO.Richmond, GEO.Washington))).toBeLessThan(105);
    expect(milesBetween(GEO.Richmond, GEO.Newport)).toBeLessThan(500);
    expect(milesBetween(GEO.Richmond, GEO.London)).toBeGreaterThan(3000);
    expect(milesBetween(GEO.Richmond, GEO.Richmond)).toBe(0);
  });

  it('monthName writes a month in words', () => {
    expect(monthName('2023-08')).toBe('Aug 2023');
    expect(monthName('2023-08', 'long')).toBe('August 2023');
  });
});
