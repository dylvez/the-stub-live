import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { isTicketmasterConfigured, isSeatGeekConfigured, isEventbriteConfigured, DEFAULT_RADIUS_MILES } from '@/services/api/config';
import { useLocation } from '@/contexts/LocationContext';
import { searchEvents, parseTmEvents } from '@/services/api/ticketmaster';
import { searchSeatGeekEvents, parseSgEvents } from '@/services/api/seatgeek';
import { searchEventbriteEvents, parseEbEvents } from '@/services/api/eventbrite';
import { loadVenueEvents, filterVenueEvents, toEntities, VENUE_SOURCE } from '@/services/api/venueEvents';
import { cacheGet, cacheSet, CacheTTL } from '@/services/api/cache';
import { mergeArtistData, mergeVenueData } from '@/utils/entityMerge';
import { trackImageUrl, isDuplicateImage, resetImageTracker } from '@/utils/artistImage';
import { useImageEnrichment } from './useImageEnrichment';
import { useListingFixes } from './useListingFixes';
import { applyFixes } from '@/services/api/listingFixes';
import type { EventData, ArtistData, VenueData } from '@/types';

export interface UseEventsOptions {
  lat?: number;
  lng?: number;
  radius?: number;
  genre?: string;
  startDate?: Date;
  endDate?: Date;
  keyword?: string;
  artistId?: string;
  venueId?: string;
  pageSize?: number;
  /**
   * Every show, wherever it is: no place filter, a year ahead. For an artist's own page, which
   * should show the whole tour. Ticketmaster only: the other sources cannot filter by artist.
   */
  anywhere?: boolean;
}

export interface UseEventsReturn {
  events: EventData[];
  artists: Map<string, ArtistData>;
  venues: Map<string, VenueData>;
  isLoading: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
  refresh: () => void;
  totalResults: number;
}

function buildCacheKey(opts: UseEventsOptions, lat: number, lng: number, radius: number): string {
  return ['events-multi', opts.anywhere ? 'anywhere' : `${lat}:${lng}:${radius}`, opts.genre ?? 'all', opts.keyword ?? '', opts.artistId ?? '', opts.venueId ?? ''].join(':');
}

/** Deduplicate events from multiple sources by artist+venue+date, merging entity data */
/** Normalize a venue name for dedup comparison */
function normalizeVenueName(name: string): string {
  return name.toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/['']/g, "'")
    .replace(/&/g, 'and')
    .replace(/café|cafe/gi, 'cafe')
    .trim();
}

/** An act's name for matching: no accents, case, leading "the" or punctuation. */
function normalizeActName(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
}

/** Which copy of a show to keep: Ticketmaster's, then the venue's own, then anyone else's. */
function sourceRank(e: EventData): number {
  if (e.source.includes('ticketmaster')) return 3;
  if (e.source === VENUE_SOURCE) return 2;
  return 1;
}

/** Check if two venue names likely refer to the same place */
function venueNamesMatch(a: string, b: string): boolean {
  const na = normalizeVenueName(a);
  const nb = normalizeVenueName(b);
  if (na === nb) return true;
  // Check if one is a substring/prefix of the other (e.g. "Southern" vs "Southern Café & Music Hall")
  if (na.length >= 4 && nb.length >= 4) {
    if (na.startsWith(nb) || nb.startsWith(na)) return true;
  }
  return false;
}

