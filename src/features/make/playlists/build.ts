// Building a playlist from setlists. Pure: no network, no Firestore.

import type { StubRecord } from '@/types';
import { artistKeys, artistLabel } from '@/features/journal/lib/artists';
import { chronological, stubShowDate } from '@/features/journal/lib/dates';
import { formatDay, plural, whereLine } from '@/features/journal/lib/format';
import { songCount } from '@/features/journal/lib/setlist';
import { showSongs, songKey } from '@/features/journal/lib/songs';
import type { PlaylistChoice, PlaylistDraft, PlaylistTrack, SavedPlaylist } from './types';

export const NAME_MAX = 200;
export const DESCRIPTION_MAX = 1000;
export const TRACKS_MAX = 500;

export interface Counted {
  /** What is stored as the choice: the year, the artist key, or the venue name. */
  value: string;
  label: string;
  /** How many shows with a setlist. */
  count: number;
}

export interface PlaylistSources {
  /** Shows that have a setlist, oldest first. */
  shows: StubRecord[];
  /** Newest first. */
  years: Counted[];
  /** By name. */
  artists: Counted[];
  /** By name. */
  venues: Counted[];
}

/** What a playlist can be made from. */
export function playlistSources(stubs: readonly StubRecord[]): PlaylistSources {
  const shows = chronological(stubs.filter((s) => songCount(s.setlist) > 0));
  const tally = (pick: (stub: StubRecord) => string[]): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const stub of shows) for (const value of new Set(pick(stub))) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts;
  };
  const names = shows.map((s) => s.artistName);
  const byLabel = (a: Counted, b: Counted): number => a.label.localeCompare(b.label, 'en', { sensitivity: 'base' });
  return {
    shows,
    years: Array.from(tally((s) => [stubShowDate(s).slice(0, 4)].filter(Boolean)), ([value, count]) => ({ value, label: value, count }))
      .sort((a, b) => b.value.localeCompare(a.value)),
    artists: Array.from(tally((s) => artistKeys(s.artistName)), ([value, count]) => ({ value, label: artistLabel(value, names), count })).sort(byLabel),
    venues: Array.from(tally((s) => (s.venueName ? [s.venueName] : [])), ([value, count]) => ({ value, label: value, count })).sort(byLabel),
  };
}

/** The choice to start from: the newest year that has setlists. */
export function firstValue(sources: PlaylistSources, kind: PlaylistChoice['kind']): string {
  if (kind === 'year') return sources.years[0]?.value ?? '';
  if (kind === 'artist') return sources.artists[0]?.value ?? '';
  if (kind === 'venue') return sources.venues[0]?.value ?? '';
  return '';
}

function showsFor(sources: PlaylistSources, choice: PlaylistChoice): StubRecord[] {
  const { kind, value, picks } = choice;
  if (kind === 'year') return sources.shows.filter((s) => stubShowDate(s).startsWith(value));
  if (kind === 'artist') return sources.shows.filter((s) => artistKeys(s.artistName).includes(value));
  if (kind === 'venue') return sources.shows.filter((s) => s.venueName === value);
  if (kind === 'shows') return sources.shows.filter((s) => picks.has(s.id));
  return sources.shows;
}

