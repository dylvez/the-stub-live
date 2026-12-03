// Turns shows from the Showbook catalog (../concert-catalog/data/shows.json) into stubs.
// Pure: no Firebase, no file access. Used by scripts/import-showbook.ts.
// See docs/superpowers/specs/2026-12-03-showbook-archive-design.md, section 7.

import { isIsoDay, noonUtc, type DateLike } from '../../src/features/journal/lib/dates.ts';
import { findSameShow } from '../../src/features/journal/lib/duplicates.ts';
import type {
  SetlistSet, SetlistSong, StubLink, StubRecord, StubSetlist, StubVideo,
} from '../../src/types/stub.ts';

export const SHOWBOOK_BATCH = 'showbook';

/** Limits enforced by firestore.rules. The import refuses anything over them. */
export const MAX_LINKS = 20;
export const MAX_PRIVATE_NOTES = 5000;

// ---- Showbook's shapes (only the fields the import reads) ----

interface ShowbookSong {
  name?: string | null;
  cover?: string | null;
  info?: string | null;
  tape?: boolean | null;
}

interface ShowbookSet {
  name?: string | null;
  encore?: number | null;
  songs?: (ShowbookSong | string)[] | null;
}

interface ShowbookSetlist {
  /** Who played, as setlist.fm names them. Acts on a shared bill are separated by " / ". */
  artist?: string | null;
  source?: string | null;
  id?: string | null;
  url?: string | null;
  sets?: ShowbookSet[] | null;
}

interface ShowbookMedia {
  type?: string;
  provider?: string;
  videoId?: string;
  title?: string;
  channel?: string;
  publishedAt?: string;
}

export interface ShowbookShow {
  id: string;
  artist: string;
  genre?: string | null;
  date: string;
  venue?: string | null;
  city?: string | null;
  state?: string | null;
  attendees?: string[] | null;
  setlist?: ShowbookSetlist | string[] | null;
  setlistUrl?: string | null;
  playlists?: Record<string, string | null | undefined> | null;
  media?: ShowbookMedia[] | null;
  links?: { label?: string | null; url?: string | null }[] | null;
  notes?: string | null;
}

/** A stub ready to save. Dates are plain Dates; Firestore stores them as Timestamps. */
export type ImportedStub = Omit<StubRecord, 'date' | 'createdAt' | 'updatedAt'> & {
  date: Date;
  createdAt: Date;
  updatedAt: Date;
};

export interface MapOptions {
  /** Firebase Auth uid of the person the stubs belong to. */
  uid: string;
  /** That person's name in Showbook's attendee lists. It is left out of `companions`. */
  ownerName: string;
  /** "City,ST" to [lat, lng], from Showbook's stats map. */
  cityCoords?: ReadonlyMap<string, readonly [number, number]>;
  /** The time to stamp as created and updated. */
  now: Date;
}

export interface MapResult {
  stubs: ImportedStub[];
  /** Shows that could not be imported, with the reason. */
  problems: { showId: string; problem: string }[];
}

const PLAYLIST_LABELS: Record<string, string> = {
  spotify: 'Spotify playlist',
  appleMusic: 'Apple Music playlist',
  youtube: 'YouTube playlist',
};

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** The Firestore document id for a Showbook show. The same show always gets the same id. */
export function stubIdFor(showId: string): string {
  return `imp-${SHOWBOOK_BATCH}-${showId}`;
}

/** Showbook marks some places with a country in the state field. */
function place(state: string): { state?: string; country: string } {
  if (state === 'UK') return { country: 'GB' };
  return state ? { state, country: 'US' } : { country: 'US' };
}

function mapSong(raw: ShowbookSong | string, inEncore: boolean): SetlistSong | null {
  const song: ShowbookSong = typeof raw === 'string' ? { name: raw } : raw ?? {};
  const title = text(song.name);
  if (!title) return null;
  const originalArtist = text(song.cover);
  const notes = text(song.info);
  return {
    title,
    encore: inEncore,
    isCover: !!originalArtist,
    ...(originalArtist ? { originalArtist } : {}),
    ...(notes ? { notes } : {}),
    ...(song.tape ? { tape: true } : {}),
  };
}