export function dedupeEvents(
  events: EventData[],
  artists: Map<string, ArtistData>,
  venues: Map<string, VenueData>,
): EventData[] {
  // Map from exact key → event, plus a secondary index for fuzzy venue matching
  const seen = new Map<string, EventData>();
  // artist+date → array of { venueName, key } for fuzzy venue matching
  const artistDateIndex = new Map<string, { venueName: string; key: string }[]>();
  // venue+date → acts that night, for matching a fuller name from the venue's own site
  const venueDateIndex = new Map<string, { artistName: string; key: string; fromSite: boolean }[]>();
  const result: EventData[] = [];

  function mergeInto(existing: EventData, e: EventData, key: string): void {
    const existingArtist = artists.get(existing.artistIds[0]);
    const newArtist = artists.get(e.artistIds[0]);
    if (existingArtist && newArtist) {
      artists.set(existing.artistIds[0], mergeArtistData(existingArtist, newArtist));
    }
    const existingVenue = venues.get(existing.venueId);
    const newVenue = venues.get(e.venueId);
    if (existingVenue && newVenue) {
      venues.set(existing.venueId, mergeVenueData(existingVenue, newVenue));
    }
    // Keep Ticketmaster's copy over the venue's, and the venue's over the rest; but when the
    // venue's own site lists the show, its ticket link (the primary sale) wins.
    let winner = sourceRank(e) > sourceRank(existing) ? e : existing;
    const loser = winner === e ? existing : e;
    if (loser.source === VENUE_SOURCE && winner.source !== VENUE_SOURCE) {
      const resaleUrl = winner.ticketIsResale ? winner.ticketUrl : winner.resaleUrl;
      winner = {
        ...winner,
        ticketUrl: loser.ticketUrl ?? winner.ticketUrl,
        ticketIsResale: loser.ticketUrl ? false : winner.ticketIsResale,
        resaleUrl,
        sourcePage: loser.sourcePage, setTimes: loser.setTimes, soldOut: loser.soldOut,
      };
    }
    if (winner !== existing) {
      const idx = result.indexOf(existing);
      if (idx !== -1) result[idx] = winner;
      seen.set(key, winner);
    }
  }

  for (const e of events) {
    const artist = artists.get(e.artistIds[0]);
    const venue = venues.get(e.venueId);
    const artistName = normalizeActName(artist?.name ?? '');
    const venueName = venue?.name ?? '';
    const dateStr = e.date.toDate().toDateString();
    const normalizedVenue = normalizeVenueName(venueName);
    const key = `${artistName}|${normalizedVenue}|${dateStr}`;

    // Check exact match first
    const existing = seen.get(key);
    if (existing) {
      mergeInto(existing, e, key);
      continue;
    }

    // Check fuzzy venue match: same artist + date, similar venue name
    const artistDateKey = `${artistName}|${dateStr}`;
    const candidates = artistDateIndex.get(artistDateKey) ?? [];
    let fuzzyMatch: { venueName: string; key: string } | undefined;
    for (const c of candidates) {
      if (venueNamesMatch(venueName, c.venueName)) {
        fuzzyMatch = c;
        break;
      }
    }

    if (fuzzyMatch) {
      const existingEvent = seen.get(fuzzyMatch.key);
      if (existingEvent) {
        mergeInto(existingEvent, e, fuzzyMatch.key);
        continue;
      }
    }

    // A venue's site often names a show more fully than Ticketmaster does ("A Bobby Nsenga
    // Experience" for "Bobby Nsenga"): at the same venue on the same day, one name inside the
    // other is the same show, when one copy is the venue's.
    const venueDateKey = `${normalizedVenue}|${dateStr}`;
    const sameNight = venueDateIndex.get(venueDateKey) ?? [];
    const fromSite = e.source === VENUE_SOURCE;
    const contained = artistName.length >= 5 && sameNight.find((c) => (fromSite || c.fromSite)
      && c.artistName.length >= 5 && (c.artistName.includes(artistName) || artistName.includes(c.artistName)));
    const containedEvent = contained ? seen.get(contained.key) : undefined;
    if (contained && containedEvent) {
      mergeInto(containedEvent, e, contained.key);
      continue;
    }

    // No match — add as new event
    seen.set(key, e);
    result.push(e);
    if (!artistDateIndex.has(artistDateKey)) artistDateIndex.set(artistDateKey, []);
    artistDateIndex.get(artistDateKey)!.push({ venueName, key });
    if (!venueDateIndex.has(venueDateKey)) venueDateIndex.set(venueDateKey, []);
    venueDateIndex.get(venueDateKey)!.push({ artistName, key, fromSite });
  }
  return result;
}

