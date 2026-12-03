// Matching a typed show against setlist.fm. Pure, apart from the search function it is given.

import type { SetlistSet, SetlistSong } from '@/types';
import { artistKeys, artistParts } from '../lib/artists';
import { daysBetween } from '../lib/dates';
import { fold } from '../lib/filters';
import { milesBetween, type Home } from '../lib/stats';
import type { ParsedRow } from './parse';

/** One show on setlist.fm that a typed row might be. */
export interface Candidate {
  setlistfmId: string;
  url?: string;
  artist: string;
  /** "YYYY-MM-DD" */
  date: string;
  venue: string;
  city: string;
  state?: string;
  country?: string;
  geo?: { lat: number; lng: number };
  sets: SetlistSet[];
  songCount: number;
}

/**
 * exact: the artist and date agree, and so does the place if one was typed.
 * likely: one or more shows that fit in part; the person picks one or none.
 * unmatched: nothing found.
 */
export type MatchState = 'exact' | 'likely' | 'unmatched';

export interface MatchResult {
  state: MatchState;
  /** Best first. At most MAX_CANDIDATES. */
  candidates: Candidate[];
}

export interface SetlistQuery {
  artistName: string;
  /** "YYYY-MM-DD" */
  date?: string;
  year?: string;
  /** Narrow to a city by name. */
  cityName?: string;
  /** Narrow to a US state, by its two-letter code. */
  stateCode?: string;
}

export type SetlistSearch = (query: SetlistQuery) => Promise<Candidate[]>;

export const MAX_CANDIDATES = 4;

// ---------- reading setlist.fm's own shape ----------

interface SfmSong { name?: string; info?: string; tape?: boolean; cover?: { name?: string } }
interface SfmSet { name?: string; encore?: number; song?: SfmSong[] }
export interface SfmSetlist {
  id: string;
  url?: string;
  eventDate: string;
  artist?: { name?: string };
  venue?: {
    name?: string;
    city?: { name?: string; state?: string; stateCode?: string; coords?: { lat?: number; long?: number }; country?: { code?: string } };
  };
  sets?: { set?: SfmSet[] };
}

/** setlist.fm writes dates as DD-MM-YYYY. */
function isoFromSfm(date: string): string {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(date ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

export function sfmDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}

export function candidateFromSetlistFm(raw: SfmSetlist): Candidate | null {
  const date = isoFromSfm(raw.eventDate);
  if (!raw.id || !date) return null;
  const sets: SetlistSet[] = [];
  for (const set of raw.sets?.set ?? []) {
    const encore = typeof set.encore === 'number' && set.encore > 0 ? set.encore : 0;
    const songs: SetlistSong[] = [];
    for (const song of set.song ?? []) {
      const title = (song.name ?? '').trim();
      if (!title) continue;
      const originalArtist = (song.cover?.name ?? '').trim();
      const notes = (song.info ?? '').trim();
      songs.push({
        title,
        encore: encore > 0,
        isCover: !!originalArtist,
        ...(originalArtist ? { originalArtist } : {}),
        ...(notes ? { notes } : {}),
        ...(song.tape ? { tape: true } : {}),
      });
    }
    if (songs.length === 0) continue;
    const name = (set.name ?? '').replace(/:$/, '').trim();
    sets.push({ ...(name && !/^encore(\s+\d+)?$/i.test(name) ? { name } : {}), encore, songs });
  }
  const city = raw.venue?.city;
  const lat = city?.coords?.lat;
  const lng = city?.coords?.long;
  const country = city?.country?.code;
  // US state codes come as "VA"; elsewhere stateCode is a region number, so it is left out.
  const state = country === 'US' || !country ? city?.stateCode : undefined;
  return {
    setlistfmId: raw.id,
    ...(raw.url ? { url: raw.url } : {}),
    artist: raw.artist?.name ?? '',
    date,
    venue: raw.venue?.name ?? '',
    city: city?.name ?? '',
    ...(state ? { state } : {}),
    ...(country ? { country } : {}),
    ...(typeof lat === 'number' && typeof lng === 'number' ? { geo: { lat, lng } } : {}),
    sets,
    songCount: sets.reduce((n, s) => n + s.songs.length, 0),
  };
}

// ---------- ranking ----------

const plain = (text: string | undefined): string => fold(text ?? '').replace(/[^\p{L}\p{N}]+/gu, '');

function sameArtist(typed: string, found: string): boolean {
  const theirs = new Set(artistKeys(found));
  if (artistKeys(typed).some((key) => theirs.has(key))) return true;
  const a = plain(typed);
  const b = plain(found);
  return a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a));
}

