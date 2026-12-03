import { describe, expect, it, vi } from 'vitest';
import type { Home } from '../lib/stats';
import { MAX_CANDIDATES, candidateFromSetlistFm, matchRow, rank, score, sfmDate, type Candidate, type SfmSetlist } from './match';
import type { ParsedRow } from './parse';

const RICHMOND: Home = { city: 'Richmond', state: 'VA', lat: 37.5407, lng: -77.436 };
const row = (extra: Partial<ParsedRow> = {}): ParsedRow => ({ key: 1, raw: '', artist: 'Thundercat', ...extra });
const cand = (extra: Partial<Candidate> = {}): Candidate => ({
  setlistfmId: 'x', artist: 'Thundercat', date: '2025-10-28', venue: 'The Anthem', city: 'Washington', state: 'DC', country: 'US',
  geo: { lat: 38.9072, lng: -77.0369 }, sets: [], songCount: 0, ...extra,
});

describe('candidateFromSetlistFm', () => {
  const raw: SfmSetlist = {
    id: '73ba8299',
    url: 'https://www.setlist.fm/setlist/x.html',
    eventDate: '21-02-2023',
    artist: { name: 'Cory Wong' },
    venue: { name: 'The National', city: { name: 'Richmond', state: 'Virginia', stateCode: 'VA', coords: { lat: 37.55, long: -77.46 }, country: { code: 'US' } } },
    sets: { set: [
      { name: 'Set 1:', song: [{ name: 'Lunchtime' }, { name: '' }, { name: 'Intro', tape: true, info: 'from tape' }] },
      { name: 'Encore', encore: 1, song: [{ name: 'Purple Rain', cover: { name: 'Prince' } }] },
      { song: [] },
    ] },
  };

  it('maps the show, its place and its sets', () => {
    expect(candidateFromSetlistFm(raw)).toEqual({
      setlistfmId: '73ba8299',
      url: 'https://www.setlist.fm/setlist/x.html',
      artist: 'Cory Wong',
      date: '2023-02-21',
      venue: 'The National',
      city: 'Richmond',
      state: 'VA',
      country: 'US',
      geo: { lat: 37.55, lng: -77.46 },
      sets: [
        { name: 'Set 1', encore: 0, songs: [{ title: 'Lunchtime', encore: false, isCover: false }, { title: 'Intro', encore: false, isCover: false, notes: 'from tape', tape: true }] },
        { encore: 1, songs: [{ title: 'Purple Rain', encore: true, isCover: true, originalArtist: 'Prince' }] },
      ],
      songCount: 3,
    });
  });

  it('copes with a show that has no songs, no coordinates, or a foreign region code', () => {
    const bare = candidateFromSetlistFm({ id: 'a', eventDate: '01-06-2024', artist: { name: 'X' }, venue: { name: 'Hall', city: { name: 'London', stateCode: 'H9', country: { code: 'GB' } } } });
    expect(bare).toMatchObject({ date: '2024-06-01', city: 'London', country: 'GB', sets: [], songCount: 0 });
    expect(bare).not.toHaveProperty('state');
    expect(bare).not.toHaveProperty('geo');
  });

  it('rejects an entry with no id or an unreadable date', () => {
    expect(candidateFromSetlistFm({ id: '', eventDate: '21-02-2023' })).toBeNull();
    expect(candidateFromSetlistFm({ id: 'a', eventDate: '2023-02-21' })).toBeNull();
  });

  it('writes dates the way setlist.fm wants them', () => {
    expect(sfmDate('2023-02-21')).toBe('21-02-2023');
  });
});

