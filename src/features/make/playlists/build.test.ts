import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import {
  buildPlaylist, draftFromSaved, fileNameFor, firstValue, formatDuration, moveTrack, playlistCsv, playlistSources, playlistText, toSaved,
} from './build';
import type { PlaylistChoice } from './types';

const song = (title: string, extra: Record<string, unknown> = {}) => ({ title, encore: false, isCover: false, ...extra });
const stub = (id: string, artistName: string, showDate: string, songs: ReturnType<typeof song>[] | null, extra: Partial<StubRecord> = {}): StubRecord => ({
  id, userId: 'u', artistName, venueName: 'The National', city: 'Richmond', state: 'VA', date: '', showDate,
  status: 'attended', visibility: 'private', createdAt: '', updatedAt: '',
  ...(songs ? { setlist: { source: 'user', sets: [{ songs }] } } : {}),
  ...extra,
} as StubRecord);

const all: StubRecord[] = [
  stub('a', 'Thundercat', '2025-10-28', [song('Them Changes'), song('Funny Thing')], { venueName: 'The Anthem', city: 'Washington', state: 'DC' }),
  stub('b', 'Cory Wong', '2026-01-10', [song('Intro', { tape: true }), song('Lunchtime'), song('Purple Rain', { isCover: true, originalArtist: 'Prince' })]),
  stub('c', 'Thundercat', '2026-03-01', [song('Funny Thing'), song('Them Changes'), song('Dragonball Durag')]),
  stub('d', 'Phish', '2026-10-06', null),
  stub('e', 'Fonville + Fribush / Thundercat', '2026-11-01', null, {
    setlist: { source: 'user', sets: [{ name: 'Fonville + Fribush', songs: [song('Opener')] }, { name: 'Thundercat', songs: [song('Them Changes')] }] },
  }),
];

const choice = (extra: Partial<PlaylistChoice>): PlaylistChoice => ({ kind: 'year', value: '2026', order: 'played', covers: true, tape: false, picks: new Set(), ...extra });
const titles = (c: Partial<PlaylistChoice>): string[] => buildPlaylist(all, choice(c)).tracks.map((t) => t.title);

describe('playlistSources', () => {
  const sources = playlistSources(all);
  it('offers only shows that have a setlist, oldest first', () => {
    expect(sources.shows.map((s) => s.id)).toEqual(['a', 'b', 'c', 'e']);
  });
  it('lists years newest first, and artists and venues by name, each with its count', () => {
    expect(sources.years).toEqual([{ value: '2026', label: '2026', count: 3 }, { value: '2025', label: '2025', count: 1 }]);
    expect(sources.artists.map((a) => [a.label, a.count])).toEqual([['Cory Wong', 1], ['Fonville + Fribush', 1], ['Thundercat', 3]]);
    expect(sources.venues.map((v) => [v.label, v.count])).toEqual([['The Anthem', 1], ['The National', 3]]);
  });
  it('starts from the newest year', () => {
    expect(firstValue(sources, 'year')).toBe('2026');
    expect(firstValue(sources, 'shows')).toBe('');
  });
});

describe('buildPlaylist', () => {
  it('takes a year in the order played, without tape intros', () => {
    expect(titles({})).toEqual(['Lunchtime', 'Purple Rain', 'Funny Thing', 'Them Changes', 'Dragonball Durag', 'Opener', 'Them Changes']);
  });

  it('can leave out covers and bring back tape intros', () => {
    expect(titles({ covers: false, tape: true }).slice(0, 3)).toEqual(['Intro', 'Lunchtime', 'Funny Thing']);
  });

  it('keeps each song once, or puts the most played first', () => {
    expect(titles({ order: 'once' })).toEqual(['Lunchtime', 'Purple Rain', 'Funny Thing', 'Them Changes', 'Dragonball Durag', 'Opener']);
    expect(titles({ order: 'most' })).toEqual(['Them Changes', 'Lunchtime', 'Purple Rain', 'Funny Thing', 'Dragonball Durag', 'Opener']);
  });

  it('says how many times each song was played', () => {
    const tracks = buildPlaylist(all, choice({ order: 'once' })).tracks;
    expect(tracks.find((t) => t.title === 'Them Changes')?.times).toBe(2);
    expect(tracks.find((t) => t.title === 'Lunchtime')?.times).toBe(1);
  });

  it('takes only an artist\'s own sets from a double bill', () => {
    const draft = buildPlaylist(all, choice({ kind: 'artist', value: 'thundercat', order: 'most' }));
    expect(draft.tracks.map((t) => [t.title, t.times])).toEqual([['Them Changes', 3], ['Funny Thing', 2], ['Dragonball Durag', 1]]);
    expect(draft.name).toBe('Thundercat, live');
    expect(draft.description).toBe('Songs from 3 Thundercat shows I saw, most-played first. Made with Showbook.');
  });

  it('builds from a venue', () => {
    const draft = buildPlaylist(all, choice({ kind: 'venue', value: 'The Anthem' }));
    expect(draft.name).toBe('Nights at The Anthem');
    expect(draft.tracks.map((t) => t.title)).toEqual(['Them Changes', 'Funny Thing']);
    expect(draft.description).toBe('Songs from 1 show I saw (The Anthem · Washington, DC, Tuesday, October 28, 2025), in the order they were played. Made with Showbook.');
  });

  it('names a playlist from one picked show after the show', () => {
    const draft = buildPlaylist(all, choice({ kind: 'shows', picks: new Set(['b']) }));
    expect(draft.name).toBe('Cory Wong · The National, Jan 10, 2026');
    expect(draft.source).toEqual({ kind: 'shows', value: 'b', mode: 'played' });
  });

  it('builds from picked songs, tape and covers included, in show order', () => {
    const draft = buildPlaylist(all, choice({ kind: 'songs', covers: false, picks: new Set(['c:0:2', 'b:0:0', 'b:0:2']) }));
    expect(draft.tracks.map((t) => t.title)).toEqual(['Intro', 'Purple Rain', 'Dragonball Durag']);
    expect(draft.name).toBe('Setlist picks');
    expect(draft.description).toContain('hand-picked from setlists');
    expect(draft.tracks[1].cover).toBe('Prince');
  });

  it('gives an empty playlist when nothing fits', () => {
    expect(buildPlaylist(all, choice({ value: '2019' })).tracks).toEqual([]);
    expect(buildPlaylist([], choice({})).tracks).toEqual([]);
  });

  it('describes a year', () => {
    const draft = buildPlaylist(all, choice({}));
    expect(draft.name).toBe('Live in 2026');
    expect(draft.description).toBe('Songs from 3 shows I saw in 2026, in the order they were played. Made with Showbook.');
  });
});

