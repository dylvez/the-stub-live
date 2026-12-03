import { describe, expect, it } from 'vitest';
import type { StubSetlist } from '@/types';
import { flatSongs, normalizeSetlist, setLabel, setsFromFlat, songCount } from './setlist';

const song = (title: string, extra: Record<string, unknown> = {}) => ({ title, encore: false, isCover: false, ...extra });

describe('normalizeSetlist', () => {
  it('returns no sets for a missing or empty setlist', () => {
    expect(normalizeSetlist(undefined)).toEqual([]);
    expect(normalizeSetlist(null)).toEqual([]);
    expect(normalizeSetlist({ source: 'user' })).toEqual([]);
    expect(normalizeSetlist({ source: 'user', songs: [] })).toEqual([]);
    expect(normalizeSetlist({ source: 'user', sets: [] })).toEqual([]);
  });

  it('reads the current sets form', () => {
    const setlist: StubSetlist = {
      source: 'setlistfm',
      sets: [
        { name: 'Set 1', songs: [song('Lingus')] },
        { encore: 1, songs: [song('Shofukan', { isCover: true, originalArtist: 'Someone' })] },
      ],
    };
    const sets = normalizeSetlist(setlist);
    expect(sets).toHaveLength(2);
    expect(sets[0]).toEqual({ name: 'Set 1', encore: 0, songs: [song('Lingus')] });
    expect(sets[1].encore).toBe(1);
    expect(sets[1].songs[0]).toMatchObject({ title: 'Shofukan', encore: true, isCover: true, originalArtist: 'Someone' });
  });

  it('makes each song agree with the set it is in', () => {
    const sets = normalizeSetlist({
      source: 'user',
      sets: [{ encore: 2, songs: [song('Closer', { encore: false })] }, { songs: [song('Opener', { encore: true })] }],
    });
    expect(sets[0].songs[0].encore).toBe(true);
    expect(sets[1].songs[0].encore).toBe(false);
  });

  it('drops untitled songs and empty sets, and trims titles', () => {
    const sets = normalizeSetlist({
      source: 'user',
      sets: [
        { songs: [song('  One  '), song(''), song('   ')] },
        { name: 'Empty', songs: [] },
        { name: '  ', songs: [song('Two')] },
      ],
    });
    expect(sets).toHaveLength(2);
    expect(sets[0].songs.map((s) => s.title)).toEqual(['One']);
    expect(sets[1]).not.toHaveProperty('name');
  });

  it('keeps tape, notes and Genius fields', () => {
    const [set] = normalizeSetlist({
      source: 'setlistfm',
      sets: [{ songs: [song('Intro', { tape: true, notes: 'from tape', geniusId: 7 })] }],
    });
    expect(set.songs[0]).toMatchObject({ tape: true, notes: 'from tape', geniusId: 7 });
  });

  it('reads the older flat list as a main set and an encore', () => {
    const sets = normalizeSetlist({
      source: 'user',
      songs: [song('A'), song('B'), song('C', { encore: true }), song('D', { encore: true })],
    });
    expect(sets.map((s) => [s.encore, s.songs.map((x) => x.title)])).toEqual([[0, ['A', 'B']], [1, ['C', 'D']]]);
  });

  it('falls back to the flat list when sets holds nothing usable', () => {
    const sets = normalizeSetlist({ source: 'user', sets: [{ songs: [] }], songs: [song('A')] });
    expect(flatSongs({ source: 'user', sets: [{ songs: [] }], songs: [song('A')] }).map((s) => s.title)).toEqual(['A']);
    expect(sets).toHaveLength(1);
  });

  it('prefers sets when both forms are present', () => {
    const setlist: StubSetlist = { source: 'user', sets: [{ songs: [song('New')] }], songs: [song('Old')] };
    expect(flatSongs(setlist).map((s) => s.title)).toEqual(['New']);
  });

  it('survives malformed stored data', () => {
    const bad = { source: 'user', sets: [null, { songs: [null, { title: 5 }, song('Ok')] }] } as unknown as StubSetlist;
    expect(flatSongs(bad).map((s) => s.title)).toEqual(['Ok']);
  });
});

describe('setsFromFlat', () => {
  it('keeps stored order and numbers each encore', () => {
    const sets = setsFromFlat([song('A'), song('E1', { encore: true }), song('B'), song('E2', { encore: true })]);
    expect(sets.map((s) => s.encore)).toEqual([0, 1, 0, 2]);
    expect(sets.flatMap((s) => s.songs.map((x) => x.title))).toEqual(['A', 'E1', 'B', 'E2']);
  });

  it('treats a missing encore flag as the main set', () => {
    expect(setsFromFlat([{ title: 'A' }])).toEqual([{ encore: 0, songs: [{ title: 'A', encore: false, isCover: false }] }]);
  });
});

describe('songCount and flatSongs', () => {
  it('count across sets', () => {
    const setlist: StubSetlist = { source: 'user', sets: [{ songs: [song('A'), song('B')] }, { encore: 1, songs: [song('C')] }] };
    expect(songCount(setlist)).toBe(3);
    expect(flatSongs(setlist).map((s) => s.title)).toEqual(['A', 'B', 'C']);
    expect(songCount(undefined)).toBe(0);
  });
});

describe('setLabel', () => {
  it('names sets and encores', () => {
    const sets = normalizeSetlist({
      source: 'user',
      sets: [{ songs: [song('A')] }, { songs: [song('B')] }, { encore: 1, songs: [song('C')] }, { encore: 2, songs: [song('D')] }, { name: 'Acoustic', songs: [song('E')] }],
    });
    expect(sets.map((s, i) => setLabel(s, i, sets))).toEqual(['Set 1', 'Set 2', 'Encore', 'Encore 2', 'Acoustic']);
  });

  it('calls a lone main set just "Set"', () => {
    const sets = normalizeSetlist({ source: 'user', sets: [{ songs: [song('A')] }, { encore: 1, songs: [song('B')] }] });
    expect(setLabel(sets[0], 0, sets)).toBe('Set');
  });
});