function samePlace(row: ParsedRow, c: Candidate): { city: boolean; venue: boolean } {
  const typedVenue = plain(row.venue);
  const venue = typedVenue.length >= 3 && plain(c.venue).length >= 3
    && (plain(c.venue).includes(typedVenue) || typedVenue.includes(plain(c.venue)));
  return { city: !!row.city && plain(row.city) === plain(c.city), venue };
}

/** How well a setlist.fm show fits a typed row. Higher is better. */
export function score(row: ParsedRow, c: Candidate, home: Home | null): number {
  let points = 0;
  if (sameArtist(row.artist, c.artist)) points += 50;
  if (row.date) {
    const apart = Math.abs(daysBetween(row.date, c.date));
    if (apart === 0) points += 40;
    else if (apart === 1) points += 25; // a late show, or a date typed a day off
  } else {
    if (row.year && c.date.startsWith(row.year)) points += 10;
    if (row.month && Number(c.date.slice(5, 7)) === row.month) points += 10;
    // With no date to go on, the nearer a show was to home, the likelier it is the one.
    if (home && c.geo) {
      points += Math.max(0, 15 - milesBetween(home, c.geo) / 50);
    } else if (home?.state && c.state === home.state) {
      points += 5;
    }
  }
  const place = samePlace(row, c);
  if (place.city) points += 20;
  if (place.venue) points += 20;
  if (row.state && c.state && row.state.toUpperCase() === c.state.toUpperCase()) points += 5;
  if (c.songCount > 0) points += 1;
  return points;
}

/** Sort what setlist.fm returned for a row, and say how sure the match is. */
export function rank(row: ParsedRow, found: readonly Candidate[], home: Home | null): MatchResult {
  const fits = found.filter((c) => sameArtist(row.artist, c.artist));
  if (fits.length === 0) return { state: 'unmatched', candidates: [] };

  let pool = fits;
  if (!row.date && row.month) {
    const thatMonth = fits.filter((c) => Number(c.date.slice(5, 7)) === row.month);
    if (thatMonth.length > 0) pool = thatMonth;
  }
  const candidates = pool
    .map((c) => ({ c, points: score(row, c, home) }))
    .sort((a, b) => b.points - a.points || b.c.songCount - a.c.songCount || a.c.date.localeCompare(b.c.date))
    .slice(0, MAX_CANDIDATES)
    .map(({ c }) => c);

  const best = candidates[0];
  const place = samePlace(row, best);
  const typedPlace = !!row.city || !!row.venue;
  const exact = !!row.date && best.date === row.date && (!typedPlace || place.city || place.venue);
  return { state: exact ? 'exact' : 'likely', candidates };
}

/** How many days either side of a typed date still counts as "possibly this show". */
const NEAR_DAYS = 3;

/**
 * Look a row up.
 *
 * With a date: that artist on that day. If nothing is found, their shows that year in the
 * typed city (or the home state) are searched, and any within a few days of the typed date are
 * offered, because a date is often a day off.
 *
 * Without a date: that artist in that year (or recently), first in the typed city or the home
 * state, then anywhere if that finds nothing.
 *
 * A double bill is searched by its first act. At most two requests are made for one row.
 */
export async function matchRow(row: ParsedRow, search: SetlistSearch, home: Home | null): Promise<MatchResult> {
  const artistName = artistParts(row.artist)[0] ?? row.artist;
  const nearby: Partial<SetlistQuery> = row.city
    ? { cityName: row.city }
    : home?.state && /^[A-Za-z]{2}$/.test(home.state) ? { stateCode: home.state.toUpperCase() } : {};
  const narrowed = Object.keys(nearby).length > 0;

  if (row.date) {
    const sameDay = await search({ artistName, date: row.date });
    if (sameDay.length > 0 || !narrowed) return rank(row, sameDay, home);
    const thatYear = await search({ artistName, year: row.date.slice(0, 4), ...nearby });
    const close = thatYear.filter((c) => Math.abs(daysBetween(row.date!, c.date)) <= NEAR_DAYS);
    return rank(row, close, home);
  }

  const when: Partial<SetlistQuery> = row.year ? { year: row.year } : {};
  if (narrowed) {
    const local = await search({ artistName, ...when, ...nearby });
    if (rank(row, local, home).candidates.length > 0) return rank(row, local, home);
  }
  return rank(row, await search({ artistName, ...when }), home);
}