describe('saving', () => {
  it('stores names within limits, valid Apple ids only, and no lookup details', () => {
    const draft = buildPlaylist(all, choice({ kind: 'venue', value: 'The Anthem' }));
    draft.name = '   ';
    draft.tracks[0].appleId = '1440833098';
    draft.tracks[0].apple = { appleId: '1440833098', name: 'Them Changes', artist: 'Thundercat', album: 'Drunk', art: '', preview: '', ms: 1, year: '2017', url: '' };
    draft.tracks[1].appleId = 'not-an-id';
    draft.appleLibraryId = 'p.abc123';
    const saved = toSaved(draft);
    expect(saved.name).toBe('Untitled playlist');
    expect(saved.tracks).toEqual([
      { title: 'Them Changes', artist: 'Thundercat', cover: '', showId: 'a', appleId: '1440833098' },
      { title: 'Funny Thing', artist: 'Thundercat', cover: '', showId: 'a', appleId: '' },
    ]);
    expect(saved.appleLibraryId).toBe('p.abc123');
    expect(toSaved({ ...draft, appleLibraryId: 'bad id!' }).appleLibraryId).toBe('');
  });

  it('opens a saved playlist with its Apple ids', () => {
    const saved = { id: 'p1', ...toSaved(buildPlaylist(all, choice({}))), createdAt: new Date(0), updatedAt: new Date(0) };
    saved.tracks[0].appleId = '42';
    const draft = draftFromSaved(saved);
    expect(draft.id).toBe('p1');
    expect(draft.tracks[0]).toMatchObject({ title: 'Lunchtime', appleId: '42' });
    expect(draft.tracks[0].apple).toBeUndefined();
  });
});

describe('editing and sharing', () => {
  it('moves a track up or down, and leaves the ends alone', () => {
    expect(moveTrack(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveTrack(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveTrack(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveTrack(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });

  const draft = buildPlaylist(all, choice({ kind: 'shows', picks: new Set(['b']) }));
  const showOf = (id: string) => all.find((s) => s.id === id);

  it('writes the list as text', () => {
    expect(playlistText(draft, showOf)).toBe('Cory Wong · The National, Jan 10, 2026\n\n1. Lunchtime — Cory Wong (Jan 10, 2026)\n2. Purple Rain — Cory Wong (Jan 10, 2026)');
  });

  it('writes a spreadsheet, quoting every cell and defusing formulas', () => {
    const risky = { tracks: [{ title: '=SUM(A1)', artist: 'Say "hi"', cover: '', showId: 'b' }] };
    const lines = playlistCsv(risky, showOf).split('\r\n');
    expect(lines[0]).toBe('"#","Song","Artist","Original artist","Show date","Venue","Apple Music"');
    expect(lines[1]).toBe('"1","\'=SUM(A1)","Say ""hi""","","2026-01-10","The National",""');
  });

  it('formats a running time and a file name', () => {
    expect(formatDuration(47 * 60000)).toBe('47 min');
    expect(formatDuration(72 * 60000)).toBe('1 hr 12 min');
    expect(fileNameFor('Révéler · Nights!')).toBe('reveler-nights.csv');
    expect(fileNameFor('봄날')).toBe('playlist.csv');
  });
});