/** "Set 1:" becomes "Set 1"; "Encore" and "Encore 2" are dropped because `encore` says it. */
function setName(raw: unknown): string | undefined {
  const name = text(raw).replace(/:$/, '').trim();
  if (!name || /^encore(\s+\d+)?$/i.test(name)) return undefined;
  return name;
}

export function mapSetlist(raw: ShowbookShow['setlist'], showArtist = ''): StubSetlist | undefined {
  if (!raw) return undefined;
  const source: ShowbookSetlist = Array.isArray(raw) ? { sets: [{ songs: raw }] } : raw;
  const sets: SetlistSet[] = [];
  for (const rawSet of source.sets ?? []) {
    const encore = typeof rawSet?.encore === 'number' && rawSet.encore > 0 ? Math.floor(rawSet.encore) : 0;
    const songs = (rawSet?.songs ?? [])
      .map((s) => mapSong(s, encore > 0))
      .filter((s): s is SetlistSong => s !== null);
    if (songs.length === 0) continue;
    const name = setName(rawSet.name);
    sets.push({ ...(name ? { name } : {}), encore, songs });
  }
  if (sets.length === 0) return undefined;
  const fromSetlistFm = text(source.source) === 'setlist.fm';
  const id = text(source.id);
  const url = text(source.url);
  const artist = text(source.artist);
  return {
    sets,
    // Kept only when it says something the stub's own artist does not.
    ...(artist && artist !== showArtist ? { artist } : {}),
    // The same songs as one flat list, which is what the build that is live today reads.
    // Without it that build's stub page fails on an imported setlist. New code reads `sets`.
    songs: sets.flatMap((set) => set.songs),
    source: fromSetlistFm ? 'setlistfm' : 'user',
    ...(fromSetlistFm && id ? { setlistfmId: id } : {}),
    ...(url ? { url } : {}),
  };
}

function mapVideos(media: ShowbookShow['media']): StubVideo[] {
  const videos: StubVideo[] = [];
  for (const m of media ?? []) {
    if (m?.type !== 'video' || m.provider !== 'youtube' || !text(m.videoId)) continue;
    const channel = text(m.channel);
    const publishedAt = text(m.publishedAt);
    videos.push({
      provider: 'youtube',
      videoId: text(m.videoId),
      title: text(m.title) || 'Video',
      ...(channel ? { channel } : {}),
      ...(publishedAt ? { publishedAt } : {}),
    });
  }
  return videos;
}

function mapLinks(show: ShowbookShow, hasSetlist: boolean): StubLink[] {
  const links: StubLink[] = [];
  const seen = new Set<string>();
  const add = (label: string, url: string): void => {
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    links.push({ label: label || 'Link', url });
  };
  for (const link of show.links ?? []) add(text(link?.label), text(link?.url));
  // A setlist.fm page with no songs yet is still worth keeping as a link.
  if (!hasSetlist) add('setlist.fm', text(show.setlistUrl));
  for (const [service, url] of Object.entries(show.playlists ?? {})) {
    add(PLAYLIST_LABELS[service] ?? `${service} playlist`, text(url));
  }
  return links;
}

