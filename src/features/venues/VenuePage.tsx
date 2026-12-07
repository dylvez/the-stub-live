import { useState, useEffect, useMemo, useRef } from 'react';
import { ticketButtonLabel } from '@/utils/ticketOutlets';
import { accessRows, hasAnyReport } from './accessRows';
import { useParams, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  ArrowLeft, MapPin, Calendar, Accessibility, Star,
  Clock, ChevronDown, Lightbulb, Music,
  Video, Play,
  Navigation, Phone, Globe, Ticket,
} from 'lucide-react';
import { BrandedSpinner } from '@/components/ui/BrandedSpinner';
import { ShowbookButton } from '@/features/journal/components/ShowbookButton';
import { VenueHistory } from '@/features/journal/components/YourHistory';
import type { ShowPrefill } from '@/features/journal/lib/showbookLink';
import { prefillFromEvent } from '@/utils/showPrefill';
import { Card, Badge, Button, EmptyState, SectionHeader } from '@/components/ui';
import { useVenue } from '@/hooks/useVenue';
import { useListingFixes } from '@/hooks/useListingFixes';
import { applyFixes } from '@/services/api/listingFixes';
import { useEvents } from '@/hooks/useEvents';
import { isSetlistFmConfigured, isGoogleMapsConfigured } from '@/services/api/config';
import { fetchVenueContact, PHOTOS_AT_FIRST, type PlacesContact } from '@/services/api/places';
import { memScanByPrefix } from '@/services/api/cache';
import { searchSetlistsByVenue } from '@/services/api/setlistfm';
import { searchLivePerformances, type YouTubeVideo } from '@/services/api/youtube';
import { convertSetlistsToEvents } from '@/utils/setlistToEvent';
import { generateVenueBriefing, type VenueBriefing } from '@/services/ai/venueBriefing';
import type { EventData, ArtistData } from '@/types';
import { stripFootnotes } from '@/utils/stripFootnotes';
import { venueFallbackImage } from '@/utils/artistImage';

