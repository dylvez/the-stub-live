import { useState, useEffect } from 'react';
import { shareLink, shareMessage } from '@/utils/share';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import {
  ArrowLeft, MapPin,
  Ticket, Music, Lightbulb, Headphones, Share2, Navigation,
} from 'lucide-react';
import { Card, Badge, Button, EmptyState } from '@/components/ui';
import { BrandedSpinner } from '@/components/ui/BrandedSpinner';
import { ShowbookButton } from '@/features/journal/components/ShowbookButton';
import { prefillFromEvent } from '@/utils/showPrefill';
import { useEvent } from '@/hooks/useEvent';
import { useListingFixes } from '@/hooks/useListingFixes';
import { applyFix } from '@/services/api/listingFixes';
import { FixThisListing } from '@/features/admin/FixThisListing';
import { useTicketLookup } from '@/hooks/useTicketLookup';
import { isTicketPurchaseUrl } from '@/utils/ticketUrl';
import { formatPriceRange } from '@/utils/formatPrice';
import { ticketButtonLabel } from '@/utils/ticketOutlets';
import { generateEventBriefing } from '@/services/ai/briefings';
import { getArtistDisplayImage } from '@/utils/artistImage';
import type { AiEventBriefing } from '@/types';
import { stripFootnotes } from '@/utils/stripFootnotes';

/**
 * Safely convert a Firebase Timestamp (or its serialized form from router state)
 * to a JS Date. Router state serialization strips Timestamp methods, leaving
 * a plain { seconds, nanoseconds } object.
 */
function toDate(ts: unknown): Date {
  if (!ts) return new Date();
  if (ts instanceof Date) return ts;
  if (typeof ts === 'object' && ts !== null) {
    // Firebase Timestamp with toDate method
    if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate();
    }
    // Serialized Timestamp from router state: { seconds: number, nanoseconds: number }
    if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
      return new Date((ts as { seconds: number }).seconds * 1000);
    }
  }
  if (typeof ts === 'string' || typeof ts === 'number') return new Date(ts);
  return new Date();
}