/** Map one show. Throws with a plain reason when the show cannot be imported. */
export function mapShow(show: ShowbookShow, sortIndex: number | undefined, options: MapOptions): ImportedStub {
  const showId = text(show.id);
  if (!showId) throw new Error('has no id');
  if (!/^[A-Za-z0-9_-]+$/.test(showId)) throw new Error('has an id that cannot be used as a document id');
  const artistName = text(show.artist);
  if (!artistName) throw new Error('has no artist');
  if (!isIsoDay(show.date)) throw new Error(`has a date that is not YYYY-MM-DD: ${String(show.date)}`);

  const owner = options.ownerName.trim().toLowerCase();
  const companions = Array.from(new Set((show.attendees ?? []).map(text).filter(Boolean)))
    .filter((name) => name.toLowerCase() !== owner);

  const setlist = mapSetlist(show.setlist, artistName);
  const videos = mapVideos(show.media);
  const links = mapLinks(show, !!setlist);
  if (links.length > MAX_LINKS) throw new Error(`has ${links.length} links; the limit is ${MAX_LINKS}`);
  const privateNotes = text(show.notes);
  if (privateNotes.length > MAX_PRIVATE_NOTES) {
    throw new Error(`has notes of ${privateNotes.length} characters; the limit is ${MAX_PRIVATE_NOTES}`);
  }

  const city = text(show.city);
  const rawState = text(show.state);
  const coords = options.cityCoords?.get(`${city},${rawState}`);
  const genre = text(show.genre);

  return {
    id: stubIdFor(showId),
    userId: options.uid,
    artistName,
    // The owner's own venue is authoritative. It is copied as typed, never corrected.
    venueName: text(show.venue) || 'Unknown Venue',
    date: noonUtc(show.date),
    showDate: show.date,
    ...(sortIndex === undefined ? {} : { sortIndex }),
    ...(genre ? { genre } : {}),
    ...(city ? { city } : {}),
    ...place(rawState),
    ...(coords ? { geo: { lat: coords[0], lng: coords[1] } } : {}),
    companions,
    highlights: [],
    photos: [],
    photoCount: 0,
    ...(setlist ? { setlist } : {}),
    ...(videos.length > 0 ? { videos } : {}),
    ...(links.length > 0 ? { links } : {}),
    ...(privateNotes ? { privateNotes } : {}),
    import: { source: 'showbook', sourceId: showId, batchId: SHOWBOOK_BATCH, confidence: 'exact' },
    status: 'attended',
    visibility: 'private',
    reactions: [],
    comments: [],
    shares: 0,
    createdAt: options.now,
    updatedAt: options.now,
  };
}

/**
 * Map the whole catalog. Shows on the same day keep the order they have in the file, which is
 * the running order of a festival day; they get `sortIndex` 0, 1, 2 and so on. A show that is
 * alone on its day gets no `sortIndex`.
 */
export function mapShows(shows: readonly ShowbookShow[], options: MapOptions): MapResult {
  const perDay = new Map<string, number>();
  for (const show of shows) perDay.set(show.date, (perDay.get(show.date) ?? 0) + 1);

  const nextIndex = new Map<string, number>();
  const seenIds = new Set<string>();
  const stubs: ImportedStub[] = [];
  const problems: MapResult['problems'] = [];

  for (const show of shows) {
    const showId = text(show?.id) || '(no id)';
    try {
      if (seenIds.has(showId)) throw new Error('appears twice in the catalog');
      const shared = (perDay.get(show.date) ?? 0) > 1;
      const index = nextIndex.get(show.date) ?? 0;
      if (shared) nextIndex.set(show.date, index + 1);
      stubs.push(mapShow(show, shared ? index : undefined, options));
      seenIds.add(showId);
    } catch (err) {
      problems.push({ showId, problem: err instanceof Error ? err.message : String(err) });
    }
  }
  return { stubs, problems };
}

/**
 * Read "City,ST": [lat, lng] pairs out of Showbook's app.js, where the stats map keeps them.
 * Only the number pairs are read; nothing in that file is run.
 */
export function readCityCoords(appJs: string): Map<string, [number, number]> {
  const coords = new Map<string, [number, number]>();
  const pair = /"([^"\n]+,[A-Z]{2})":\s*\[\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\s*\]/g;
  for (const m of appJs.matchAll(pair)) {
    const lat = Number(m[2]);
    const lng = Number(m[3]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) coords.set(m[1], [lat, lng]);
  }
  return coords;
}

/** The parts of a stub that come from Showbook, for telling whether the catalog has changed. */
export function sourceFingerprint(stub: Record<string, unknown>): string {
  const keys = [
    'artistName', 'venueName', 'showDate', 'sortIndex', 'genre', 'city', 'state', 'country', 'geo',
    'companions', 'setlist', 'videos', 'links', 'privateNotes',
  ];
  const sortKeys = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, v]) => [k, sortKeys(v)]),
      );
    }
    return value;
  };
  return JSON.stringify(keys.map((key) => sortKeys(stub[key] ?? null)));
}

/** A stub already in the archive, as far as duplicate checking needs to know it. */
export interface ExistingStub {
  id: string;
  artistName?: string;
  showDate?: string;
  date?: DateLike;
  /** Present on stubs that came from an import; those are matched by id, not here. */
  import?: unknown;
}