export function VenuePage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { venue, isLoading, error: venueError, retry } = useVenue(id);
  // Shows found in other pages' caches have not had the admin's fixes applied yet.
  const listingFixes = useListingFixes();

  // Upcoming events from APIs (may miss cross-source events)
  const { events: apiEvents, artists: apiArtists } = useEvents({ venueId: id });

  // Supplement with cached events that match this venue by name or ID.
  // This catches events from other sources (e.g. Jambase events when viewing a TM venue)
  // by scanning the in-memory event cache from the discovery page.
  const { allEvents, artists } = useMemo(() => {
    if (!venue) return { allEvents: apiEvents, artists: apiArtists };

    const mergedEvents = [...apiEvents];
    const mergedArtists = new Map(apiArtists);
    const existingIds = new Set(apiEvents.map((e) => e.id));
    const venueName = venue.name.toLowerCase().trim();

    interface CachedEventData {
      events: EventData[];
      artists: [string, ArtistData][];
      venues: [string, import('@/types').VenueData][];
    }

    try {
      const cachedEntries = memScanByPrefix<CachedEventData>('events-multi:');

      for (const cached of cachedEntries) {
        if (!cached?.events) continue;

        const cachedVenueMap = new Map(cached.venues);
        const cachedArtistMap = new Map(cached.artists);

        for (const event of cached.events) {
          if (existingIds.has(event.id)) continue;

          // Match by venue ID or by venue name
          const eventVenue = cachedVenueMap.get(event.venueId);
          const matchesId = event.venueId === id;
          const matchesName = eventVenue && eventVenue.name.toLowerCase().trim() === venueName;

          if (matchesId || matchesName) {
            mergedEvents.push(event);
            existingIds.add(event.id);
            // Bring along the artist data
            const primaryArtistId = event.artistIds[0];
            if (primaryArtistId && !mergedArtists.has(primaryArtistId)) {
              const cachedArtist = cachedArtistMap.get(primaryArtistId);
              if (cachedArtist) mergedArtists.set(primaryArtistId, cachedArtist);
            }
          }
        }
      }
    } catch { /* cache scan errors are non-fatal */ }

    return { allEvents: mergedEvents, artists: mergedArtists };
  }, [apiEvents, apiArtists, venue?.name, id]);

  // Shows tab
  type ShowsTab = 'upcoming' | 'recent' | 'youtube';
  const [showsTab, setShowsTab] = useState<ShowsTab>('upcoming');
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [videosState, setVideosState] = useState<'loading' | 'done' | 'failed'>('loading');
  const videosAsked = useRef(false);

  // Google's hours, phone, website and rating: the dearer Places request, made only on request.
  // Kept per venue, so moving to another venue starts fresh without an effect.
  const [contactFor, setContactFor] = useState<{ venueId: string; status: 'loading' | 'done' | 'none'; contact: PlacesContact | null } | null>(null);
  const [photosOpenFor, setPhotosOpenFor] = useState<string | null>(null);
  const current = contactFor && contactFor.venueId === venue?.id ? contactFor : null;
  const contact = current?.contact ?? null;
  const contactState: 'idle' | 'loading' | 'none' = current?.status === 'loading' ? 'loading' : current?.status === 'none' ? 'none' : 'idle';
  const showAllPhotos = Boolean(venue && photosOpenFor === venue.id);
  const askGoogleForContact = (): void => {
    if (!venue || contactState === 'loading') return;
    const venueId = venue.id;
    setContactFor({ venueId, status: 'loading', contact: null });
    void fetchVenueContact(venue).then((c) => {
      const hasAny = Boolean(c && (c.phone || c.website || c.hours?.length || c.googleRating));
      setContactFor({ venueId, status: hasAny ? 'done' : 'none', contact: hasAny ? c : null });
    });
  };

  // AI venue briefing
  const [venueBriefing, setVenueBriefing] = useState<VenueBriefing | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);

  useEffect(() => {
    if (!venue || venueBriefing) return;
    setBriefingLoading(true);
    generateVenueBriefing(venue.name, venue.city, venue.state, venue.venueType, venue.editorialSummary)
      .then((result) => { if (result) setVenueBriefing(result); })
      .catch(() => {})
      .finally(() => setBriefingLoading(false));
  }, [venue?.name]); // eslint-disable-line react-hooks/exhaustive-deps


  // Past events from setlist.fm
  const [sfmPastEvents, setSfmPastEvents] = useState<EventData[]>([]);
  const [sfmArtists, setSfmArtists] = useState<Map<string, ArtistData>>(new Map());
  const [sfmLoading, setSfmLoading] = useState(false);
  const [sfmFailed, setSfmFailed] = useState(false);

  useEffect(() => {
    if (!venue?.name || !isSetlistFmConfigured) return;

    setSfmLoading(true);
    searchSetlistsByVenue(venue.name, 20)
      .then((results) => {
        const converted = convertSetlistsToEvents(results);
        setSfmPastEvents(converted.events);
        setSfmArtists(converted.artists);
      })
      .catch(() => setSfmFailed(true))
      .finally(() => setSfmLoading(false));
  }, [venue?.name]);

  // Fetch YouTube videos when YouTube tab is selected
  useEffect(() => {
    if (showsTab === 'youtube' && venue && !videosAsked.current) {
      videosAsked.current = true;
      searchLivePerformances(venue.name, 6)
        .then((found) => { setVideos(found); setVideosState('done'); })
        .catch(() => { videosAsked.current = false; setVideosState('failed'); }); // reopening the tab tries again
    }
  }, [showsTab, venue]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <BrandedSpinner size={32} />
      </div>
    );
  }

  if (!venue) {
    // Not found, and nothing could be asked: say so, and offer to look again.
    if (venueError) {
      return (
        <div role="alert">
          <Helmet><title>Venue could not be loaded — The Stub Live</title></Helmet>
          <EmptyState
            pageHeading
            image="/images/print/empty-venue-notfound.jpg"
            title="This venue could not be loaded."
            description="Check your connection, then try again."
            action={{ label: 'Try again', onClick: retry }}
          />
        </div>
      );
    }
    return (
      <>
        <Helmet><title>Venue not found — The Stub Live</title></Helmet>
        <EmptyState
          pageHeading
          image="/images/print/empty-venue-notfound.jpg"
          title="Venue not found."
          description="The link may be old, or the venue may no longer be listed."
          action={{ label: 'Back to Discovery', to: '/' }}
        />
      </>
    );
  }

  const now = new Date();
  const upcomingEvents = applyFixes(allEvents, listingFixes)
    .filter((e) => e.date.toDate() > now)
    .sort((a, b) => a.date.toDate().getTime() - b.date.toDate().getTime());

  // Combine TM past events with setlist.fm past events, sorted by date desc.
  // Filter out any "past" events whose dates are actually in the future (bad data from setlist.fm).
  const tmPastEvents = allEvents.filter((e) => e.date.toDate() <= now);
  const filteredSfmPast = sfmPastEvents.filter((e) => e.date.toDate() <= now);
  const allPastEvents = [...tmPastEvents, ...filteredSfmPast]
    .sort((a, b) => b.date.toDate().getTime() - a.date.toDate().getTime());

  // Merge all artist maps
  const allArtists = new Map(artists);
  sfmArtists.forEach((v, k) => allArtists.set(k, v));



  return (
    <div className="pb-8">
      <Helmet>
        <title>{`${venue.name} — The Stub Live`}</title>
        <meta property="og:title" content={venue.name} />
        <meta property="og:description" content={`${venue.city}, ${venue.state} · Live music venue`} />
        <meta property="og:type" content="place" />
        <meta property="og:url" content={window.location.href} />
        <meta property="og:site_name" content="The Stub Live" />
        {venue.images.primary && <meta property="og:image" content={venue.images.primary} />}
        <meta name="twitter:card" content={venue.images.primary ? 'summary_large_image' : 'summary'} />
      </Helmet>
      {/* Hero */}
      <div className="relative h-56 overflow-hidden">
        {/* The listing's own picture, else one of our screen prints (decorative: the heading names the venue). */}
        <img src={venue.images.primary || venueFallbackImage(venue.name)} alt="" className="w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-stub-bg via-stub-bg/40 to-transparent" />
        <button
          type="button"
          aria-label="Back"
          onClick={() => navigate(-1)}
          className="absolute top-4 left-4 inline-flex h-11 w-11 items-center justify-center rounded-md border-2 border-stub-text bg-stub-bg text-stub-text hover:bg-stub-surface-hover"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <div className="absolute bottom-4 left-4 right-4">
          <Badge variant="cyan" className="mb-2">{venue.venueType}</Badge>
          <h1 className="sb-display sb-print text-4xl sm:text-5xl text-stub-text break-words">{venue.name}</h1>
          <p className="text-sm text-stub-text mt-1 flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5" />
            {venue.address}, {venue.city}, {venue.state}
          </p>
          {/* The venue's own picture, set in the admin, is always shown with whose it is. */}
          {venue.ownPicture?.credit && (
            // Full-strength text, not the muted colour: these lines sit on the picture, where
            // only part of the page colour shows through behind them.
            <p className="mt-1 break-words text-xs text-stub-text">
              Picture:{' '}
              {/^https?:\/\//i.test(venue.ownPicture.sourceUrl ?? '') ? (
                <a
                  href={venue.ownPicture.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-6 items-center text-stub-text underline underline-offset-4"
                >
                  {venue.ownPicture.credit}<span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : venue.ownPicture.credit}
            </p>
          )}
          {contact?.googleRating && (
            <p className="text-sm text-stub-text/80 mt-1 flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-stub-amber fill-stub-amber" />
              <span className="font-semibold">{contact.googleRating}</span>
              <span className="sr-only">out of 5 on Google Maps</span>
              {contact.googleReviewCount && (
                <span className="text-stub-muted">({contact.googleReviewCount.toLocaleString()} reviews on Google Maps)</span>
              )}
            </p>
          )}
        </div>
      </div>

      <div className="px-4 -mt-2 relative z-10">
        {/* Action buttons */}
        <div className="flex flex-wrap gap-2 mb-6">
          <Button variant="tinted" tintColor="green" shape="pill" size="sm"
            href={`https://www.google.com/maps/dir/?api=1&destination=${venue.lat},${venue.lng}`}
            target="_blank" rel="noopener noreferrer"
            icon={<Navigation className="w-4 h-4" />}
          >
            Directions
          </Button>
          {(contact?.phone ?? venue.phone) && (
            <Button variant="tinted" tintColor="cyan" shape="pill" size="sm"
              href={`tel:${contact?.phone ?? venue.phone}`}
              icon={<Phone className="w-4 h-4" />}
            >
              Call
            </Button>
          )}
          {(contact?.website ?? venue.website) && (
            <Button variant="tinted" tintColor="amber" shape="pill" size="sm"
              href={(contact?.website ?? venue.website)!} target="_blank" rel="noopener noreferrer"
              icon={<Globe className="w-4 h-4" />}
            >
              Website
            </Button>
          )}
          {isGoogleMapsConfigured && !contact && contactState !== 'none' && (
            <Button variant="tinted" tintColor="violet" shape="pill" size="sm"
              onClick={askGoogleForContact}
              loading={contactState === 'loading'}
              icon={<Clock className="w-4 h-4" />}
            >
              Hours, phone and website
            </Button>
          )}
          <p role="status" className="basis-full text-sm text-stub-muted">
            {contactState === 'loading' ? 'Asking Google Maps…'
              : contactState === 'none' ? 'Google Maps has no hours, phone or website for this venue right now.'
              : contact ? 'Hours, phone and website from Google Maps.' : ''}
          </p>
        </div>

        {/* Venue Briefing */}
        {(venueBriefing || briefingLoading) && (
          <Card glow="amber" className="mb-6">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-6 h-6 rounded-full bg-stub-amber/20 flex items-center justify-center">
                <span className="text-xs">✦</span>
              </div>
              <span className="text-xs font-mono text-stub-amber uppercase tracking-wider">
                Venue Briefing
              </span>
            </div>

            {venueBriefing ? (
              <div className="space-y-4">
                <p className="text-sm text-stub-text leading-relaxed">{stripFootnotes(venueBriefing.overview)}</p>

                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <Music className="w-3.5 h-3.5 text-stub-cyan" />
                    <span className="text-xs font-medium text-stub-cyan uppercase tracking-wider">Atmosphere</span>
                  </div>
                  <p className="text-sm text-stub-muted leading-relaxed">{stripFootnotes(venueBriefing.atmosphere)}</p>
                </div>

                {venueBriefing.tips.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 mb-2">
                      <Lightbulb className="w-3.5 h-3.5 text-stub-amber" />
                      <span className="text-xs font-medium text-stub-amber uppercase tracking-wider">Tips</span>
                    </div>
                    <ul className="space-y-1.5">
                      {venueBriefing.tips.map((tip, i) => (
                        <li key={i} className="text-sm text-stub-muted flex items-start gap-2">
                          <span className="text-stub-amber/60 mt-0.5">•</span>
                          {stripFootnotes(tip)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 animate-pulse">
                <div className="flex items-center gap-2 text-xs text-stub-amber">
                  <BrandedSpinner size={14} />
                  Generating Venue Briefing...
                </div>
                <div className="h-3 bg-stub-border rounded w-full" />
                <div className="h-3 bg-stub-border rounded w-4/5" />
                <div className="h-3 bg-stub-border rounded w-3/5" />
              </div>
            )}
          </Card>
        )}


        {/* Photo gallery: Google's photos, two at first (each one shown is billed), with Google's credits */}
        {(() => {
          const photos = venue.googlePhotos ?? venue.images.gallery.map((url) => ({ url, credit: '' }));
          if (photos.length === 0) return null;
          const shown = showAllPhotos ? photos : photos.slice(0, PHOTOS_AT_FIRST);
          const fromGoogle = Boolean(venue.googlePhotos);
          return (
            <section className="mb-6" aria-label={`Photos of ${venue.name}`}>
              <ul className="flex gap-2 overflow-x-auto pb-2 -mx-4 px-4" tabIndex={0} aria-label="Photos, scrolls sideways">
                {shown.map((p, i) => (
                  <li key={p.url} className="shrink-0">
                    <figure>
                      <img
                        src={p.url}
                        alt={`${venue.name}, photo ${i + 1}${fromGoogle ? ' from Google Maps' : ''}`}
                        className="h-32 w-auto rounded-lg object-cover"
                        loading="lazy"
                      />
                      {p.credit && <figcaption className="mt-1 max-w-48 truncate text-xs text-stub-muted">Photo: {p.credit}</figcaption>}
                    </figure>
                  </li>
                ))}
              </ul>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stub-muted">
                {fromGoogle && <span>Photos from Google Maps</span>}
                {!showAllPhotos && photos.length > shown.length && (
                  <button
                    type="button"
                    onClick={() => setPhotosOpenFor(venue.id)}
                    className="inline-flex min-h-9 items-center font-semibold text-stub-amber underline-offset-4 hover:underline"
                  >
                    Show {photos.length - shown.length} more {photos.length - shown.length === 1 ? 'photo' : 'photos'}
                  </button>
                )}
              </div>
            </section>
          );
        })()}

        {/* Hours */}
        {(() => {
          const hours = contact?.hours ?? venue.hours;
          return hours && hours.length > 0 ? <VenueHours hours={hours} /> : null;
        })()}

        {/* Accessibility */}
        <section className="mb-6">
          <SectionHeader
            icon={<Accessibility className="w-5 h-5 text-stub-cyan" />}
            title="Accessibility"
          />
          <Card>
            {hasAnyReport(venue.accessibility.google) ? (
              <dl className="space-y-2 text-sm">
                {accessRows(venue.accessibility.google).map((row) => (
                  <div key={row.key} className="flex items-start justify-between gap-3">
                    <dt className="text-stub-text">{row.label}</dt>
                    <dd className={
                      row.answer === 'yes' ? 'shrink-0 font-medium text-stub-green'
                        : row.answer === 'no' ? 'shrink-0 font-medium text-stub-coral'
                          : 'shrink-0 text-stub-muted'
                    }>
                      {row.answer === 'yes' ? 'Yes' : row.answer === 'no' ? 'No' : 'Not reported'}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-stub-text">
                {venue.accessibility.google ? 'Google Maps has no accessibility details for this venue yet.' : 'No accessibility details yet.'}
              </p>
            )}
            {venue.accessibility.wheelchairSeating && (
              <p className="mt-3 text-sm text-stub-text">
                <span className="text-stub-muted">Ticketmaster says: </span>{venue.accessibility.wheelchairSeating}
              </p>
            )}
            <p className="mt-3 text-sm text-stub-muted">
              {hasAnyReport(venue.accessibility.google) ? 'From Google Maps, as reported by visitors and the venue. ' : ''}
              If it matters for your visit, check with the venue before you go.
            </p>
          </Card>
        </section>

        <VenueHistory venueName={venue.name} venueId={venue.id} />

        {/* Shows — tabbed: Upcoming Shows | Recent Shows | YouTube: {name} */}
        <section className="mb-6">
          <div className="flex flex-wrap items-center gap-1 mb-4 border-b border-stub-border">
            {([
              { key: 'upcoming' as const, icon: Calendar, label: 'Upcoming', count: upcomingEvents.length },
              { key: 'recent' as const, icon: Clock, label: 'Past', count: allPastEvents.length },
              { key: 'youtube' as const, icon: Video, label: 'Videos', count: 0 },
            ]).map(({ key, icon: Icon, label, count }) => (
              <button
                key={key}
                type="button"
                aria-pressed={showsTab === key}
                onClick={() => setShowsTab(key)}
                className={`flex min-h-11 items-center gap-1.5 px-2 font-mono text-xs uppercase tracking-wider transition-colors border-b-2 -mb-px
                  ${showsTab === key
                    ? 'text-stub-amber border-stub-amber font-semibold'
                    : 'text-stub-muted border-transparent hover:text-stub-text'}`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span>{label}</span>
                {count > 0 && (
                  <span className="text-stub-muted">{count}</span>
                )}
              </button>
            ))}
          </div>

          {showsTab === 'upcoming' && (
            <>
              {upcomingEvents.length > 0 ? (
                <div className="space-y-2">
                  {upcomingEvents.map((event) => (
                    <EventRow
                      key={event.id}
                      event={event}
                      artist={allArtists.get(event.artistIds[0])}
                      onArtistClick={() => navigate(`/artist/${event.artistIds[0]}`)}
                      onEventClick={() => navigate(`/event/${event.id}`, { state: { event, artist: allArtists.get(event.artistIds[0]), venue } })}
                      show={prefillFromEvent(event, allArtists.get(event.artistIds[0]), venue)}
                    />
                  ))}
                </div>
              ) : (
                <div className="text-center py-6 text-stub-muted text-sm">
                  No upcoming shows found at this venue.
                </div>
              )}
            </>
          )}

          {showsTab === 'recent' && (
            <>
              {sfmLoading && (
                <div className="flex items-center justify-center gap-2 py-4 text-stub-muted text-sm">
                  <BrandedSpinner size={16} />
                  Loading past shows...
                </div>
              )}
              {!sfmLoading && allPastEvents.length > 0 ? (
                <div className="space-y-2">
                  {allPastEvents.map((event) => (
                    <EventRow
                      key={event.id}
                      event={event}
                      artist={allArtists.get(event.artistIds[0])}
                      isPast
                      onArtistClick={() => navigate(`/artist/${event.artistIds[0]}`)}
                      onEventClick={() => navigate(`/event/${event.id}`, { state: { event, artist: allArtists.get(event.artistIds[0]), venue } })}
                      show={prefillFromEvent(event, allArtists.get(event.artistIds[0]), venue)}
                    />
                  ))}
                </div>
              ) : !sfmLoading ? (
                <p className="text-center py-6 text-stub-muted text-sm" role="status">
                  {sfmFailed && allPastEvents.length === 0
                    ? 'Could not load past shows from setlist.fm. Check your connection and try again later.'
                    : 'No recent shows found at this venue.'}
                </p>
              ) : null}
            </>
          )}

          {/* YouTube tab */}
          {showsTab === 'youtube' && (
            <div className="space-y-3">
              {videos.length > 0 ? (
                videos.map((video) => (
                  <a
                    key={video.id}
                    href={`https://www.youtube.com/watch?v=${video.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex gap-3 p-2 rounded-lg hover:bg-stub-surface-hover transition-colors"
                  >
                    <div className="w-32 h-20 rounded-lg overflow-hidden shrink-0 relative">
                      <img loading="lazy" decoding="async" src={video.thumbnail} alt={video.title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                        <Play className="w-6 h-6 text-white fill-white" />
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-stub-text line-clamp-2">{video.title}</div>
                      <div className="text-xs text-stub-muted mt-1">{video.channelTitle}</div>
                    </div>
                  </a>
                ))
              ) : (
                <p className="text-center py-6 text-stub-muted text-sm" role="status">
                  {videosState === 'failed'
                    ? 'Could not load videos from YouTube. Check your connection, then open this tab again.'
                    : videosState === 'done' ? `No live videos found for ${venue.name}.` : 'Loading videos…'}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** Shared event row used for both upcoming and past shows */
function EventRow({
  event,
  artist,
  isPast,
  onArtistClick,
  onEventClick,
  show,
}: {
  event: EventData;
  artist: ArtistData | undefined;
  isPast?: boolean;
  onArtistClick: () => void;
  onEventClick?: () => void;
  show: ShowPrefill;
}): React.JSX.Element {
  const eventDate = event.date.toDate();
  const now = new Date();
  const isSetlistFm = event.source === 'setlistfm';

  const dateLabel = eventDate.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: eventDate.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });

  return (
    <Card hover className={`${isPast ? 'opacity-80 hover:opacity-100 transition-opacity' : ''} ${onEventClick ? 'cursor-pointer' : ''}`} onClick={onEventClick}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 bg-stub-border">
          {artist?.images.primary ? (
            <img loading="lazy" decoding="async" src={artist.images.primary} alt="" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-stub-amber/20 to-stub-coral/20 flex items-center justify-center">
              <span className="text-xs font-bold text-stub-amber/40">{(artist?.name ?? '?').charAt(0)}</span>
            </div>
          )}
        </div>
        <div className="flex-1 min-w-32">
          <button
            type="button"
            onClick={onArtistClick}
            className="block min-h-6 max-w-full truncate text-left text-sm font-semibold text-stub-text hover:text-stub-amber transition-colors"
          >
            {artist?.name ?? 'Unknown Artist'}
          </button>
          <div className="text-xs font-mono text-stub-muted flex items-center gap-2 flex-wrap">
            {/* The row opens the event for a pointer; the date is the way in by keyboard. */}
            {onEventClick ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onEventClick(); }}
                className="flex min-h-6 items-center gap-1 underline-offset-4 hover:underline hover:text-stub-text"
              >
                <Calendar className="w-3 h-3" aria-hidden="true" />
                {dateLabel}
                <span className="sr-only">: details for {artist?.name ?? 'this show'}</span>
              </button>
            ) : (
              <span className="flex items-center gap-1">
                <Calendar className="w-3 h-3" aria-hidden="true" />
                {dateLabel}
              </span>
            )}
            {isSetlistFm && event.ticketUrl ? (
              <a
                href={event.ticketUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
              >
                <Badge variant="cyan" className="text-xs hover:bg-stub-cyan/25 transition-colors cursor-pointer">setlist.fm</Badge>
              </a>
            ) : isSetlistFm ? (
              <Badge variant="cyan" className="text-xs">setlist.fm</Badge>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {/* A sold-out show gets a label, not a Tickets button. */}
          {!isPast && event.status === 'cancelled' && <Badge variant="coral">Cancelled</Badge>}
          {!isPast && event.status !== 'cancelled' && event.soldOut && <Badge variant="amber">Sold out</Badge>}
          {!isPast && event.status !== 'cancelled' && !event.soldOut && event.ticketUrl && (
            <span onClick={(e) => e.stopPropagation()}>
              <Button variant="tinted" tintColor="amber" shape="pill" size="sm"
                href={event.ticketUrl} target="_blank" rel="noopener noreferrer"
                icon={<Ticket className="w-4 h-4" aria-hidden="true" />}
              >
                {ticketButtonLabel(event)}
              </Button>
            </span>
          )}
          <ShowbookButton show={show} />
        </div>
      </div>
    </Card>
  );
}

/** Collapsible hours section */
function VenueHours({ hours }: { hours: string[] }): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long' });

  // Find today's hours line
  const todayLine = hours.find((h) => h.toLowerCase().startsWith(today.toLowerCase()));

  return (
    <section className="mb-6">
      <SectionHeader
        icon={<Clock className="w-5 h-5 text-stub-amber" />}
        title="Hours"
      />
      <Card>
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          className="w-full min-h-9 flex items-center justify-between text-sm"
        >
          <span className="text-stub-text font-medium">
            {todayLine ?? hours[0]}
          </span>
          <ChevronDown className={`w-4 h-4 text-stub-muted transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
        {expanded && (
          <div className="mt-2 pt-2 border-t border-stub-border space-y-1">
            {hours.map((line, i) => {
              const isToday = line.toLowerCase().startsWith(today.toLowerCase());
              return (
                <div
                  key={i}
                  className={`text-xs ${isToday ? 'text-stub-amber font-medium' : 'text-stub-muted'}`}
                >
                  {line}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </section>
  );
}
