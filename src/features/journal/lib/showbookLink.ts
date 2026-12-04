// How the rest of the app meets your Showbook: is this event already in it, which button to
// offer, what a one-tap "going" show holds, and your history with an artist or a venue.
// Pure: no Firestore, no React.

import type { StubRecord } from '@/types';
import { artistKeys } from './artists';
import { isIsoDay, noonUtc, stubShowDate } from './dates';
import { sameShow } from './duplicates';
import { fold } from './filters';

/** What a screen knows about a show, enough to find it in the Showbook or start a stub. */
export interface ShowPrefill {
  artistName: string;
  venueName: string;
  /** The day at the venue, "YYYY-MM-DD". */
  showDate: string;
  eventId?: string;
  artistId?: string;
  venueId?: string;
  artistImage?: string;
  city?: string;
  state?: string;
  genre?: string;
  lat?: number;
  lng?: number;
  /** A setlist the screen already has, from setlist.fm. */
  setlist?: { id?: string; url?: string; songs: { title: string; encore: boolean; isCover: boolean; originalArtist?: string; notes?: string }[] };
}

export type ButtonState =
  | { kind: 'in-showbook'; stub: StubRecord }
  | { kind: 'going' }
  | { kind: 'was-there' };

/** Event ids the app makes up for hand-entered shows. They never identify a real event. */
const madeUpId = (id: string | undefined): boolean => !id || id.startsWith('manual-');

/**
 * The stub for this show, if the Showbook has one: the same event, or the same act on the same
 * day. A show the night before or after does not count, so a two-night run stays two shows.
 */
export function findInShowbook(stubs: readonly StubRecord[], show: Pick<ShowPrefill, 'eventId' | 'artistName' | 'showDate'>): StubRecord | null {
  if (!madeUpId(show.eventId)) {
    const byEvent = stubs.find((s) => s.eventId === show.eventId);
    if (byEvent) return byEvent;
  }
  if (!isIsoDay(show.showDate)) return null;
  return stubs.find((s) => stubShowDate(s) === show.showDate && sameShow(s, show)) ?? null;
}

/**
 * Which button a show gets: "In your Showbook" when it is there, "I'm going" for today or
 * later, "I was there" for a day that has passed.
 */
export function buttonStateFor(stubs: readonly StubRecord[], show: ShowPrefill, today: string): ButtonState {
  const stub = findInShowbook(stubs, show);
  if (stub) return { kind: 'in-showbook', stub };
  return show.showDate >= today ? { kind: 'going' } : { kind: 'was-there' };
}

/**
 * A new "going" stub for one tap, with everything the screen knew. Private until its owner
 * says otherwise. `id` and `now` are passed in so this stays pure.
 */
export function goingStub(show: ShowPrefill, uid: string, id: string, now: Date): StubRecord {
  const has = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '';
  const geo = typeof show.lat === 'number' && typeof show.lng === 'number' && (show.lat !== 0 || show.lng !== 0)
    ? { geo: { lat: show.lat, lng: show.lng } } : {};
  return {
    id,
    userId: uid,
    ...(has(show.eventId) && !madeUpId(show.eventId) ? { eventId: show.eventId } : {}),
    artistIds: has(show.artistId) ? [show.artistId] : [],
    artistName: show.artistName.trim() || 'Unknown Artist',
    venueId: has(show.venueId) ? show.venueId : '',
    venueName: show.venueName.trim() || 'Unknown Venue',
    ...(has(show.artistImage) ? { artistImage: show.artistImage } : {}),
    date: noonUtc(show.showDate).toISOString(),
    showDate: show.showDate,
    ...(has(show.genre) ? { genre: show.genre.trim() } : {}),
    ...(has(show.city) ? { city: show.city.trim() } : {}),
    ...(has(show.state) ? { state: show.state.trim().toUpperCase() } : {}),
    ...geo,
    status: 'going',
    visibility: 'private',
    photos: [],
    photoCount: 0,
    highlights: [],
    companions: [],
    reactions: [],
    comments: [],
    shares: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  } as StubRecord;
}

/** The address of the form for "I was there", carrying what fits in an address. */
export function wasThereUrl(show: ShowPrefill): string {
  const params = new URLSearchParams();
  params.set('artist', show.artistName);
  params.set('venue', show.venueName);
  params.set('day', show.showDate);
  const optional: [string, string | number | undefined][] = [
    ['eventId', madeUpId(show.eventId) ? undefined : show.eventId],
    ['artistId', show.artistId], ['venueId', show.venueId], ['artistImage', show.artistImage],
    ['city', show.city], ['state', show.state], ['genre', show.genre], ['lat', show.lat], ['lng', show.lng],
  ];
  for (const [key, value] of optional) if (value !== undefined && value !== '') params.set(key, String(value));
  return `/create?${params.toString()}`;
}

/** Your shows with an artist, oldest first, counting double bills and "Trio"-style names as one act. */
export function showsWithArtist(stubs: readonly StubRecord[], artistName: string): StubRecord[] {
  const keys = new Set(artistKeys(artistName));
  if (keys.size === 0) return [];
  return stubs
    .filter((s) => artistKeys(s.artistName).some((k) => keys.has(k)))
    .sort((a, b) => stubShowDate(a).localeCompare(stubShowDate(b)));
}

/** Your shows at a venue, oldest first: the same venue id, or the same name however typed. */
export function showsAtVenue(stubs: readonly StubRecord[], venueName: string, venueId?: string): StubRecord[] {
  const plain = (text: string): string => fold(text).replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]/gu, '');
  const name = plain(venueName);
  return stubs
    .filter((s) => (venueId && s.venueId === venueId) || (name.length > 2 && plain(s.venueName ?? '') === name))
    .sort((a, b) => stubShowDate(a).localeCompare(stubShowDate(b)));
}

/** Attended shows, and the ones still to come, from a list of your shows. */
export function splitByStatus(stubs: readonly StubRecord[], today: string): { seen: StubRecord[]; upcoming: StubRecord[] } {
  return {
    seen: stubs.filter((s) => s.status !== 'going'),
    upcoming: stubs.filter((s) => s.status === 'going' && stubShowDate(s) >= today),
  };
}

/** The soonest show you are going to, today or later, or null. */
export function nextShow(stubs: readonly StubRecord[], today: string): StubRecord | null {
  return stubs
    .filter((s) => s.status === 'going' && stubShowDate(s) >= today)
    .sort((a, b) => stubShowDate(a).localeCompare(stubShowDate(b)))[0] ?? null;
}
