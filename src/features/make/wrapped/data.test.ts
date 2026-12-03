import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import type { Home } from '@/features/journal/lib/stats';
import { wrappedData, wrappedYears } from './data';

const RICHMOND: Home = { city: 'Richmond', state: 'VA', lat: 37.5407, lng: -77.436 };
const NEWPORT = { lat: 41.4901, lng: -71.3128 };
const DC = { lat: 38.9072, lng: -77.0369 };

let n = 0;
const stub = (artistName: string, showDate: string, extra: Partial<StubRecord> = {}): StubRecord => ({
  id: `s${++n}`, userId: 'u', artistName, venueName: 'The National', date: '', showDate, city: 'Richmond', state: 'VA',
  geo: { lat: RICHMOND.lat, lng: RICHMOND.lng }, genre: 'Funk', status: 'attended', visibility: 'private', createdAt: '', updatedAt: '', ...extra,
});
const song = (title: string, extra: Record<string, unknown> = {}) => ({ title, encore: false, isCover: false, ...extra });
const newport = { venueName: 'Newport Jazz Festival', city: 'Newport', state: 'RI', geo: NEWPORT, genre: 'Jazz' };

const all: StubRecord[] = [
  stub('Thundercat', '2025-10-28', { venueName: 'The Anthem', city: 'Washington', state: 'DC', geo: DC, genre: 'Experimental' }),
  stub('Cory Wong', '2026-01-10', { companions: ['Jordan'], setlist: { source: 'user', sets: [{ songs: [song('Lunchtime'), song('Intro', { tape: true }), song('Golden')] }, { encore: 1, songs: [song('Purple Rain', { isCover: true })] }] } }),
  stub('Thundercat', '2026-03-01', { genre: 'Experimental', setlist: { source: 'user', sets: [{ songs: [song('Them Changes')] }] }, photos: [{ url: 'a', alt: 'A selfie with friends' }, { url: 'b', alt: 'The stage in blue light' }] }),
  stub('Marcus Miller', '2026-07-31', { ...newport, sortIndex: 0 }),
  stub('Julian Lage Trio', '2026-07-31', { ...newport, sortIndex: 1 }),
  stub('Herbie Hancock', '2026-08-02', { ...newport, photos: [{ url: 'c', alt: 'Hancock at the keys' }, { url: 'd', alt: 'Wide shot', featured: true }] }),
  stub('Thundercat', '2026-08-02', { ...newport, genre: 'Experimental', sortIndex: 1, setlist: { source: 'user', songs: [song('Them Changes'), song('Funny Thing')] } }),
  stub('Phish', '2026-10-06', { venueName: 'Allianz Amphitheater', genre: 'Rock' }),
  stub('Phish', '2026-10-07', { venueName: 'Allianz Amphitheater', genre: 'Rock' }),
  stub('BTS', '2026-12-20', { status: 'going' }),
];

describe('wrappedYears', () => {
  it('lists years with attended shows, newest first', () => {
    expect(wrappedYears(all)).toEqual([{ year: '2026', count: 8 }, { year: '2025', count: 1 }]);
  });
});

describe('wrappedData', () => {
  const d = wrappedData(all, '2026', RICHMOND)!;

  it('returns null for a year with no shows', () => {
    expect(wrappedData(all, '2019', RICHMOND)).toBeNull();
  });

  it('takes the year\'s attended shows, oldest first', () => {
    expect(d.shows.map((s) => s.artistName)).toEqual(['Cory Wong', 'Thundercat', 'Marcus Miller', 'Julian Lage Trio', 'Herbie Hancock', 'Thundercat', 'Phish', 'Phish']);
  });

  it('counts artists, venues, cities and genres, most first, ties in first-seen order', () => {
    expect(d.artists.slice(0, 3)).toEqual([['Thundercat', 2], ['Phish', 2], ['Cory Wong', 1]]);
    expect(d.artists.find(([name]) => name === 'Julian Lage')).toEqual(['Julian Lage', 1]);
    expect(d.venues).toEqual([['Newport Jazz Festival', 4], ['The National', 2], ['Allianz Amphitheater', 2]]);
    expect(d.cities).toEqual([['Richmond, VA', 4], ['Newport, RI', 4]]);
    expect(d.genres).toEqual([['Jazz', 3], ['Experimental', 2], ['Rock', 2], ['Funk', 1]]);
  });

  it('counts shows by month and by night of the week', () => {
    expect(d.months).toEqual([1, 0, 1, 0, 0, 0, 2, 2, 0, 2, 0, 0]);
    // Sat, Sun, Fri, Fri, Sun, Sun, Tue, Wed
    expect(d.weekdays).toEqual([0, 1, 1, 0, 2, 1, 3]);
  });

  it('counts a run of shows in one city as one trip, with round-trip miles', () => {
    expect(d.trips).toBe(1);
    expect(d.home).toBe('Richmond, VA');
    expect(d.awayCities).toEqual(['Newport, RI']);
    expect(d.miles).toBeGreaterThan(820);
    expect(d.miles).toBeLessThan(880);
    expect(d.miles % 10).toBe(0);
  });

  it('counts songs without tape intros, covers, and the song heard most', () => {
    expect(d.songs).toBe(6);
    expect(d.songShows).toBe(3);
    expect(d.covers).toBe(1);
    expect(d.topSong).toEqual({ title: 'Them Changes', artist: 'Thundercat', count: 2 });
  });

  it('finds the festival and its sets in running order', () => {
    expect(d.festivals).toHaveLength(1);
    expect(d.festivals[0]).toMatchObject({ name: 'Newport Jazz Festival', year: '2026' });
    expect(d.festivals[0].sets.map((s) => s.artistName)).toEqual(['Marcus Miller', 'Julian Lage Trio', 'Herbie Hancock', 'Thundercat']);
  });

  it('finds the busiest week and the longest wait', () => {
    expect(d.busiestWeek).toEqual({ count: 4, from: '2026-07-31', to: '2026-08-02' });
    expect(d.longestWait?.days).toBe(152);
    expect(d.longestWait?.from.artistName).toBe('Thundercat');
    expect(d.longestWait?.to.artistName).toBe('Marcus Miller');
  });

  it('picks stage photos: featured first, one a show, none that say they are selfies', () => {
    expect(d.photoCount).toBe(4);
    expect(d.photos.map((p) => p.photo.url)).toEqual(['d', 'b']);
  });

  it('with no home, counts no trips and lists no away cities', () => {
    const noHome = wrappedData(all, '2026', null)!;
    expect(noHome).toMatchObject({ home: null, trips: 0, miles: 0, awayCities: [] });
    expect(noHome.cities).toEqual(d.cities);
  });

  it('copes with a year of one show', () => {
    const one = wrappedData(all, '2025', RICHMOND)!;
    expect(one.shows).toHaveLength(1);
    expect(one.longestWait).toBeNull();
    expect(one.busiestWeek).toEqual({ count: 1, from: '2025-10-28', to: '2025-10-28' });
    expect(one.trips).toBe(1);
    expect(one.topSong).toBeNull();
    expect(one.festivals).toEqual([]);
  });

  it('names artists the way the whole archive does', () => {
    const lage = [stub('Julian Lage', '2024-01-01'), stub('Julian Lage Trio', '2026-05-05')];
    expect(wrappedData(lage, '2026', null)!.artists).toEqual([['Julian Lage', 1]]);
  });
});
