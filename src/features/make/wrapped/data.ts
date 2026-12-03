// The numbers behind a year's Wrapped slides. Pure: no canvas, no network.

import type { StubPhoto, StubRecord } from '@/types';
import { artistKeys, artistLabel } from '@/features/journal/lib/artists';
import { chronological, daysBetween, parseIsoDay, stubShowDate } from '@/features/journal/lib/dates';
import { findFestivals } from '@/features/journal/lib/festival';
import { cityLine } from '@/features/journal/lib/format';
import { songCount } from '@/features/journal/lib/setlist';
import { showSongs, songKey } from '@/features/journal/lib/songs';
import { milesBetween, type Home } from '@/features/journal/lib/stats';

/** A name and how many times it came up, most first. */
export type Count = [name: string, count: number];

export interface WrappedData {
  year: string;
  /** The year's attended shows, oldest first. */
  shows: StubRecord[];
  artists: Count[];
  venues: Count[];
  cities: Count[];
  genres: Count[];
  /** Shows in each month, January first. */
  months: number[];
  /** Shows on each night of the week, Monday first. */
  weekdays: number[];
  /** Null when no home city is known, so there are no trips to count. */
  home: string | null;
  /** Round-trip miles from home to shows elsewhere, to the nearest ten. */
  miles: number;
  trips: number;
  /** Cities other than home, most shows first. */
  awayCities: string[];
  /** Songs heard, from setlists, leaving out intros played from tape. */
  songs: number;
  /** How many shows have a setlist. */
  songShows: number;
  covers: number;
  /** The song heard at more than one show, most first. Null when none repeated. */
  topSong: { title: string; artist: string; count: number } | null;
  festivals: { name: string; year: string; sets: StubRecord[] }[];
  /** The most shows in any seven days. */
  busiestWeek: { count: number; from: string; to: string };
  longestWait: { days: number; from: StubRecord; to: StubRecord } | null;
  /** How many of the owner's photos the year's shows hold. */
  photoCount: number;
  /** Up to nine photos for the cover and the photo wall: one a show, featured ones first. */
  photos: { stub: StubRecord; photo: StubPhoto }[];
}

/** Photos whose description says they are not of the stage. Left off the slides. */
const NOT_THE_STAGE = /selfie|fans?\b|smil|portrait|food|plate|ticket|screenshot|menu|merch|shirt/i;