describe('rank', () => {
  it('is exact when artist and date agree and no place was typed', () => {
    const result = rank(row({ date: '2025-10-28' }), [cand()], RICHMOND);
    expect(result.state).toBe('exact');
    expect(result.candidates).toHaveLength(1);
  });

  it('is exact when the typed city or venue also agrees', () => {
    expect(rank(row({ date: '2025-10-28', city: 'washington' }), [cand()], RICHMOND).state).toBe('exact');
    expect(rank(row({ date: '2025-10-28', venue: 'Anthem' }), [cand()], RICHMOND).state).toBe('exact');
  });

  it('is only likely when the date agrees but the typed place does not', () => {
    expect(rank(row({ date: '2025-10-28', city: 'Richmond', venue: 'The National' }), [cand()], RICHMOND).state).toBe('likely');
  });

  it('is likely when the date is a day off', () => {
    const result = rank(row({ date: '2025-10-29' }), [cand()], RICHMOND);
    expect(result.state).toBe('likely');
    expect(result.candidates[0].date).toBe('2025-10-28');
  });

  it('is unmatched when nothing was found, or only other artists', () => {
    expect(rank(row({ date: '2025-10-28' }), [], RICHMOND)).toEqual({ state: 'unmatched', candidates: [] });
    expect(rank(row({ date: '2025-10-28' }), [cand({ artist: 'A Thunder Tribute Band' })], RICHMOND).state).toBe('unmatched');
  });

  it('matches name variants and double bills', () => {
    expect(rank(row({ artist: 'Julian Lage Trio', date: '2025-10-28' }), [cand({ artist: 'Julian Lage' })], null).state).toBe('exact');
    expect(rank(row({ artist: 'Lamb of God / Mastodon', date: '2025-10-28' }), [cand({ artist: 'Mastodon' })], null).state).toBe('exact');
    expect(rank(row({ artist: 'Joshua Redman 3x3', date: '2025-10-28' }), [cand({ artist: 'Joshua Redman' })], null).state).toBe('exact');
    expect(rank(row({ artist: 'Sigur Ros', date: '2025-10-28' }), [cand({ artist: 'Sigur Rós' })], null).state).toBe('exact');
  });

  it('with only a year, prefers shows near home and never calls it exact', () => {
    const far = cand({ setlistfmId: 'la', date: '2025-03-01', venue: 'The Wiltern', city: 'Los Angeles', state: 'CA', geo: { lat: 34.05, lng: -118.24 } });
    const near = cand({ setlistfmId: 'dc', date: '2025-10-28' });
    const home = cand({ setlistfmId: 'rva', date: '2025-06-01', venue: 'The National', city: 'Richmond', state: 'VA', geo: { lat: 37.54, lng: -77.43 } });
    const newYork = cand({ setlistfmId: 'ny', date: '2025-02-01', venue: 'Village Vanguard', city: 'New York', state: 'NY', geo: { lat: 40.73, lng: -74.0 } });
    const result = rank(row({ year: '2025' }), [far, newYork, near, home], RICHMOND);
    expect(result.state).toBe('likely');
    expect(result.candidates.map((c) => c.setlistfmId)).toEqual(['rva', 'dc', 'ny', 'la']);
  });

  it('with a month and year, keeps to that month when it can', () => {
    const june = cand({ setlistfmId: 'june', date: '2025-06-01' });
    const october = cand({ setlistfmId: 'oct', date: '2025-10-28' });
    expect(rank(row({ year: '2025', month: 10 }), [june, october], RICHMOND).candidates.map((c) => c.setlistfmId)).toEqual(['oct']);
    expect(rank(row({ year: '2025', month: 3 }), [june, october], RICHMOND).candidates).toHaveLength(2);
  });

  it('uses a typed venue or city to pick among several', () => {
    const a = cand({ setlistfmId: 'a', venue: 'The Anthem' });
    const b = cand({ setlistfmId: 'b', venue: '9:30 Club', date: '2025-10-27' });
    expect(rank(row({ year: '2025', venue: '9:30 Club' }), [a, b], null).candidates[0].setlistfmId).toBe('b');
  });

  it('prefers the entry that has songs when two are otherwise the same', () => {
    const empty = cand({ setlistfmId: 'empty' });
    const full = cand({ setlistfmId: 'full', songCount: 18 });
    expect(rank(row({ date: '2025-10-28' }), [empty, full], null).candidates[0].setlistfmId).toBe('full');
  });

  it('offers at most a handful', () => {
    const many = Array.from({ length: 12 }, (_, i) => cand({ setlistfmId: `s${i}`, date: `2025-01-${String(i + 1).padStart(2, '0')}` }));
    expect(rank(row({ year: '2025' }), many, null).candidates).toHaveLength(MAX_CANDIDATES);
  });
});