export function useEvents(options: UseEventsOptions = {}): UseEventsReturn {
  const { location: userLocation } = useLocation();
  const [events, setEvents] = useState<EventData[]>([]);
  const [artists, setArtists] = useState<Map<string, ArtistData>>(new Map());
  const [venues, setVenues] = useState<Map<string, VenueData>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [totalResults, setTotalResults] = useState(0);

  // Use refs to avoid stale closures without adding deps that cause loops
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const locationRef = useRef(userLocation);
  locationRef.current = userLocation;

  const fetchEvents = useCallback(async (page: number, append: boolean) => {
    const loc = locationRef.current;
    // With no place chosen (and no centre given), a named venue, artist or keyword is looked for
    // everywhere, and the plain "near you" feed waits until the person says where they are.
    const noPlace = !loc && (optionsRef.current.lat == null || optionsRef.current.lng == null);
    const opts = noPlace ? { ...optionsRef.current, anywhere: true } : optionsRef.current;
    if (noPlace && !optionsRef.current.anywhere && !opts.venueId && !opts.artistId && !opts.keyword) {
      setEvents([]); setArtists(new Map()); setVenues(new Map());
      setTotalPages(0); setTotalResults(0); setError(null); setIsLoading(false);
      return;
    }

    const cacheKey = `${buildCacheKey(opts, loc?.lat ?? 0, loc?.lng ?? 0, loc?.radiusMiles ?? 0)}:page${page}`;

    // Check cache
    const cached = cacheGet<{ events: EventData[]; artists: [string, ArtistData][]; venues: [string, VenueData][]; totalPages: number; totalElements: number }>(cacheKey);
    if (cached && !append) {
      setEvents(cached.events);
      setArtists(new Map(cached.artists));
      setVenues(new Map(cached.venues));
      setTotalPages(cached.totalPages);
      setTotalResults(cached.totalElements);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const lat = opts.lat ?? loc?.lat ?? 0;
      const lng = opts.lng ?? loc?.lng ?? 0;
      const radius = opts.radius ?? loc?.radiusMiles ?? DEFAULT_RADIUS_MILES;

      const now = new Date();
      const startDateTime = opts.startDate
        ? opts.startDate.toISOString().replace(/\.\d+Z$/, 'Z')
        : now.toISOString().replace(/\.\d+Z$/, 'Z');

      const endDate = opts.endDate ?? new Date(now.getTime() + (opts.anywhere ? 365 : 60) * 24 * 60 * 60 * 1000);
      const endDateTime = endDate.toISOString().replace(/\.\d+Z$/, 'Z');

      const allEvents: EventData[] = [];
      const allArtists = new Map<string, ArtistData>();
      const allVenues = new Map<string, VenueData>();
      let maxTotalPages = 0;
      let maxTotalElements = 0;

      const promises: Promise<void>[] = [];

      // Ticketmaster
      if (isTicketmasterConfigured) {
        promises.push(
          searchEvents({
            latlong: opts.anywhere ? undefined : `${lat},${lng}`,
            radius: opts.anywhere ? undefined : String(radius),
            unit: opts.anywhere ? undefined : 'miles',
            startDateTime,
            endDateTime,
            size: opts.pageSize ?? 20,
            page,
            classificationName: opts.genre && opts.genre !== 'All' ? opts.genre : 'music',
            keyword: opts.keyword,
            venueId: opts.venueId?.startsWith('tm-') ? opts.venueId.slice(3) : opts.venueId,
            attractionId: opts.artistId?.startsWith('tm-') ? opts.artistId.slice(3) : opts.artistId,
          }).then((result) => {
            const parsed = parseTmEvents(result.events);
            allEvents.push(...parsed.events);
            parsed.artists.forEach((v, k) => {
              const existing = allArtists.get(k);
              allArtists.set(k, existing ? mergeArtistData(existing, v) : v);
            });
            parsed.venues.forEach((v, k) => {
              const existing = allVenues.get(k);
              allVenues.set(k, existing ? mergeVenueData(existing, v) : v);
            });
            maxTotalPages = Math.max(maxTotalPages, result.totalPages);
            maxTotalElements += result.totalElements;
          }).catch(() => { /* TM failed silently */ })
        );
      }

      // SeatGeek
      if (isSeatGeekConfigured && !opts.anywhere) {
        promises.push(
          searchSeatGeekEvents({
            lat,
            lon: lng,
            range: `${radius}mi`,
            per_page: opts.pageSize ?? 20,
            page: page + 1,
            sort: 'score.desc',
            type: 'concert',
            'datetime_utc.gte': startDateTime.replace('Z', ''),
            'datetime_utc.lte': endDateTime.replace('Z', ''),
            q: opts.keyword,
          }).then((result) => {
            const parsed = parseSgEvents(result.events);
            allEvents.push(...parsed.events);
            parsed.artists.forEach((v, k) => {
              const existing = allArtists.get(k);
              allArtists.set(k, existing ? mergeArtistData(existing, v) : v);
            });
            parsed.venues.forEach((v, k) => {
              const existing = allVenues.get(k);
              allVenues.set(k, existing ? mergeVenueData(existing, v) : v);
            });
            maxTotalElements += result.total ?? parsed.events.length;
          }).catch(() => { /* SG failed silently */ })
        );
      }

      // Eventbrite
      if (isEventbriteConfigured && !opts.anywhere) {
        promises.push(
          searchEventbriteEvents({
            latitude: lat,
            longitude: lng,
            within: `${radius}mi`,
            startDateRangeStart: startDateTime,
            startDateRangeEnd: endDateTime,
            q: opts.keyword,
          }).then((result) => {
            const parsed = parseEbEvents(result.events);
            allEvents.push(...parsed.events);
            parsed.artists.forEach((v, k) => {
              const existing = allArtists.get(k);
              allArtists.set(k, existing ? mergeArtistData(existing, v) : v);
            });
            parsed.venues.forEach((v, k) => {
              const existing = allVenues.get(k);
              allVenues.set(k, existing ? mergeVenueData(existing, v) : v);
            });
            maxTotalElements += result.totalCount ?? parsed.events.length;
          }).catch(() => { /* EB failed silently */ })
        );
      }
      // Local venues' own websites (read twice a day by a server function). All of them come on
      // the first page; later pages are Ticketmaster's and the others'.
      if (page === 0) {
        promises.push(
          loadVenueEvents(opts.anywhere || opts.venueId || opts.artistId ? undefined : { lat, lng, radiusMiles: radius }).then((docs) => {
            const mine = filterVenueEvents(docs, {
              start: new Date(startDateTime), end: endDate,
              lat: opts.anywhere ? undefined : lat, lng: opts.anywhere ? undefined : lng, radiusMiles: opts.anywhere ? undefined : radius,
              venueId: opts.venueId, artistId: opts.artistId, keyword: opts.keyword, genre: opts.genre,
            });
            for (const d of mine) {
              const parts = toEntities(d);
              allEvents.push(parts.event);
              for (const a of parts.artists) {
                const existing = allArtists.get(a.id);
                allArtists.set(a.id, existing ? mergeArtistData(existing, a) : a);
              }
              const existingVenue = allVenues.get(parts.venue.id);
              allVenues.set(parts.venue.id, existingVenue ? mergeVenueData(existingVenue, parts.venue) : parts.venue);
            }
            maxTotalElements += mine.length;
          }),
        );
      }

      await Promise.all(promises);
      // Ticketmaster's copy of a show goes first, so the venue's copy merges into it.
      allEvents.sort((a, b) => sourceRank(b) - sourceRank(a));

      // Track image URLs across all artists to detect shared placeholders
      // (e.g. Bandsintown's default mic photo used for every artist without a real image)
      resetImageTracker();
      allArtists.forEach((a) => trackImageUrl(a.images.primary));

      // Re-sanitize: any image URL now flagged as a shared duplicate gets cleared
      allArtists.forEach((a, k) => {
        if (isDuplicateImage(a.images.primary)) {
          allArtists.set(k, {
            ...a,
            images: { ...a.images, primary: '' },
          });
        }
      });

      // Deduplicate across sources and sort by date
      const deduped = dedupeEvents(allEvents, allArtists, allVenues);
      deduped.sort((a, b) => a.date.toDate().getTime() - b.date.toDate().getTime());

      if (append) {
        setEvents((prev) => {
          const merged = [...prev, ...deduped];
          const allA = new Map(allArtists);
          const allV = new Map(allVenues);
          return dedupeEvents(merged, allA, allV).sort((a, b) => a.date.toDate().getTime() - b.date.toDate().getTime());
        });
        setArtists((prev) => {
          const next = new Map(prev);
          allArtists.forEach((v, k) => next.set(k, v));
          return next;
        });
        setVenues((prev) => {
          const next = new Map(prev);
          allVenues.forEach((v, k) => next.set(k, v));
          return next;
        });
      } else {
        setEvents(deduped);
        setArtists(allArtists);
        setVenues(allVenues);
      }

      setTotalPages(Math.max(maxTotalPages, 1));
      setCurrentPage(page);
      setTotalResults(maxTotalElements);

      // Cache individual artists and venues so detail pages can find them
      allArtists.forEach((a, k) => cacheSet(`artist:${k}`, a, CacheTTL.ARTIST, true));
      allVenues.forEach((v, k) => cacheSet(`venue:${k}`, v, CacheTTL.VENUE, true));

      // Cache first page
      if (page === 0) {
        cacheSet(cacheKey, {
          events: deduped,
          artists: Array.from(allArtists.entries()),
          venues: Array.from(allVenues.entries()),
          totalPages: Math.max(maxTotalPages, 1),
          totalElements: maxTotalElements,
        }, CacheTTL.EVENTS);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to fetch events';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Trigger fetch when location or filter options change
  const genre = options.genre;
  const keyword = options.keyword;
  const artistId = options.artistId;
  const venueId = options.venueId;
  const lat = userLocation?.lat;
  const lng = userLocation?.lng;
  const radiusMiles = userLocation?.radiusMiles;

  useEffect(() => {
    fetchEvents(0, false);
  }, [fetchEvents, genre, keyword, artistId, venueId, lat, lng, radiusMiles]);

  const loadMore = useCallback(() => {
    if (currentPage < totalPages - 1) {
      fetchEvents(currentPage + 1, true);
    }
  }, [fetchEvents, currentPage, totalPages]);

  const refresh = useCallback(() => {
    fetchEvents(0, false);
  }, [fetchEvents]);

  // Background image enrichment — fetches real images for artists with placeholders
  const handleImageFound = useCallback((results: { artistId: string; imageUrl: string }[]) => {
    setArtists((prev) => {
      const next = new Map(prev);
      for (const { artistId: aid, imageUrl } of results) {
        const existing = next.get(aid);
        if (existing) {
          next.set(aid, {
            ...existing,
            images: { ...existing.images, primary: imageUrl },
          });
          // Update individual artist cache too
          cacheSet(`artist:${aid}`, { ...existing, images: { ...existing.images, primary: imageUrl } }, CacheTTL.ARTIST, true);
        }
      }
      return next;
    });
  }, []);

  useImageEnrichment(artists, handleImageFound, !isLoading);

  // Fixes made in the admin: hidden shows taken out, others marked sold out or cancelled.
  const fixes = useListingFixes();
  const shownEvents = useMemo(() => applyFixes(events, fixes), [events, fixes]);

  return {
    events: shownEvents,
    artists,
    venues,
    isLoading,
    error,
    hasMore: currentPage < totalPages - 1,
    loadMore,
    refresh,
    totalResults,
  };
}