/** Count names, most first. Ties stay in the order they were first seen. */
function count(shows: readonly StubRecord[], pick: (stub: StubRecord) => string | string[] | undefined): Count[] {
  const counts = new Map<string, number>();
  for (const stub of shows) {
    for (const name of ([] as (string | undefined)[]).concat(pick(stub))) {
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return Array.from(counts).sort((a, b) => b[1] - a[1]);
}

const sameText = (a: string | undefined, b: string | undefined): boolean =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/** The years that have attended shows, newest first, with how many. */
export function wrappedYears(stubs: readonly StubRecord[]): { year: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const stub of stubs) {
    const year = stubShowDate(stub).slice(0, 4);
    if (stub.status !== 'going' && year) counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  return Array.from(counts, ([year, n]) => ({ year, count: n })).sort((a, b) => b.year.localeCompare(a.year));
}

/** Everything the slides for one year need. Returns null when the year has no shows. */
export function wrappedData(stubs: readonly StubRecord[], year: string, home: Home | null): WrappedData | null {
  const attended = stubs.filter((s) => s.status !== 'going' && stubShowDate(s));
  const shows = chronological(attended.filter((s) => stubShowDate(s).startsWith(year)));
  if (shows.length === 0) return null;
  const day = (s: StubRecord): string => stubShowDate(s);

  // Names for artists are taken from the whole archive, so a name reads the same every year.
  const allNames = chronological(attended).map((s) => s.artistName);
  const artists: Count[] = count(shows, (s) => artistKeys(s.artistName)).map(([key, n]) => [artistLabel(key, allNames), n]);

  const months = new Array<number>(12).fill(0);
  const weekdays = new Array<number>(7).fill(0);
  for (const s of shows) {
    months[Number(day(s).slice(5, 7)) - 1] += 1;
    weekdays[(parseIsoDay(day(s)).getDay() + 6) % 7] += 1;
  }

  // Trips: shows away from home. Shows in the same city within three days are one trip.
  const isHome = (s: StubRecord): boolean =>
    !!home && sameText(s.city, home.city) && (!home.state || !s.state || sameText(s.state, home.state));
  let miles = 0;
  let trips = 0;
  let lastCity = '';
  let lastDay = '';
  if (home) {
    for (const s of shows) {
      if (isHome(s) || !s.city || !s.geo) continue;
      const city = cityLine(s);
      if (city === lastCity && daysBetween(lastDay, day(s)) <= 3) { lastDay = day(s); continue; }
      trips += 1;
      miles += 2 * milesBetween(home, s.geo);
      lastCity = city;
      lastDay = day(s);
    }
  }
  const cities = count(shows, (s) => cityLine(s) || undefined);
  const homeLine = home ? shows.find(isHome) : undefined;

  const songs = shows.flatMap((s) => showSongs(s, { tape: false }));
  const songCounts = new Map<string, { title: string; artist: string; count: number }>();
  for (const song of songs) {
    const key = songKey(song.artist, song.title);
    const entry = songCounts.get(key);
    if (entry) entry.count += 1;
    else songCounts.set(key, { title: song.title, artist: song.artist, count: 1 });
  }
  const mostHeard = Array.from(songCounts.values()).sort((a, b) => b.count - a.count)[0];

  const festivals = Array.from(findFestivals(shows).values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((f) => ({ name: f.name, year: f.year, sets: f.sets }));

  let busiestWeek = { count: 0, from: day(shows[0]), to: day(shows[0]) };
  shows.forEach((s, i) => {
    let n = 0;
    for (let j = i; j < shows.length && daysBetween(day(s), day(shows[j])) < 7; j++) n += 1;
    if (n > busiestWeek.count) busiestWeek = { count: n, from: day(s), to: day(shows[i + n - 1]) };
  });

  let longestWait: WrappedData['longestWait'] = null;
  for (let i = 1; i < shows.length; i++) {
    const days = daysBetween(day(shows[i - 1]), day(shows[i]));
    if (days > (longestWait?.days ?? 0)) longestWait = { days, from: shows[i - 1], to: shows[i] };
  }

  const allPhotos = shows.flatMap((stub) => (stub.photos ?? []).map((photo) => ({ stub, photo })));
  const ofTheStage = allPhotos.filter((p) => p.photo.featured)
    .concat(allPhotos.filter((p) => !p.photo.featured && !NOT_THE_STAGE.test(p.photo.alt ?? '')));
  const photos: WrappedData['photos'] = [];
  const used = new Set<string>();
  for (const p of ofTheStage) {
    if (used.has(p.stub.id)) continue;
    used.add(p.stub.id);
    photos.push(p);
    if (photos.length >= 9) break;
  }

  return {
    year,
    shows,
    artists,
    venues: count(shows, (s) => s.venueName),
    cities,
    genres: count(shows, (s) => s.genre),
    months,
    weekdays,
    home: home ? (homeLine ? cityLine(homeLine) : [home.city, home.state].filter(Boolean).join(', ')) : null,
    miles: Math.round(miles / 10) * 10,
    trips,
    awayCities: home ? cities.map(([name]) => name).filter((name) => !shows.some((s) => isHome(s) && cityLine(s) === name)) : [],
    songs: songs.length,
    songShows: shows.filter((s) => songCount(s.setlist) > 0).length,
    covers: songs.filter((s) => s.isCover).length,
    topSong: mostHeard && mostHeard.count > 1 ? mostHeard : null,
    festivals,
    busiestWeek,
    longestWait,
    photoCount: allPhotos.length,
    photos,
  };
}
