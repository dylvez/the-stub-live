import { useState, useMemo, useEffect, useCallback, lazy, Suspense } from 'react';
import { DELETED_NOTICE_KEY } from '@/features/social/DeleteAccountPanel';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Flame, MapPin, RefreshCw, AlertCircle, Map as MapIcon, List, Sparkles } from 'lucide-react';
import { EventCard } from '@/components/stub';
import { Button, SectionHeader, HorizontalScroll, FilterChip } from '@/components/ui';
import { BrandedSpinner } from '@/components/ui/BrandedSpinner';
import { useEvents } from '@/hooks/useEvents';
import { useAuth } from '@/contexts/AuthContext';
import { useLocation as useAppLocation } from '@/contexts/LocationContext';
import { isGoogleMapsConfigured } from '@/services/api/config';
import { enrichVenueWithPlaces } from '@/services/api/places';
import type { VenueData } from '@/types';

const EventMap = lazy(() => import('@/components/map/EventMap').then((m) => ({ default: m.EventMap })));

import { GENRE_CANONICAL } from '@/utils/genres';
import { useMyStubs } from '@/features/journal/useMyStubs';
import { stubShowDate, toDate, toIsoDay, type DateLike } from '@/features/journal/lib/dates';
import { formatDay } from '@/features/journal/lib/format';
import { findInShowbook, nextShow } from '@/features/journal/lib/showbookLink';
import { tasteOf, tasteScore, topPicksByDate } from '@/features/journal/lib/taste';

function EventSkeleton(): React.JSX.Element {
  return (
    <div className="bg-stub-surface rounded-lg border border-stub-border overflow-hidden animate-pulse">
      <div className="flex">
        <div className="w-28 sm:w-36 h-28 bg-stub-border" />
        <div className="flex-1 p-3 space-y-2">
          <div className="h-4 bg-stub-border rounded w-3/4" />
          <div className="h-3 bg-stub-border rounded w-1/2" />
          <div className="h-3 bg-stub-border rounded w-2/3" />
        </div>
      </div>
    </div>
  );
}

// Feed tab removed — social sharing is via external platforms

