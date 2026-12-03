import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import {
  NO_FILTERS, activeFilterCount, facetsOf, filterStubs, fold, groupByYear, isPastGoing,
  needsChecking, photoCountOf, sortStubs,
} from './filters';

const stub = (id: string, extra: Partial<StubRecord> = {}): StubRecord => ({
  id,
  userId: 'u',
  artistName: 'Cory Wong',
  venueName: 'The National',
  date: '',
  showDate: '2023-02-21',
  visibility: 'private',
  createdAt: '',
  updatedAt: '',
  ...extra,
});

const stubs = [
  stub('wong', { genre: 'Funk', city: 'Richmond', state: 'VA', rating: 5, companions: ['Jordan'], photos: [{ url: 'x' }],
    setlist: { source: 'user', sets: [{ songs: [{ title: 'Lunchtime', encore: false, isCover: false }] }, { encore: 1, songs: [{ title: 'Assassin', encore: true, isCover: false }] }] } }),
  stub('beyonce', { artistName: 'Beyoncé', venueName: 'FedExField', showDate: '2023-08-05', genre: 'Pop', city: 'Landover', state: 'MD', rating: 3, visibility: 'public' }),
  stub('armed', { artistName: 'The Armed', venueName: 'Richmond Music Hall', showDate: '2024-03-24', genre: 'Punk', city: 'Richmond', state: 'VA', companions: ['Jamie', 'Jordan'],
    import: { source: 'paste', batchId: 'b', confidence: 'likely' } }),
  stub('lage', { artistName: 'Julian Lage', venueName: 'Newport Jazz Festival', showDate: '2023-08-05', sortIndex: 1, genre: 'Jazz', city: 'Newport', state: 'RI', photoCount: 2 }),
];
const ids = (list: StubRecord[]): string[] => list.map((s) => s.id);
const where = (f: Partial<typeof NO_FILTERS>): string[] => ids(filterStubs(stubs, { ...NO_FILTERS, ...f }));

describe('filterStubs', () => {
  it('returns everything when nothing is set', () => {
    expect(where({})).toEqual(['wong', 'beyonce', 'armed', 'lage']);
  });

  it('searches artist, venue, city, genre and song titles', () => {
    expect(where({ query: 'cory' })).toEqual(['wong']);
    expect(where({ query: 'music hall' })).toEqual(['armed']);
    expect(where({ query: 'newport' })).toEqual(['lage']);
    expect(where({ query: 'punk' })).toEqual(['armed']);
    expect(where({ query: 'assassin' })).toEqual(['wong']);
  });

  it('ignores case and accents, and needs every word', () => {
    expect(where({ query: 'BEYONCE' })).toEqual(['beyonce']);
    expect(where({ query: 'richmond jazz' })).toEqual([]);
    expect(where({ query: '  richmond   armed ' })).toEqual(['armed']);
  });

  it('filters by year, genre, venue and person', () => {
    expect(where({ year: '2023' })).toEqual(['wong', 'beyonce', 'lage']);
    expect(where({ genre: 'Jazz' })).toEqual(['lage']);
    expect(where({ venue: 'The National' })).toEqual(['wong']);
    expect(where({ person: 'Jordan' })).toEqual(['wong', 'armed']);
  });

  it('filters by rating and visibility', () => {
    expect(where({ minRating: 4 })).toEqual(['wong']);
    expect(where({ minRating: 3 })).toEqual(['wong', 'beyonce']);
    expect(where({ visibility: 'public' })).toEqual(['beyonce']);
  });

  it('filters by having a setlist, photos, or needing a check', () => {
    expect(where({ hasSetlist: true })).toEqual(['wong']);
    expect(where({ hasPhotos: true })).toEqual(['wong', 'lage']);
    expect(where({ needsChecking: true })).toEqual(['armed']);
  });

  it('combines filters', () => {
    expect(where({ year: '2023', person: 'Jordan', query: 'funk' })).toEqual(['wong']);
    expect(where({ year: '2024', hasSetlist: true })).toEqual([]);
  });
});