describe('score', () => {
  it('counts a same-day match above a next-day one, and a place match on top', () => {
    const same = score(row({ date: '2025-10-28' }), cand(), null);
    const nextDay = score(row({ date: '2025-10-29' }), cand(), null);
    const withCity = score(row({ date: '2025-10-28', city: 'Washington', state: 'dc' }), cand(), null);
    expect(same).toBeGreaterThan(nextDay);
    expect(withCity).toBeGreaterThan(same);
  });
});

describe('matchRow', () => {
  it('searches by date when there is one, and stops there when it finds the show', async () => {
    const search = vi.fn(async () => [cand()]);
    const result = await matchRow(row({ date: '2025-10-28' }), search, RICHMOND);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith({ artistName: 'Thundercat', date: '2025-10-28' });
    expect(result.state).toBe('exact');
  });

  it('when the date finds nothing, looks nearby that year and offers shows within a few days', async () => {
    const search = vi.fn(async (q: { date?: string }) => (q.date ? [] : [cand({ setlistfmId: 'near', date: '2025-10-27' }), cand({ setlistfmId: 'far', date: '2025-03-01' })]));
    const result = await matchRow(row({ date: '2025-10-28' }), search, RICHMOND);
    expect(search).toHaveBeenNthCalledWith(2, { artistName: 'Thundercat', year: '2025', stateCode: 'VA' });
    expect(result.state).toBe('likely');
    expect(result.candidates.map((c) => c.setlistfmId)).toEqual(['near']);
  });

  it('uses the typed city, in place of the home state, to narrow the search', async () => {
    const search = vi.fn(async () => []);
    await matchRow(row({ date: '2025-10-28', city: 'Washington' }), search, RICHMOND);
    expect(search).toHaveBeenNthCalledWith(2, { artistName: 'Thundercat', year: '2025', cityName: 'Washington' });
  });

  it('with only a year, looks near home first and anywhere only if that finds nothing', async () => {
    const local = vi.fn(async () => [cand({ setlistfmId: 'rva', city: 'Richmond', state: 'VA' })]);
    const found = await matchRow(row({ year: '2025', month: 10 }), local, RICHMOND);
    expect(local).toHaveBeenCalledTimes(1);
    expect(local).toHaveBeenCalledWith({ artistName: 'Thundercat', year: '2025', stateCode: 'VA' });
    expect(found.candidates[0].setlistfmId).toBe('rva');

    const elsewhere = vi.fn(async (q: { stateCode?: string }) => (q.stateCode ? [] : [cand()]));
    const fallback = await matchRow(row({ year: '2025' }), elsewhere, RICHMOND);
    expect(elsewhere).toHaveBeenNthCalledWith(2, { artistName: 'Thundercat', year: '2025' });
    expect(fallback.state).toBe('likely');
  });

  it('with no date, no city and no home, makes one plain search', async () => {
    const search = vi.fn(async () => []);
    await matchRow(row(), search, null);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith({ artistName: 'Thundercat' });
    await matchRow(row({ date: '2025-10-28' }), search, null);
    expect(search).toHaveBeenLastCalledWith({ artistName: 'Thundercat', date: '2025-10-28' });
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('never makes more than two requests for a row', async () => {
    const search = vi.fn(async () => []);
    await matchRow(row({ year: '2025', city: 'Richmond' }), search, RICHMOND);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('searches a double bill by its first act', async () => {
    const search = vi.fn(async () => [cand({ artist: 'Lamb of God' })]);
    const result = await matchRow(row({ artist: 'Lamb of God / Mastodon', date: '2025-10-28' }), search, null);
    expect(search).toHaveBeenCalledWith({ artistName: 'Lamb of God', date: '2025-10-28' });
    expect(result.state).toBe('exact');
  });

  it('lets a failed search surface as an error', async () => {
    await expect(matchRow(row(), async () => { throw new Error('offline'); }, null)).rejects.toThrow('offline');
  });
});
