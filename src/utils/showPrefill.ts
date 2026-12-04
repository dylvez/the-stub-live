// Turning what a screen shows (an event, or a setlist from setlist.fm) into what the Showbook
// button needs to know.

import type { ArtistData, EventData, VenueData } from '@/types';
import type { SetlistResult } from '@/services/api/setlistfm';
import { toDate, toIsoDay, type DateLike } from '@/features/journal/lib/dates';
import type { ShowPrefill } from '@/features/journal/lib/showbookLink';
import { canonicalizeGenres } from './genres';

const text = (value: string | undefined | null): string | undefined => (value && value.trim() ? value.trim() : undefined);

/**
 * An event's day as "YYYY-MM-DD", or "" when it has none. An event handed over in router state
 * loses its Timestamp methods and arrives as a plain { seconds, nanoseconds }.
 */
function eventDay(date: unknown): string {
  if (date && typeof date === 'object' && !(date instanceof Date) && !('toDate' in date)) {
    const seconds = (date as { seconds?: unknown }).seconds;
    return typeof seconds === 'number' ? toIsoDay(new Date(seconds * 1000)) : '';
  }
  const d = toDate(date as DateLike);
  return d ? toIsoDay(d) : '';
}

/** A show from an event listing, with whatever its artist and venue add. */
export function prefillFromEvent(event: EventData, artist?: ArtistData | null, venue?: VenueData | null): ShowPrefill {
  const place = venue && (venue.lat !== 0 || venue.lng !== 0) ? { lat: venue.lat, lng: venue.lng } : {};
  return {
    artistName: artist?.name ?? '',
    venueName: venue?.name ?? '',
    showDate: eventDay(event.date),
    eventId: event.id,
    artistId: text(artist?.id),
    venueId: text(venue?.id),
    artistImage: text(artist?.images?.primary),
    city: text(venue?.city),
    state: text(venue?.state),
    genre: canonicalizeGenres(artist?.genres, 1)[0],
    ...place,
  };
}

/** The same, from the plain fields a feed card holds. */
export function prefillFromCard(card: {
  artistName: string; venueName: string; date: Date; eventId?: string; artistId?: string; venueId?: string;
  artistImage?: string; genres?: string[]; venue?: VenueData;
}): ShowPrefill {
  const venue = card.venue;
  const place = venue && (venue.lat !== 0 || venue.lng !== 0) ? { lat: venue.lat, lng: venue.lng } : {};
  return {
    artistName: card.artistName,
    venueName: card.venueName,
    showDate: toIsoDay(card.date),
    eventId: text(card.eventId),
    artistId: text(card.artistId),
    venueId: text(card.venueId),
    artistImage: text(card.artistImage),
    city: text(venue?.city),
    state: text(venue?.state),
    genre: canonicalizeGenres(card.genres, 1)[0],
    ...place,
  };
}

/**
 * A past show from setlist.fm, with its songs. setlist.fm writes dates as "DD-MM-YYYY": the day
 * at the venue, taken as it is, never through a time zone.
 */
export function prefillFromSetlist(setlist: SetlistResult, artist?: ArtistData | null): ShowPrefill {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(setlist.date);
  return {
    artistName: setlist.artistName ?? artist?.name ?? '',
    venueName: setlist.venueName,
    showDate: m ? `${m[3]}-${m[2]}-${m[1]}` : setlist.date,
    artistId: text(artist?.id),
    artistImage: text(artist?.images?.primary),
    city: text(setlist.venueCity),
    genre: canonicalizeGenres(artist?.genres, 1)[0],
    setlist: { id: setlist.id, url: setlist.url, songs: setlist.songs },
  };
}
