import { useState, useEffect, useRef } from 'react';
import { ticketButtonLabel } from '@/utils/ticketOutlets';
import type { VenueData } from '@/types';
import { haversineDistance } from '@/utils/geo';
import { useLocation as useAppLocation } from '@/contexts/LocationContext';
import { shareLink, shareMessage } from '@/utils/share';
import { Link, useParams, useNavigate, useSearchParams, useLocation as useRouteLocation } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import {
  ArrowLeft, ExternalLink, Video, Play,
  Calendar, Clock, MapPin, Share2, Globe, Ticket,
} from 'lucide-react';
import { BrandedSpinner } from '@/components/ui/BrandedSpinner';
import { Card, Badge, Button, EmptyState } from '@/components/ui';
import { ShowbookButton } from '@/features/journal/components/ShowbookButton';
import { ArtistHistory } from '@/features/journal/components/YourHistory';
import { prefillFromEvent, prefillFromSetlist } from '@/utils/showPrefill';
import { useArtist } from '@/hooks/useArtist';
import { useAuth } from '@/contexts/AuthContext';
import { useEvents } from '@/hooks/useEvents';
import { requestArtistBriefing, searchArtistImage } from '@/services/ai/briefings';
import type { AiBriefing } from '@/types';
import { formatSetlistDate } from '@/utils/setlistToEvent';
import { stripFootnotes } from '@/utils/stripFootnotes';
import { searchLivePerformances, type YouTubeVideo } from '@/services/api/youtube';
import { getArtistSetlists, type SetlistResult } from '@/services/api/setlistfm';

type ArtistTab = 'shows' | 'recent' | 'youtube';