/** Build a playlist from the choice. It has no songs when the choice gives nothing to draw on. */
export function buildPlaylist(stubs: readonly StubRecord[], choice: PlaylistChoice): PlaylistDraft {
  const sources = playlistSources(stubs);
  const byId = new Map(sources.shows.map((s) => [s.id, s]));
  const { kind, value, order } = choice;

  let songs;
  if (kind === 'songs') {
    songs = sources.shows.flatMap((s) => showSongs(s)).filter((song) => choice.picks.has(song.key));
  } else {
    songs = showsFor(sources, choice).flatMap((s) => showSongs(s, { covers: choice.covers, tape: choice.tape }));
    // On a double bill, an artist playlist takes only that act's sets.
    if (kind === 'artist') songs = songs.filter((song) => !song.multi || artistKeys(song.artist).includes(value));
  }

  const counts = new Map<string, number>();
  for (const song of songs) counts.set(songKey(song.artist, song.title), (counts.get(songKey(song.artist, song.title)) ?? 0) + 1);
  const timesOf = (song: { artist: string; title: string }): number => counts.get(songKey(song.artist, song.title)) ?? 1;

  // Counted before repeats are dropped, so a show whose songs were all heard earlier still counts.
  const showIds = Array.from(new Set(songs.map((song) => song.showId)));

  if (order !== 'played' && kind !== 'songs') {
    const seen = new Set<string>();
    songs = songs.filter((song) => {
      const key = songKey(song.artist, song.title);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (order === 'most') {
      songs = songs.map((song, i) => ({ song, i })).sort((a, b) => timesOf(b.song) - timesOf(a.song) || a.i - b.i).map((x) => x.song);
    }
  }

  const tracks: PlaylistTrack[] = songs.slice(0, TRACKS_MAX).map((song) => ({
    title: song.title, artist: song.artist, cover: song.cover, showId: song.showId, times: timesOf(song),
  }));

  const shows = showIds.map((id) => byId.get(id)).filter((s): s is StubRecord => !!s);
  const one = shows.length === 1 ? shows[0] : null;
  const artistName = kind === 'artist' ? artistLabel(value, sources.shows.map((s) => s.artistName)) : '';

  const name = kind === 'year' ? `Live in ${value}`
    : kind === 'artist' ? `${artistName}, live`
      : kind === 'venue' ? `Nights at ${value}`
        : one ? `${one.artistName} · ${one.venueName || one.city || ''}, ${formatDay(stubShowDate(one), 'short')}`
          : kind === 'songs' ? 'Setlist picks' : 'Picked shows';
  const how = kind === 'songs' ? 'hand-picked from setlists'
    : order === 'played' ? 'in the order they were played'
      : order === 'most' ? 'most-played first' : 'each song once';
  const from = kind === 'artist' ? plural(shows.length, `${artistName} show`) : plural(shows.length, 'show');
  const which = one ? ` (${whereLine(one)}, ${formatDay(stubShowDate(one), 'long')})`
    : kind === 'year' ? ` in ${value}` : kind === 'venue' ? ` at ${value}` : '';

  return {
    id: null,
    name: name.slice(0, NAME_MAX),
    description: `Songs from ${from} I saw${which}, ${how}. Made with Showbook.`.slice(0, DESCRIPTION_MAX),
    source: {
      kind,
      value: (kind === 'shows' || kind === 'songs' ? Array.from(choice.picks).slice(0, 20).join(',') : value).slice(0, 200),
      mode: order,
    },
    tracks,
    appleLibraryId: '',
  };
}

/** A saved playlist opened for editing. Songs keep their Apple Music ids. */
export function draftFromSaved(saved: SavedPlaylist): PlaylistDraft {
  return {
    id: saved.id,
    name: saved.name,
    description: saved.description,
    source: saved.source,
    tracks: saved.tracks.map((t) => ({ ...t })),
    appleLibraryId: saved.appleLibraryId,
  };
}

/** What is stored for a playlist: trimmed, within the limits, without the lookup details. */
export function toSaved(draft: PlaylistDraft): Omit<SavedPlaylist, 'id' | 'createdAt' | 'updatedAt'> {
  return {
    name: draft.name.trim().slice(0, NAME_MAX) || 'Untitled playlist',
    description: draft.description.trim().slice(0, DESCRIPTION_MAX),
    source: draft.source,
    tracks: draft.tracks.filter((t) => t.title.trim()).slice(0, TRACKS_MAX).map((t) => ({
      title: t.title.slice(0, 300),
      artist: t.artist.slice(0, 200),
      cover: t.cover.slice(0, 200),
      showId: t.showId,
      appleId: /^[0-9]{1,20}$/.test(t.appleId ?? '') ? t.appleId : '',
    })),
    appleLibraryId: /^[A-Za-z0-9.]{1,80}$/.test(draft.appleLibraryId) ? draft.appleLibraryId : '',
  };
}

/** Move the track at `index` one place up (-1) or down (1). Returns the same list if it cannot move. */
export function moveTrack<T>(tracks: readonly T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || index >= tracks.length || to < 0 || to >= tracks.length) return tracks.slice();
  const next = tracks.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

type ShowLookup = (id: string) => Pick<StubRecord, 'showDate' | 'date' | 'venueName'> | undefined;

/** The playlist as plain text: its name, then one numbered line a song. */
export function playlistText(draft: Pick<PlaylistDraft, 'name' | 'tracks'>, showOf: ShowLookup): string {
  const lines = draft.tracks.map((t, i) => {
    const show = showOf(t.showId);
    return `${i + 1}. ${t.title} — ${t.artist}${show ? ` (${formatDay(stubShowDate(show), 'short')})` : ''}`;
  });
  return `${draft.name}\n\n${lines.join('\n')}`;
}

/** A spreadsheet cell that starts with =, +, - or @ is treated as text, not a formula. */
function cell(value: string | number): string {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** The playlist as a CSV spreadsheet. */
export function playlistCsv(draft: Pick<PlaylistDraft, 'tracks'>, showOf: ShowLookup): string {
  const rows: (string | number)[][] = [['#', 'Song', 'Artist', 'Original artist', 'Show date', 'Venue', 'Apple Music']];
  draft.tracks.forEach((t, i) => {
    const show = showOf(t.showId);
    rows.push([i + 1, t.title, t.artist, t.cover, show ? stubShowDate(show) : '', show?.venueName ?? '', t.apple?.url ?? '']);
  });
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}

/** "47 min" or "1 hr 12 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min` : `${minutes} min`;
}

/** A file name made from the playlist's name. */
export function fileNameFor(name: string): string {
  const base = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${base || 'playlist'}.csv`;
}
