// Finding a venue that this browser has not seen yet: a venue page opened from a link, a
// bookmark or a reload. The page first looks in what is cached (useVenue); this is what it does
// when nothing is.
//
//   tm-…        Ticketmaster, by id; and the shows read from venues' own websites, which carry
//               the room's own picture when Richmond's admins have set one. Both are asked at
//               once and what they say is put together.
//   vv-venue-…  the shows read from venues' own websites.
//   anything else (a Bandsintown venue, made up from its name) cannot be looked up by id.

import { mergeVenueData } from '@/utils/entityMerge';
import type { VenueData } from '@/types';

export interface VenueLookups {
  /** Ticketmaster, by its own id. Absent when the app has no Ticketmaster key. */
  ticketmaster?: (tmId: string) => Promise<VenueData | null>;
  /** The shows read from venues' own websites, by the app's venue id. */
  stored: (venueId: string) => Promise<VenueData | null>;
}

export interface VenueLookup {
  venue: VenueData | null;
  /** True when nothing was found because nothing could be asked: offline, say. */
  failed: boolean;
}

/** Look a venue up by the app's id. Never throws. */
export async function lookUpVenue(venueId: string, lookups: VenueLookups): Promise<VenueLookup> {
  const asks: Promise<VenueData | null>[] = [];
  if (venueId.startsWith('tm-') && lookups.ticketmaster) asks.push(lookups.ticketmaster(venueId.slice(3)));
  if (venueId.startsWith('tm-') || venueId.startsWith('vv-venue-')) asks.push(lookups.stored(venueId));
  if (asks.length === 0) return { venue: null, failed: false };

  const answers = await Promise.allSettled(asks);
  // Only a venue with the id that was asked for: never another venue's record.
  const found = answers.flatMap((a) => (a.status === 'fulfilled' && a.value && a.value.id === venueId ? [a.value] : []));
  // Ticketmaster's answer for an id it does not know reaches a browser as a failed request (it
  // lacks the header that lets a page read it), just as a dropped connection does. So a failure
  // there means "not found" whenever the app's own database did answer, and only counts as
  // "could not be loaded" when nothing answered at all.
  if (found.length === 0) return { venue: null, failed: answers.every((a) => a.status === 'rejected') };
  // Ticketmaster's record first, so its address and details lead; the room's own picture still wins.
  return { venue: found.reduce((merged, next) => mergeVenueData(merged, next)), failed: false };
}