describe('small helpers', () => {
  it('fold lowers case and drops accents but keeps other scripts', () => {
    expect(fold('Sigur Rós')).toBe('sigur ros');
    expect(fold('방탄소년단')).toBe('방탄소년단');
  });

  it('needsChecking is true only for imports that were not exact', () => {
    expect(needsChecking(stubs[2])).toBe(true);
    expect(needsChecking(stubs[0])).toBe(false);
    expect(needsChecking({ import: { source: 'showbook', batchId: 'b', confidence: 'exact' } })).toBe(false);
  });

  it('photoCountOf prefers the photo list', () => {
    expect(photoCountOf({ photos: [{ url: 'a' }], photoCount: 9 })).toBe(1);
    expect(photoCountOf({ photoCount: 2 })).toBe(2);
    expect(photoCountOf({})).toBe(0);
  });

  it('activeFilterCount ignores the search box', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, query: 'x' })).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, year: '2023', hasPhotos: true, minRating: 2 })).toBe(3);
  });

  it('isPastGoing is true only for a going stub whose day has passed', () => {
    const today = new Date(2024, 9, 9, 10);
    expect(isPastGoing({ status: 'going', showDate: '2024-10-08', date: '' }, today)).toBe(true);
    expect(isPastGoing({ status: 'going', showDate: '2024-10-09', date: '' }, today)).toBe(false);
    expect(isPastGoing({ status: 'going', showDate: '2024-10-10', date: '' }, today)).toBe(false);
    expect(isPastGoing({ status: 'attended', showDate: '2024-10-01', date: '' }, today)).toBe(false);
    expect(isPastGoing({ status: 'going', date: '' }, today)).toBe(false);
  });
});

describe('facetsOf', () => {
  it('lists each choice once, years newest first, the rest in alphabetical order', () => {
    expect(facetsOf(stubs)).toEqual({
      years: ['2024', '2023'],
      genres: ['Funk', 'Jazz', 'Pop', 'Punk'],
      venues: ['FedExField', 'Newport Jazz Festival', 'Richmond Music Hall', 'The National'],
      people: ['Jamie', 'Jordan'],
    });
  });
});

describe('sortStubs', () => {
  it('sorts by date both ways, keeping running order within a day', () => {
    expect(ids(sortStubs(stubs, 'date', 'ascending'))).toEqual(['wong', 'beyonce', 'lage', 'armed']);
    expect(ids(sortStubs(stubs, 'date', 'descending'))).toEqual(['armed', 'lage', 'beyonce', 'wong']);
  });

  it('sorts artists ignoring a leading "The"', () => {
    expect(ids(sortStubs(stubs, 'artist', 'ascending'))).toEqual(['armed', 'beyonce', 'wong', 'lage']);
  });

  it('sorts by rating, unrated last when descending, ties newest first', () => {
    expect(ids(sortStubs(stubs, 'rating', 'descending'))).toEqual(['wong', 'beyonce', 'armed', 'lage']);
  });

  it('sorts by venue, city and genre', () => {
    expect(ids(sortStubs(stubs, 'venue', 'ascending'))[0]).toBe('beyonce');
    expect(ids(sortStubs(stubs, 'city', 'ascending'))[0]).toBe('beyonce');
    expect(ids(sortStubs(stubs, 'genre', 'descending'))[0]).toBe('armed');
  });

  it('does not change the list it was given', () => {
    const before = ids(stubs);
    sortStubs(stubs, 'artist', 'ascending');
    expect(ids(stubs)).toEqual(before);
  });
});

describe('groupByYear', () => {
  it('groups newest year first, newest show first, undated last', () => {
    const groups = groupByYear([...stubs, stub('undated', { showDate: undefined, date: '' })]);
    expect(groups.map((g) => [g.year, ids(g.stubs)])).toEqual([
      ['2024', ['armed']],
      ['2023', ['lage', 'beyonce', 'wong']],
      ['Undated', ['undated']],
    ]);
  });
});