export function DiscoveryPage(): React.JSX.Element {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const [activeGenre, setActiveGenre] = useState<string>('All');
  const [viewMode, setViewMode] = useState<'list' | 'map'>(
    searchParams.get('view') === 'map' ? 'map' : 'list'
  );
  const [carouselTab, setCarouselTab] = useState<'tonight' | 'venues'>('venues');
  const { location: userLocation, locationSource, detectLocation, isDetecting, detectError } = useAppLocation();
  // A one-time note left before a reload, such as "your account has been deleted".
  const [notice] = useState(() => {
    try { return sessionStorage.getItem(DELETED_NOTICE_KEY); } catch { return null; }
  });
  useEffect(() => {
    try { sessionStorage.removeItem(DELETED_NOTICE_KEY); } catch { /* storage blocked */ }
  }, []);

  const { events, artists, venues, isLoading, error, hasMore, loadMore, refresh } = useEvents({
    genre: activeGenre !== 'All' ? activeGenre : undefined,
  });

  const now = new Date();
  const tonightEvents = events.filter((e) => {
    const d = e.date.toDate();
    return d.toDateString() === now.toDateString() && d.getTime() > now.getTime();
  });

  const upcomingEvents = useMemo(() => {
    // Soonest first, whatever order the listings arrived in.
    const future = events.filter((e) => e.date.toDate() > now)
      .sort((a, b) => a.date.toDate().getTime() - b.date.toDate().getTime());
    if (activeGenre === 'All') return future;
    const lower = activeGenre.toLowerCase();
    return future.filter((e) => {
      const artist = artists.get(e.artistIds[0]);
      if (!artist) return false;
      return artist.genres.some((g) => {
        const canonical = GENRE_CANONICAL[g.toLowerCase()];
        return canonical?.toLowerCase() === lower || g.toLowerCase().includes(lower);
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, artists, activeGenre, now.toDateString()]);

  // Dynamic genre filters derived from artist data
  const genreFilters = useMemo(() => {
    const counts = new Map<string, number>();
    for (const [, artist] of artists) {
      for (const g of artist.genres) {
        const canonical = GENRE_CANONICAL[g.toLowerCase()] ?? null;
        if (canonical) {
          counts.set(canonical, (counts.get(canonical) ?? 0) + 1);
        }
      }
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name]) => name);
    return ['All', ...sorted];
  }, [artists]);

  // Rank venues by number of upcoming shows
  const popularVenues = useMemo(() => {
    // Normalize venue names for dedup: lowercase, strip "the ", trim
    const normalizeName = (name: string): string =>
      name.toLowerCase().replace(/^the\s+/, '').replace(/['']/g, "'").trim();

    const counts = new Map<string, { venue: VenueData; showCount: number; isTm: boolean }>();
    for (const e of events) {
      if (e.date.toDate() <= now) continue;
      const v = venues.get(e.venueId);
      if (!v) continue;
      const key = normalizeName(v.name);
      const isTm = v.id.startsWith('tm-');
      const existing = counts.get(key);
      if (existing) {
        existing.showCount++;
        // Prefer TM venue data over Jambase
        if (isTm && !existing.isTm) {
          existing.venue = v;
          existing.isTm = true;
        }
      } else {
        counts.set(key, { venue: v, showCount: 1, isTm });
      }
    }
    return Array.from(counts.values())
      .sort((a, b) => b.showCount - a.showCount)
      .slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events.length, venues.size]);

  // Enrich popular venues with Google Places photos
  // Keyed by normalized venue name so all ID variants (TM, Jambase, etc.) resolve to the same enriched data
  const [enrichedVenues, setEnrichedVenues] = useState<Map<string, VenueData>>(new Map());
  const normalizeVenueName = useCallback((name: string): string =>
    name.toLowerCase().replace(/^the\s+/, '').replace(/['']/g, "'").trim(), []);

  const enrichPopularVenues = useCallback(async (venueList: { venue: VenueData; showCount: number }[]) => {
    if (!isGoogleMapsConfigured) return;
    const toEnrich = venueList.filter((v) => !v.venue.placesEnriched && !enrichedVenues.has(normalizeVenueName(v.venue.name)));
    if (toEnrich.length === 0) return;

    // Enrich sequentially to avoid hammering the API
    for (const { venue: v } of toEnrich) {
      try {
        const enriched = await enrichVenueWithPlaces(v);
        if (enriched !== v) {
          setEnrichedVenues((prev) => new Map(prev).set(normalizeVenueName(v.name), enriched));
        }
      } catch { /* best effort */ }
    }
  }, [enrichedVenues, normalizeVenueName]);

  useEffect(() => {
    if (popularVenues.length > 0) {
      enrichPopularVenues(popularVenues);
    }
  }, [popularVenues.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your Showbook: what you like, and the next show you are going to
  const { stubs: myStubs } = useMyStubs();
  const taste = useMemo(() => tasteOf(myStubs), [myStubs]);
  const upcomingShow = user ? nextShow(myStubs, toIsoDay(new Date())) : null;
  // Shows added while this page is open stay in the recommendations, so the card (and its Undo)
  // does not vanish under the person's finger. They drop out on the next visit.
  const [openedAt] = useState(() => Date.now());
  const alreadyMine = useMemo(() => myStubs.filter((s) => {
    const created = toDate(s.createdAt as DateLike);
    return !created || created.getTime() < openedAt;
  }), [myStubs, openedAt]);

  // Recommended for You: upcoming shows scored against every attended show in your Showbook,
  // imported ones included. Shows already in it are left out.
  const recommendedEvents = useMemo(() => {
    if (taste.artists.size === 0 && taste.genres.size === 0) return [];
    // The six best matches for your taste, shown by date like the rest of the page.
    return topPicksByDate(events
      .filter((e) => e.date.toDate() > now)
      .map((e) => {
        const time = e.date.toDate().getTime();
        const artist = artists.get(e.artistIds[0]);
        if (!artist) return { event: e, score: 0, time };
        const show = { eventId: e.id, artistName: artist.name, showDate: toIsoDay(e.date.toDate()) };
        if (findInShowbook(alreadyMine, show)) return { event: e, score: 0, time };
        return { event: e, score: tasteScore(taste, artist.name, artist.genres, (g) => GENRE_CANONICAL[g.toLowerCase()]), time };
      }), 6);
  }, [events, artists, taste, alreadyMine, now.toDateString()]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="px-4 py-4">
      <h1 className="sr-only">Shows near {userLocation.city || 'you'}</h1>
      {notice && <p role="status" className="mb-4 rounded-lg border border-stub-border-light bg-stub-surface p-3 text-sm text-stub-text">{notice}</p>}
      <Helmet><title>{`Shows near ${userLocation.city || 'you'} — The Stub Live`}</title></Helmet>
      {locationSource === 'default' && (
        <section aria-label="Your location" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-stub-border pb-3 text-sm text-stub-text">
          <p>
            Near <strong className="font-semibold">{userLocation.city}{userLocation.state ? `, ${userLocation.state}` : ''}</strong>
            <span className="text-stub-muted">, the starting place. Change it with the place name at the top.</span>
          </p>
          <button
            type="button"
            onClick={() => void detectLocation()}
            aria-disabled={isDetecting}
            className="inline-flex min-h-9 items-center rounded-md border-2 border-stub-amber px-3 font-semibold text-stub-amber hover:bg-stub-amber/10"
          >
            {isDetecting ? 'Finding you…' : 'Use my location'}
          </button>
          <p role="status" className="basis-full text-stub-muted">{detectError ?? ''}</p>
        </section>
      )}
      {upcomingShow && (
        <section aria-labelledby="next-show-h" className="mb-4 rounded-lg border-2 border-stub-amber bg-stub-surface p-4">
          <h2 id="next-show-h" className="font-mono text-xs uppercase tracking-wider text-stub-muted">Your next show</h2>
          <Link to={`/stub/${upcomingShow.id}`} className="mt-1 block font-display text-2xl font-bold text-stub-text underline-offset-4 hover:underline">
            {upcomingShow.artistName}
          </Link>
          <p className="text-sm text-stub-text">{formatDay(stubShowDate(upcomingShow), 'card')} · {upcomingShow.venueName}</p>
        </section>
      )}
      {/* Shows content */}
      {<>


      {/* Map view */}
      {viewMode === 'map' && isGoogleMapsConfigured && (
        <Suspense fallback={<div className="flex items-center justify-center h-96"><BrandedSpinner size={32} /></div>}>
          <EventMap
            events={events}
            venues={venues}
            artists={artists}
            centerLat={userLocation.lat}
            centerLng={userLocation.lng}
          />
        </Suspense>
      )}

      {viewMode === 'list' && <>
      {/* Error banner */}
      {error && (
        <div className="flex items-center gap-2 p-3 mb-4 bg-stub-coral/10 border border-stub-coral/20 rounded-lg text-sm text-stub-coral">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button onClick={refresh} className="p-1 hover:bg-stub-coral/20 rounded">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Tonight / Popular Venues tabbed carousel */}
      {(tonightEvents.length > 0 || popularVenues.length > 0) && (
        <section className="mb-6">
          {/* Tab strip */}
          <div className="flex items-center gap-4 mb-3 border-b border-stub-border">
            {popularVenues.length > 0 && (
              <button
                type="button"
                aria-pressed={carouselTab === 'venues'}
                onClick={() => setCarouselTab('venues')}
                className={`flex min-h-9 items-center gap-1.5 border-b-2 px-1 font-mono text-xs uppercase tracking-wider transition-colors ${
                  carouselTab === 'venues' ? 'border-stub-amber text-stub-amber' : 'border-transparent text-stub-muted hover:text-stub-text'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                Popular Venues
              </button>
            )}
            {tonightEvents.length > 0 && (
              <button
                type="button"
                aria-pressed={carouselTab === 'tonight'}
                onClick={() => setCarouselTab('tonight')}
                className={`flex min-h-9 items-center gap-1.5 border-b-2 px-1 font-mono text-xs uppercase tracking-wider transition-colors ${
                  carouselTab === 'tonight' ? 'border-stub-amber text-stub-amber' : 'border-transparent text-stub-muted hover:text-stub-text'
                }`}
              >
                <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                Tonight
                <span>{tonightEvents.length}</span>
              </button>
            )}
          </div>

          {/* Tonight carousel */}
          {carouselTab === 'tonight' && tonightEvents.length > 0 && (
            <HorizontalScroll>
              {tonightEvents.map((event) => {
                const artist = artists.get(event.artistIds[0]);
                const venue = venues.get(event.venueId);
                const supportActs = event.artistIds.slice(1).map((id) => artists.get(id)?.name).filter(Boolean) as string[];
                return (
                  <motion.div
                    key={event.id}
                    whileHover={{ y: -4 }}
                    className="min-w-[220px] max-w-[220px] bg-stub-surface rounded-lg border-2 border-stub-border-light hover:border-stub-text
                      overflow-hidden group"
                  >
                    <Link to={`/event/${event.id}`} state={{ event, artist, venue }} className="block">
                    <div className="h-28 relative">
                      {artist?.images.primary ? (
                        <img loading="lazy" decoding="async"
                          src={artist.images.primary}
                          alt={artist.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-stub-coral/15 to-stub-amber/15 flex items-center justify-center">
                          <Flame className="w-6 h-6 text-stub-coral/40" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-stub-surface via-transparent to-transparent" />
                      <div className="absolute top-2 left-2">
                        <span className="text-xs font-bold uppercase tracking-wider bg-stub-coral/80 text-white px-1.5 py-0.5 rounded">
                          Tonight
                        </span>
                      </div>
                      <div className="absolute bottom-1.5 left-2.5 right-2.5">
                        <h3 className="uppercase font-display font-extrabold text-stub-text text-xs drop-shadow-lg truncate">
                          {artist?.name ?? 'Unknown Artist'}
                        </h3>
                      </div>
                    </div>
                    <div className="px-2.5 py-2">
                      <div className="flex items-center gap-1 text-xs text-stub-muted truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {venue?.name ?? 'Unknown Venue'}
                      </div>
                      {supportActs.length > 0 && (
                        <p className="text-xs text-stub-muted/70 mt-0.5 truncate">w/ {supportActs.join(', ')}</p>
                      )}
                      {event.priceRange && (
                        <p className="text-xs font-mono text-stub-amber mt-0.5">
                          ${event.priceRange.min}{event.priceRange.max && event.priceRange.max !== event.priceRange.min ? `–$${event.priceRange.max}` : ''}
                        </p>
                      )}
                    </div>
                    </Link>
                  </motion.div>
                );
              })}
            </HorizontalScroll>
          )}

          {/* Popular Venues carousel */}
          {carouselTab === 'venues' && popularVenues.length > 0 && (
            <HorizontalScroll>
              {popularVenues.map(({ venue: baseVenue, showCount }) => {
                const v = enrichedVenues.get(normalizeVenueName(baseVenue.name)) ?? baseVenue;
                return (
                  <motion.div
                    key={v.id}
                    whileHover={{ y: -4 }}
                    className="min-w-[200px] max-w-[200px] bg-stub-surface rounded-lg border-2 border-stub-border-light hover:border-stub-text
                      overflow-hidden group"
                  >
                    <Link to={`/venue/${v.id}`} className="block">
                    <div className="h-24 relative">
                      {v.images.primary ? (
                        <img loading="lazy" decoding="async"
                          src={v.images.primary}
                          alt={v.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-stub-cyan/15 to-stub-violet/15 flex items-center justify-center">
                          <MapPin className="w-6 h-6 text-stub-cyan/40" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-stub-surface to-transparent" />
                      <div className="absolute bottom-1.5 left-2.5 right-2.5">
                        <h3 className="uppercase font-display font-extrabold text-stub-text text-xs drop-shadow-lg truncate">
                          {v.name}
                        </h3>
                      </div>
                    </div>
                    <div className="px-2.5 py-2 flex items-center justify-between">
                      <span className="text-xs text-stub-muted truncate">{v.city}{v.state ? `, ${v.state}` : ''}</span>
                      <span className="text-xs font-mono text-stub-cyan shrink-0">{showCount} shows</span>
                    </div>
                    </Link>
                  </motion.div>
                );
              })}
            </HorizontalScroll>
          )}
        </section>
      )}

      {/* Recommended for You */}
      {recommendedEvents.length > 0 && (
        <section className="mb-6">
          <SectionHeader
            icon={<Sparkles className="w-5 h-5 text-stub-amber" />}
            title="Recommended for You"
          />
          <div className="space-y-2">
            {recommendedEvents.map(({ event }) => {
              const artist = artists.get(event.artistIds[0]);
              const venue = venues.get(event.venueId);
              const supportActs = event.artistIds.slice(1).map((aid) => artists.get(aid)?.name).filter(Boolean) as string[];
              return (
                <EventCard
                  key={event.id}
                  eventId={event.id}
                  artistName={artist?.name ?? 'Unknown Artist'}
                  artistImage={artist?.images.primary}
                  artistId={event.artistIds[0]}
                  venueId={event.venueId}
                  supportActs={supportActs.length > 0 ? supportActs : undefined}
                  venueName={venue?.name ?? 'Unknown Venue'}
                  venueNeighborhood={venue?.city}
                  date={event.date.toDate()}
                  doorsTime={event.doorsTime?.toDate()}
                  priceMin={event.priceRange?.min}
                  priceMax={event.priceRange?.max}
                  ticketUrl={event.ticketUrl}
                  source={event.source}
                  genres={artist?.genres}
                  event={event}
                  artist={artist}
                  venue={venue}
                />
              );
            })}
          </div>
        </section>
      )}

      {/* Upcoming shows list */}
      <section>
        <SectionHeader
          title="Upcoming Shows"
          trailing={upcomingEvents.length > 0 ? (
            <span className="text-xs text-stub-muted font-mono uppercase">{upcomingEvents.length} shows</span>
          ) : undefined}
        />
        {/* View and genre filters, next to the list they filter */}
      <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1 -mx-4 px-4">
        {isGoogleMapsConfigured && (<>
          <div className="flex rounded-md border-2 border-stub-border-light overflow-hidden shrink-0">
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`flex min-h-8 items-center gap-1 px-2.5 text-xs font-semibold transition-colors ${
                viewMode === 'list' ? 'bg-stub-amber text-stub-bg' : 'text-stub-text hover:bg-stub-surface-hover'
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              List
            </button>
            <button
              type="button"
              aria-pressed={(viewMode as 'list' | 'map') === 'map'}
              onClick={() => setViewMode('map')}
              className={`flex min-h-8 items-center gap-1 px-2.5 text-xs font-semibold transition-colors ${
                (viewMode as 'list' | 'map') === 'map' ? 'bg-stub-amber text-stub-bg' : 'text-stub-text hover:bg-stub-surface-hover'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
              Map
            </button>
          </div>
          <div className="w-px h-5 bg-stub-border shrink-0" />
        </>)}
        {genreFilters.map((genre) => (
          <FilterChip
            key={genre}
            label={genre}
            isActive={activeGenre === genre}
            onClick={() => setActiveGenre(genre)}
          />
        ))}
      </div>

        <div className="space-y-3">
          {isLoading ? (
            <>
              {[1, 2, 3, 4].map((i) => <EventSkeleton key={i} />)}
            </>
          ) : (
            <>
              {upcomingEvents.map((event) => {
                const artist = artists.get(event.artistIds[0]);
                const baseVenue = venues.get(event.venueId);
                const venue = (baseVenue && enrichedVenues.get(normalizeVenueName(baseVenue.name))) ?? baseVenue;
                const supportActs = event.artistIds.slice(1).map((id) => artists.get(id)?.name).filter(Boolean) as string[];
                return (
                  <EventCard
                    key={event.id}
                    eventId={event.id}
                    artistName={artist?.name ?? 'Unknown Artist'}
                    artistImage={artist?.images.primary}
                    artistId={event.artistIds[0]}
                    venueId={event.venueId}
                    supportActs={supportActs.length > 0 ? supportActs : undefined}
                    venueName={venue?.name ?? 'Unknown Venue'}
                    venueNeighborhood={venue?.city}
                    venueImage={venue?.images?.primary || undefined}
                    date={event.date.toDate()}
                    doorsTime={event.doorsTime?.toDate()}
                    priceMin={event.priceRange?.min}
                    priceMax={event.priceRange?.max}
                    ticketUrl={event.ticketUrl}
                    source={event.source}
                    genres={artist?.genres}
                    event={event}
                    artist={artist}
                    venue={venue}
                  />
                );
              })}
              {hasMore && (
                <Button variant="secondary" onClick={loadMore} className="w-full mt-2">
                  Load More Shows
                </Button>
              )}
              {upcomingEvents.length === 0 && !isLoading && (
                <div className="text-center py-8 text-stub-muted text-sm">
                  No upcoming shows found for this filter.
                </div>
              )}
            </>
          )}
        </div>
      </section>

      </>}
      </>}
    </div>
  );
}