export function EventPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { event: listedEvent, artist, venue, supportActNames, isLoading, error } = useEvent(id);
  // A fix made in the admin: the show hidden, or marked sold out or cancelled.
  const listingFixes = useListingFixes();
  const listingFix = listedEvent ? listingFixes.get(listedEvent.id) : undefined;
  const hiddenByAdmin = !!listingFix?.hidden;
  const event = listedEvent && !hiddenByAdmin ? applyFix(listedEvent, listingFix) : listedEvent;
  const [briefing, setBriefing] = useState<AiEventBriefing | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [shareStatus, setShareStatus] = useState('');

  // Trigger AI event briefing generation
  useEffect(() => {
    if (!event || !artist || !venue || briefing) return;

    setBriefingLoading(true);
    const eventDate = toDate(event.date);

    generateEventBriefing({
      artistName: artist.name,
      artistGenres: artist.genres,
      venueName: venue.name,
      venueCity: venue.city,
      venueState: venue.state,
      venueType: venue.venueType,
      eventDate: eventDate.toISOString().split('T')[0],
      artistBriefingSummary: artist.aiBriefing?.summary,
      artistLiveReputation: artist.aiBriefing?.liveReputation,
    }).then((result) => {
      if (result) setBriefing(result);
    }).catch(() => {}).finally(() => setBriefingLoading(false));
  }, [event?.id, artist?.name, venue?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ticket URL lookup — must be before early returns (Rules of Hooks)
  const hasOriginalTicketUrl = event ? isTicketPurchaseUrl(event.ticketUrl, event.source) : false;
  const eventDateForLookup = event ? toDate(event.date) : undefined;
  const resolvedTicketUrl = useTicketLookup(
    artist?.name,
    venue?.name,
    eventDateForLookup,
    hasOriginalTicketUrl ? event?.ticketUrl : undefined,
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <BrandedSpinner size={32} />
      </div>
    );
  }

  if (hiddenByAdmin) {
    return (
      <>
        <Helmet><title>Show no longer listed — The Stub Live</title></Helmet>
        <EmptyState
          pageHeading
          title="This show is no longer listed."
          description="It was taken down because it was a duplicate, a private event, or not a show."
          action={{ label: 'Back to Discovery', to: '/' }}
        />
      </>
    );
  }

  if (error || !event) {
    return (
      <EmptyState
        title={error ?? 'Event not found.'}
        description="It may have expired from cache."
        action={{ label: 'Back to Discovery', to: '/' }}
      />
    );
  }

  const eventDate = toDate(event.date);
  const isTonight = eventDate.toDateString() === new Date().toDateString();
  const isCancelled = event.status === 'cancelled';
  const isPostponed = event.status === 'postponed';

  const dateStr = eventDate.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const hasSupportActs = supportActNames.length > 0 || event.artistIds.length > 1;
  const hasTicketUrl = Boolean(resolvedTicketUrl);
  const displayImage = artist
    ? getArtistDisplayImage(artist.images.primary, artist.genres, artist.name, venue?.images?.primary)
    : null;

  const priceStr = event.priceRange ? formatPriceRange(event.priceRange.min, event.priceRange.max) : null;

  function handleShare(): void {
    const title = `${artist?.name ?? 'Show'} at ${venue?.name ?? 'Venue'}`;
    const text = `${title} — ${dateStr}`;
    void shareLink(window.location.href, title, text).then((outcome) => setShareStatus(shareMessage(outcome)));
  }



  const pageTitle = `${artist?.name ?? 'Show'} at ${venue?.name ?? 'Venue'} — ${eventDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;

  return (
    <div className="pb-8">
      <Helmet>
        <title>{`${pageTitle} — The Stub Live`}</title>
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={`${dateStr}${priceStr ? ` · ${priceStr}` : ''}`} />
        <meta property="og:type" content="event" />
        <meta property="og:url" content={window.location.href} />
        <meta property="og:site_name" content="The Stub Live" />
        {displayImage && <meta property="og:image" content={displayImage.url} />}
        <meta name="twitter:card" content={displayImage ? 'summary_large_image' : 'summary'} />
      </Helmet>

      {/* Hero */}
      <div className="relative h-64 sm:h-80 overflow-hidden">
        {displayImage ? (
          <img src={displayImage.url} alt={artist?.name ?? 'Event'} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-stub-amber/30 to-stub-coral/30 flex items-center justify-center">
            <Music className="w-12 h-12 text-stub-amber/30" />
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
          {(isTonight || isCancelled || isPostponed || event.soldOut) && (
            <div className="mb-2 flex flex-wrap gap-2">
              {isTonight && <Badge variant="coral">TONIGHT</Badge>}
              {event.soldOut && !isCancelled && <Badge variant="amber">SOLD OUT</Badge>}
              {isCancelled && <Badge variant="coral">CANCELLED</Badge>}
              {isPostponed && <Badge variant="amber">POSTPONED</Badge>}
            </div>
          )}
          <h1 className="sb-display sb-print text-5xl sm:text-6xl text-stub-text break-words">
            <Link to={`/artist/${event.artistIds[0]}`} className="underline-offset-4 hover:underline">
              {artist?.name ?? 'Unknown Artist'}
            </Link>
          </h1>
          {venue && (
            <p className="mt-1">
              <Link
                to={`/venue/${venue.id}`}
                className="inline-flex min-h-6 items-center gap-1 font-mono text-sm text-stub-text underline-offset-4 hover:underline"
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" /> {venue.name}
              </Link>
            </p>
          )}
          {hasSupportActs && (
            <p className="text-sm text-stub-muted mt-1">
              {supportActNames.length > 0
                ? `w/ ${supportActNames.slice(0, 3).join(', ')}${supportActNames.length > 3 ? ` +${supportActNames.length - 3} more` : ''}`
                : '+ special guests'}
            </p>
          )}
          <p className="mt-1 font-mono text-sm uppercase tracking-wide text-stub-text">{dateStr}</p>
        </div>
      </div>

      <div className="px-4 -mt-2 relative z-10">
        {/* The two things people come here to do, then the rest, smaller. The artist and venue
            are already links in the header above. */}
        {(event.subtitle || priceStr || (event.setTimes && event.setTimes.length > 1)) && (
          <div className="mb-3 mt-3">
            {event.subtitle && <p className="text-base text-stub-text">{event.subtitle}</p>}
            {(priceStr || (event.setTimes && event.setTimes.length > 1)) && (
              <p className="mt-1 font-mono text-sm text-stub-text">
                {[priceStr, event.setTimes && event.setTimes.length > 1
                  ? `Sets at ${event.setTimes.slice(0, -1).join(', ')} and ${event.setTimes[event.setTimes.length - 1]}`
                  : null].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        )}
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {/* Sold out or cancelled: the ticket page stays reachable, but no longer as the main "Tickets" button. */}
          {hasTicketUrl && resolvedTicketUrl && (
            <Button variant={event.soldOut || isCancelled ? 'secondary' : 'primary'} size="md"
              href={resolvedTicketUrl} target="_blank" rel="noopener noreferrer"
              icon={<Ticket className="w-4 h-4" aria-hidden="true" />}
            >
              {event.soldOut || isCancelled ? 'Ticket page' : ticketButtonLabel(event)}
            </Button>
          )}
          <ShowbookButton show={prefillFromEvent(event, artist, venue)} />
        </div>
        <FixThisListing event={event} venue={venue} title={artist?.name ?? 'Show'} />
        {isCancelled && (
          <p className="mb-2 text-sm text-stub-text">
            This show is cancelled.
            {hasTicketUrl && resolvedTicketUrl ? ' Its ticket page is linked in case you have tickets.' : ''}
          </p>
        )}
        {event.soldOut && !isCancelled && (
          <p className="mb-2 text-sm text-stub-muted">
            {listingFix?.soldOut ? 'This show is sold out.' : 'The venue lists this show as sold out.'}
            {hasTicketUrl && resolvedTicketUrl ? ' Its ticket page is linked in case that changes.' : ''}
          </p>
        )}
        {hasTicketUrl && event.ticketIsResale && (
          <p className="mb-2 text-sm text-stub-muted">
            These are resale tickets on Ticketmaster, which can cost more than face value. The venue
            may sell them for less.
          </p>
        )}
        {hasTicketUrl && !event.ticketIsResale && event.resaleUrl && (
          <p className="mb-2 text-sm text-stub-muted">
            The Tickets button goes to the venue's own sale. Ticketmaster also has{' '}
            <a href={event.resaleUrl} target="_blank" rel="noopener noreferrer" className="text-stub-text underline underline-offset-4">
              resale tickets<span className="sr-only"> (opens in a new tab)</span>
            </a>
            , which can cost more than face value.
          </p>
        )}
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="xs"
            onClick={handleShare} icon={<Share2 className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            Share
          </Button>
          {venue && (
            <Button variant="secondary" size="xs"
              href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${venue.name} ${venue.address} ${venue.city} ${venue.state}`)}`}
              target="_blank" rel="noopener noreferrer"
              icon={<Navigation className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              Directions
            </Button>
          )}
          <p role="status" className="basis-full text-sm text-stub-text">{shareStatus}</p>
          {event.sourcePage && (
            <p className="basis-full text-sm text-stub-muted">
              Listed on the venue's own site,{' '}
              <a href={event.sourcePage.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center text-stub-text underline underline-offset-4">
                {event.sourcePage.label}<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </p>
          )}
        </div>

        {/* AI Event Briefing */}
        {(briefing || briefingLoading) && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
            <Card glow="amber" className="mb-6">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-6 h-6 rounded-full bg-stub-amber/20 flex items-center justify-center">
                  <span className="text-xs">✦</span>
                </div>
                <span className="text-xs font-mono text-stub-amber uppercase tracking-wider">
                  Pre-Show Briefing
                </span>
              </div>

              {briefing ? (
                <div className="space-y-4">
                  {/* Show Preview */}
                  <div>
                    <p className="text-sm text-stub-text leading-relaxed">{stripFootnotes(briefing.showPreview)}</p>
                  </div>

                  {/* Venue Insight */}
                  <div>
                    <div className="flex items-center gap-1.5 mb-1">
                      <MapPin className="w-3.5 h-3.5 text-stub-cyan" />
                      <span className="text-xs font-medium text-stub-cyan uppercase tracking-wider">Venue Insight</span>
                    </div>
                    <p className="text-sm text-stub-muted leading-relaxed">{stripFootnotes(briefing.venueInsight)}</p>
                  </div>

                  {/* Pro Tips */}
                  {briefing.proTips.length > 0 && (
                    <div>
                      <div className="flex items-center gap-1.5 mb-2">
                        <Lightbulb className="w-3.5 h-3.5 text-stub-amber" />
                        <span className="text-xs font-medium text-stub-amber uppercase tracking-wider">Pro Tips</span>
                      </div>
                      <ul className="space-y-1.5">
                        {briefing.proTips.map((tip, i) => (
                          <li key={i} className="text-sm text-stub-muted flex items-start gap-2">
                            <span className="text-stub-amber/60 mt-0.5">•</span>
                            {stripFootnotes(tip)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Listening Guide */}
                  {briefing.listeningGuide.length > 0 && (
                    <div>
                      <div className="flex items-center gap-1.5 mb-2">
                        <Headphones className="w-3.5 h-3.5 text-stub-violet" />
                        <span className="text-xs font-medium text-stub-violet uppercase tracking-wider">Pre-Show Listening</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {briefing.listeningGuide.map((song) => (
                          <Link
                            key={song}
                            to={`/artist/${event.artistIds[0]}?tab=youtube`}
                            className="hover:opacity-80 transition-opacity"
                          >
                            <Badge variant="muted">{song}</Badge>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="h-4 bg-stub-border/40 rounded animate-pulse w-3/4" />
                  <div className="h-4 bg-stub-border/40 rounded animate-pulse w-full" />
                  <div className="h-4 bg-stub-border/40 rounded animate-pulse w-2/3" />
                </div>
              )}
            </Card>
          </motion.div>
        )}

        {/* Age Restriction */}
        {event.ageRestriction && (
          <p className="text-xs text-stub-muted mb-4">
            Age Restriction: {event.ageRestriction}
          </p>
        )}
      </div>
    </div>
  );
}