export function ArtistPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as ArtistTab) || 'shows';
  const { artist, mbArtist, mbState, retryMb, isLoading: artistLoading } = useArtist(id);
  const pastStatus = useRef<HTMLParagraphElement>(null);
  const { user } = useAuth();
  const route = useRouteLocation();
  // The artist's whole tour, wherever it is; dates near you are marked below.
  const { events: allEvents, venues } = useEvents({ artistId: id, anywhere: true });
  const { location: here } = useAppLocation();
  const [activeTab, setActiveTab] = useState<ArtistTab>(initialTab);
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [setlists, setSetlists] = useState<SetlistResult[]>([]);
  // Each list is loading, done (possibly empty) or failed, so an empty answer and a failed
  // one are told apart, and neither looks like it is still loading.
  const [videosState, setVideosState] = useState<'loading' | 'done' | 'failed'>('loading');
  const [setlistsState, setSetlistsState] = useState<'loading' | 'done' | 'failed'>('loading');
  // Each list is asked for once, the first time its tab is open.
  const asked = useRef({ videos: false, setlists: false });
  const [shareStatus, setShareStatus] = useState('');
  const [briefing, setBriefing] = useState<AiBriefing | null>(artist?.aiBriefing ?? null);
  // Until a briefing arrives: still asking, or why there is none (see requestArtistBriefing).
  const [briefingState, setBriefingState] = useState<'loading' | 'sign-in' | 'writing' | 'none'>('loading');
  const [searchedImageUrl, setSearchedImageUrl] = useState<string | null>(null);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  // Fetch YouTube videos when YouTube tab is selected
  useEffect(() => {
    if (activeTab === 'youtube' && artist && !asked.current.videos) {
      asked.current.videos = true;
      searchLivePerformances(artist.name, 6)
        .then((found) => { setVideos(found); setVideosState('done'); })
        .catch(() => { asked.current.videos = false; setVideosState('failed'); }); // reopening the tab tries again
    }
  }, [activeTab, artist]);

  // Fetch setlists when Recent Shows tab is selected
  useEffect(() => {
    if (activeTab === 'recent' && mbArtist && !asked.current.setlists) {
      asked.current.setlists = true;
      getArtistSetlists(mbArtist.mbid, 5)
        .then((found) => { setSetlists(found); setSetlistsState('done'); })
        .catch(() => { asked.current.setlists = false; setSetlistsState('failed'); }); // reopening the tab tries again
    }
  }, [activeTab, mbArtist]);

  // Ask for the briefing if there is none yet. A guest gets one that is already saved; only a
  // signed-in person can have a new one written, so it is asked for again after signing in.
  useEffect(() => {
    if (!artist || briefing || !id) return;
    let cancelled = false;
    void requestArtistBriefing(id, {
      name: artist.name,
      genres: artist.genres,
      tags: artist.tags,
    }).then((outcome) => {
      if (cancelled) return;
      if (outcome.kind === 'ready') setBriefing(outcome.briefing);
      else setBriefingState(outcome.kind);
    });
    return () => { cancelled = true; };
  }, [artist?.name, id, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Search for artist image via Perplexity if no image available from APIs or briefing
  useEffect(() => {
    if (!artist || !id) return;
    // Already have an image from primary sources or briefing
    if (artist.images.primary || briefing?.imageUrl || searchedImageUrl) return;
    // Wait until briefing has had a chance to load (it may provide imageUrl)
    // briefing === null means it hasn't loaded yet; once it loads (even without imageUrl), trigger search
    if (!briefing) return;

    searchArtistImage(artist.name, id)
      .then((url) => { if (url) setSearchedImageUrl(url); })
      .catch(() => {});
  }, [artist?.name, id, briefing, searchedImageUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  if (artistLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <BrandedSpinner size={32} />
      </div>
    );
  }

  if (!artist) {
    return (
      <EmptyState
        image="/images/print/empty-artist-notfound.jpg"
        title="Artist not found."
        action={{ label: 'Back to Discovery', to: '/' }}
      />
    );
  }


  const now = new Date();
  const upcomingEvents = allEvents
    .filter((e) => e.date.toDate() > now)
    .sort((a, b) => a.date.toDate().getTime() - b.date.toDate().getTime());
  /** Miles from where you are, or null when the venue has no place. */
  const milesAway = (v: VenueData | undefined): number | null =>
    here && v && (v.lat !== 0 || v.lng !== 0) ? Math.round(haversineDistance(here.lat, here.lng, v.lat, v.lng)) : null;
  // Past events available for future use
  // const pastEvents = allEvents.filter((e) => e.date.toDate() <= now);

  // Deduplicate genres vs tags
  const genreSet = new Set(artist.genres.map((g) => g.toLowerCase()));
  const uniqueTags = artist.tags.filter((t) => !genreSet.has(t.toLowerCase()));

  // The event page uses the artist's briefing when it writes its own, so it travels with the artist.
  const artistForEvent = briefing ? { ...artist, aiBriefing: briefing } : artist;

  // Similar artists, from the briefing
  const similarArtists = briefing?.forFansOf ?? [];

  return (
    <div className="pb-8">
      <Helmet>
        <title>{`${artist.name} — The Stub Live`}</title>
        <meta property="og:title" content={artist.name} />
        <meta property="og:description" content={artist.genres.length > 0 ? artist.genres.join(', ') : 'Artist on The Stub Live'} />
        <meta property="og:type" content="profile" />
        <meta property="og:url" content={window.location.href} />
        <meta property="og:site_name" content="The Stub Live" />
        {artist.images.primary && <meta property="og:image" content={artist.images.primary} />}
        <meta name="twitter:card" content={artist.images.primary ? 'summary_large_image' : 'summary'} />
      </Helmet>
      {/* Hero */}
      <div className="relative h-64 sm:h-80 overflow-hidden">
        {!imageLoadFailed && (artist.images.primary || briefing?.imageUrl || searchedImageUrl) ? (
          <img
            src={artist.images.primary || briefing?.imageUrl || searchedImageUrl || ''}
            alt={artist.name}
            className="w-full h-full object-cover"
            onError={() => setImageLoadFailed(true)}
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-stub-amber/30 to-stub-coral/30 flex items-center justify-center">
            <span className="text-6xl font-display font-bold text-stub-amber/30">{artist.name.charAt(0)}</span>
          </div>
        )}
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
          <div className="flex flex-wrap gap-1.5 mb-2">
            {artist.genres.slice(0, 4).map((g) => (
              <Badge key={g} variant="amber">{g}</Badge>
            ))}
            {uniqueTags.slice(0, 3).map((t) => (
              <Badge key={t} variant="muted">{t}</Badge>
            ))}
          </div>
          <h1 className="sb-display sb-print text-5xl sm:text-6xl text-stub-text break-words">
            {artist.name}
          </h1>
        </div>
      </div>

      <div className="px-4 -mt-2 relative z-10">
        {/* Action buttons */}
        <p role="status" className="text-sm text-stub-text">{shareStatus}</p>
        <div className="flex flex-wrap gap-2 mb-6">
          <Button variant="tinted" tintColor="cyan" shape="pill" size="sm"
            onClick={() => {
              void shareLink(window.location.href, artist.name, `Check out ${artist.name} on The Stub Live`)
                .then((outcome) => setShareStatus(shareMessage(outcome)));
            }}
            icon={<Share2 className="w-4 h-4" />}
          >
            Share
          </Button>
          {(artist.externalIds.websiteUrl || briefing?.websiteUrl) && (
            <Button variant="tinted" tintColor="amber" shape="pill" size="sm"
              href={artist.externalIds.websiteUrl || briefing?.websiteUrl || ''}
              target="_blank" rel="noopener noreferrer"
              icon={<Globe className="w-4 h-4" />}
            >
              Website
            </Button>
          )}
        </div>

        {/* The artist briefing, or why there is none yet */}
        {(briefing || briefingState !== 'none') && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <Card glow="amber" className="mb-6">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-6 h-6 rounded-full bg-stub-amber/20 flex items-center justify-center">
                  <span className="text-xs">✦</span>
                </div>
                <span className="text-xs font-mono text-stub-amber uppercase tracking-wider">
                  Artist Briefing
                </span>
              </div>

              {briefing ? (
                <>
                  <p className="text-stub-text text-sm leading-relaxed mb-3">{stripFootnotes(briefing.summary)}</p>
                  <div className="space-y-2">
                    <div>
                      <span className="text-xs text-stub-muted uppercase tracking-wider">Sounds Like</span>
                      <p className="text-sm text-stub-text mt-0.5">{stripFootnotes(briefing.soundDescription)}</p>
                    </div>
                    <div>
                      <span className="text-xs text-stub-muted uppercase tracking-wider">Live</span>
                      <p className="text-sm text-stub-text mt-0.5">{stripFootnotes(briefing.liveReputation)}</p>
                    </div>
                  </div>
                </>
              ) : briefingState === 'sign-in' ? (
                <p className="text-sm leading-relaxed text-stub-text">
                  To get an artist briefing,{' '}
                  <Link to="/login" state={{ from: route.pathname }} className="font-semibold text-stub-amber underline underline-offset-4">
                    sign in to The Stub Live
                  </Link>
                  .
                </p>
              ) : briefingState === 'writing' ? (
                <p role="status" className="text-sm leading-relaxed text-stub-text">
                  A briefing for {artist.name} is being written. Open this page again in a minute to read it.
                </p>
              ) : (
                <div className="space-y-2">
                  {/* Only the bars fade in and out; the words stay at full strength. */}
                  <p role="status" className="flex items-center gap-2 text-xs text-stub-amber">
                    <BrandedSpinner size={14} />
                    Loading the artist briefing…
                  </p>
                  <div className="space-y-2 animate-pulse" aria-hidden="true">
                    <div className="h-3 bg-stub-border rounded w-full" />
                    <div className="h-3 bg-stub-border rounded w-4/5" />
                    <div className="h-3 bg-stub-border rounded w-3/5" />
                  </div>
                </div>
              )}

              {/* Similar artists */}
              {similarArtists.length > 0 && (
                <div className="mt-3 pt-3 border-t border-stub-border">
                  <span className="text-xs text-stub-muted uppercase tracking-wider">For Fans Of</span>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {similarArtists.slice(0, 5).map((name) => (
                      <button
                        key={name}
                        onClick={() => navigate(`/search?q=${encodeURIComponent(name)}`)}
                        className="cursor-pointer"
                      >
                        <Badge variant="cyan">{name}</Badge>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </motion.div>
        )}

        <ArtistHistory artistName={artist.name} />

        {/* Tabs: Upcoming Shows | Recent Shows | YouTube: {name} */}
        <section className="mb-6">
          <div className="flex flex-wrap border-b border-stub-border mb-4">
            {([
              { key: 'shows' as const, icon: Calendar, label: 'Upcoming', count: upcomingEvents.length },
              { key: 'recent' as const, icon: Clock, label: 'Past', count: setlists.length },
              { key: 'youtube' as const, icon: Video, label: 'Videos', count: 0 },
            ]).map(({ key, icon: Icon, label, count }) => (
              <button
                key={key}
                type="button"
                aria-pressed={activeTab === key}
                onClick={() => setActiveTab(key)}
                className={`flex min-h-11 items-center gap-1.5 px-2 font-mono text-xs uppercase tracking-wider transition-colors border-b-2 -mb-px
                  ${activeTab === key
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

          {/* Upcoming Shows tab */}
          {activeTab === 'shows' && (
            <div className="space-y-3">
              {upcomingEvents.length > 0 ? (
                upcomingEvents.map((event) => {
                  const venue = venues.get(event.venueId);
                  return (
                    <Card
                      key={event.id}
                      hover
                      className="cursor-pointer"
                      onClick={() => navigate(`/event/${event.id}`, { state: { event, artist: artistForEvent, venue } })}
                    >
                      {/* Wraps: on a narrow screen the buttons drop below the venue and date. */}
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                        <div className="min-w-40 flex-1">
                          <p className="break-words text-sm text-stub-text">
                            <MapPin className="mr-1.5 inline-block h-3.5 w-3.5 align-[-2px] text-stub-muted" aria-hidden="true" />
                            {venue?.name ?? 'Unknown Venue'}
                            {/* The dot is tied to the city, so it never sits on a line of its own. */}
                            {venue?.city && <span className="text-stub-muted">{' '}·{'\u00A0'}{venue.city}{venue.state ? `, ${venue.state}` : ''}</span>}
                          </p>
                          {/* The date first, then how far away it is; they share a line when there is room. */}
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                            {/* The row opens the event for a pointer; the date is the way in by keyboard. */}
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); navigate(`/event/${event.id}`, { state: { event, artist: artistForEvent, venue } }); }}
                              className="min-h-6 text-left text-xs font-mono text-stub-muted underline-offset-4 hover:underline hover:text-stub-text"
                            >
                              {event.date.toDate().toLocaleDateString('en-US', {
                                weekday: 'long',
                                month: 'long',
                                day: 'numeric',
                                // A tour can run into next year; say so when it does.
                                year: event.date.toDate().getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
                              })}
                              <span className="sr-only">: details for {artist.name} at {venue?.name ?? 'this venue'}</span>
                            </button>
                            {(() => {
                              const miles = milesAway(venue);
                              if (miles === null || !here) return null;
                              return miles <= here.radiusMiles
                                ? <Badge variant="amber">Near you</Badge>
                                : <p className="font-mono text-xs text-stub-muted">{miles} mi from {here.city}</p>;
                            })()}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {/* A cancelled or sold-out show gets a label, not a Tickets button. */}
                          {event.status === 'cancelled' && <Badge variant="coral">Cancelled</Badge>}
                          {event.status !== 'cancelled' && event.soldOut && <Badge variant="amber">Sold out</Badge>}
                          {event.status !== 'cancelled' && !event.soldOut && event.ticketUrl && (
                            <span onClick={(e) => e.stopPropagation()}>
                              <Button variant="tinted" tintColor="amber" shape="pill" size="sm"
                                href={event.ticketUrl} target="_blank" rel="noopener noreferrer"
                                icon={<Ticket className="w-4 h-4" aria-hidden="true" />}
                              >
                                {ticketButtonLabel(event)}
                              </Button>
                            </span>
                          )}
                          <ShowbookButton show={prefillFromEvent(event, artist, venue)} />
                        </div>
                      </div>
                    </Card>
                  );
                })
              ) : (
                <div className="text-center py-6 text-stub-muted text-sm">
                  No upcoming shows found
                </div>
              )}
            </div>
          )}

          {/* YouTube tab */}
          {activeTab === 'youtube' && (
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
                    : videosState === 'done' ? `No live videos found for ${artist.name}.` : 'Loading videos…'}
                </p>
              )}
            </div>
          )}

          {/* Recent Shows tab */}
          {activeTab === 'recent' && (
            <div className="space-y-4">
              {setlists.length > 0 ? (
                setlists.map((setlist) => (
                  <Card key={setlist.id}>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mb-2">
                      <div className="min-w-40 flex-1">
                        <div className="text-xs font-mono text-stub-muted">
                          {formatSetlistDate(setlist.date)}
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate(`/search?q=${encodeURIComponent(setlist.venueName)}`)}
                          className="min-h-6 text-left text-sm text-stub-cyan hover:text-stub-cyan/80 flex items-center gap-1 transition-colors"
                        >
                          <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                          {setlist.venueName}, {setlist.venueCity}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {setlist.songs.length > 0 && (
                          <Badge variant="muted">{setlist.songs.length} songs</Badge>
                        )}
                        <ShowbookButton show={prefillFromSetlist(setlist, artist)} />
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      {setlist.songs.slice(0, 8).map((song, i) => (
                        <div key={i} className="flex items-center gap-2 text-xs">
                          <span className="w-4 text-right font-mono text-stub-muted">{i + 1}</span>
                          <span className={`text-stub-text ${song.encore ? 'italic' : ''}`}>
                            {song.title}
                            {song.isCover && <span className="text-stub-muted ml-1">({song.originalArtist} cover)</span>}
                          </span>
                          {song.encore && <Badge variant="amber" className="text-xs">Encore</Badge>}
                        </div>
                      ))}
                      {setlist.songs.length > 8 && (
                        <div className="text-xs text-stub-muted pl-6">+{setlist.songs.length - 8} more</div>
                      )}
                    </div>
                    <div className="flex items-center justify-end mt-2 pt-2 border-t border-stub-border/50">
                      <a
                        href={setlist.url || `https://www.setlist.fm/setlist/-/-${setlist.id}.html`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-xs hover:opacity-80 transition-opacity"
                        style={{ color: '#85b146' }}
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        via setlist.fm
                      </a>
                    </div>
                  </Card>
                ))
              ) : (
                <div className="flex flex-col items-center text-center py-6 text-stub-muted text-sm">
                  <img width={128} height={128} src="/images/print/empty-no-setlists.jpg" alt="" className="w-32 h-32 mb-4 opacity-80" />
                  {/* Focus comes here when "Try again" is pressed, since that button then goes away. */}
                  <p role="status" ref={pastStatus} tabIndex={-1}>
                    {mbState === 'loading' ? 'Looking up past shows…'
                      : mbState === 'failed' ? `Could not look up past shows for ${artist.name}. The service that identifies artists is busy.`
                      : !mbArtist ? `No past shows found for ${artist.name}.`
                      : setlistsState === 'failed' ? 'Could not load setlists from setlist.fm. Check your connection, then open this tab again.'
                      : setlistsState === 'done' ? `No recent setlists for ${artist.name}.` : 'Loading setlists…'}
                  </p>
                  {mbState === 'failed' && (
                    <Button variant="secondary" size="sm" className="mt-3" onClick={() => { retryMb(); pastStatus.current?.focus(); }}>
                      Try again
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

      </div>
    </div>
  );
}