/**
 * Shows the owner has already recorded by hand: a stub that did not come from an import, on
 * the same day or the day either side (a late show can be dated after midnight), where the
 * two share an act or one artist name contains the other ("Fred Hersch" and "Fred Hersch &
 * esperanza spalding"). Returns the hand-made stub's id for each matching import.
 */
export function findHandMadeMatches(
  stubs: readonly ImportedStub[],
  existing: readonly ExistingStub[],
): Map<string, string> {
  const handMade = existing.filter((e) => !e.import);
  const matches = new Map<string, string>();
  for (const stub of stubs) {
    const hit = findSameShow(stub, handMade);
    if (hit) matches.set(stub.id, hit.id);
  }
  return matches;
}

/** Fields the fill may add to a hand-made stub, and only when the stub has nothing there. */
const FILLABLE = [
  'genre', 'city', 'state', 'country', 'geo', 'sortIndex', 'companions', 'setlist', 'videos',
  'links', 'privateNotes',
] as const;

const PERSONAL: ReadonlySet<string> = new Set(['companions', 'links', 'privateNotes']);

const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

export interface FillPlan {
  /** What to write. Never contains a field the stub already has a value for. */
  patch: Record<string, unknown>;
  /** The fillable fields that will be added. */
  filled: string[];
  /** Fillable fields the stub already had, which are kept as they are. */
  kept: string[];
  /** Where the hand-made stub and Showbook disagree on a name. Reported, never changed. */
  mismatches: string[];
}

/**
 * Plan how to fill a stub the owner made by hand from the matching Showbook show. Their
 * artist, venue, date, rating, vibe, highlights, story, photos and visibility are never
 * touched. Showbook only supplies what the stub does not have yet, plus the show date and a
 * link back to the Showbook show so later imports recognise it.
 */
/**
 * The performer name to add to an already-imported stub's setlist, or null to leave it alone.
 * Only when the stub has none, Showbook has one, and the stub still holds the setlist that was
 * imported (same setlist.fm id, or the same songs in the same order).
 */
export function planSetlistArtist(existing: Record<string, unknown>, mapped: ImportedStub): string | null {
  const wanted = mapped.setlist?.artist;
  const theirs = existing.setlist as StubSetlist | undefined;
  if (!wanted || !theirs || text(theirs.artist)) return null;
  const titles = (setlist: StubSetlist): string =>
    (setlist.sets ?? []).flatMap((set) => set.songs ?? []).map((song) => text(song.title)).join('\n');
  const sameId = !!theirs.setlistfmId && theirs.setlistfmId === mapped.setlist?.setlistfmId;
  const sameSongs = !!mapped.setlist && titles(theirs) !== '' && titles(theirs) === titles(mapped.setlist);
  return sameId || sameSongs ? wanted : null;
}

export function planFill(existing: Record<string, unknown>, mapped: ImportedStub, now: Date): FillPlan {
  const source = mapped as unknown as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  const filled: string[] = [];
  const kept: string[] = [];

  const isPrivate = existing.visibility === 'private';
  for (const field of FILLABLE) {
    if (isEmpty(source[field])) continue;
    // Who came, private notes and links are personal. They never go onto a stub other people can see.
    if (!isPrivate && PERSONAL.has(field)) continue;
    if (isEmpty(existing[field])) {
      patch[field] = source[field];
      filled.push(field);
    } else {
      kept.push(field);
    }
  }

  if (existing.showDate !== mapped.showDate) patch.showDate = mapped.showDate;
  patch.import = { ...mapped.import, linkedOnly: true };
  patch.updatedAt = now;

  const mismatches: string[] = [];
  const differs = (a: unknown, b: unknown): boolean => text(a).toLowerCase() !== text(b).toLowerCase();
  if (differs(existing.artistName, mapped.artistName)) {
    mismatches.push(`artist: yours "${text(existing.artistName)}", Showbook "${mapped.artistName}"`);
  }
  if (differs(existing.venueName, mapped.venueName)) {
    mismatches.push(`venue: yours "${text(existing.venueName)}", Showbook "${mapped.venueName}"`);
  }
  return { patch, filled, kept, mismatches };
}
