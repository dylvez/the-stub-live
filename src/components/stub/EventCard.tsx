import type { CSSProperties } from 'react';
import { ticketButtonLabel } from '@/utils/ticketOutlets';
import { useNavigate } from 'react-router-dom';
import { hashOf } from '@/features/journal/lib/format';
import { MapPin, Users, Ticket } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { ShowbookButton } from '@/features/journal/components/ShowbookButton';
import { prefillFromCard } from '@/utils/showPrefill';
import { getArtistDisplayImage } from '@/utils/artistImage';
import { canonicalizeGenres } from '@/utils/genres';
import { isTicketPurchaseUrl } from '@/utils/ticketUrl';
import type { EventData, ArtistData, VenueData } from '@/types';

interface EventCardProps {
  artistName: string;
  artistImage?: string;
  /** Names of supporting acts (shown as "w/ Act1, Act2" below headliner) */
  supportActs?: string[];
  venueName: string;
  venueNeighborhood?: string;
  date: Date;
  doorsTime?: Date;
  priceMin?: number;
  priceMax?: number;
  matchScore?: number;
  ticketUrl?: string;
  isTonight?: boolean;
  attendeeCount?: number;
  genres?: string[];
  /** Venue photo URL (e.g. from Google Places) — used as fallback before genre images */
  venueImage?: string;
  eventId?: string;
  /** Artist ID for linking to the artist page */
  artistId?: string;
  /** Venue ID for linking to the venue page */
  venueId?: string;
  /** Event data source — used to filter Jambase ticket URLs */
  source?: string;
  /** Full event/artist/venue objects for passing via router state to EventPage */
  event?: EventData;
  artist?: ArtistData;
  venue?: VenueData;
  /** @deprecated Use the built-in event page navigation instead */
  onClick?: () => void;
}

export function EventCard({
  artistName,
  artistImage,
  supportActs,
  venueName,
  venueNeighborhood,
  date,
  doorsTime,
  matchScore,
  ticketUrl,
  isTonight,
  attendeeCount,
  genres,
  venueImage,
  eventId,
  artistId,
  venueId,
  source,
  event,
  artist,
  venue,
  onClick,
}: EventCardProps): React.JSX.Element {
  const navigate = useNavigate();
  // One genre: two wrap onto a third line on a phone.
  const canonicalGenres = canonicalizeGenres(genres, 1);
  const displayImage = getArtistDisplayImage(artistImage, genres, artistName, venueImage);

  const month = date.toLocaleDateString('en-US', { month: 'short' });
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
  // A real photo of the act, or the drawn poster: the stock genre and venue pictures are left out.
  const photo = displayImage.isFallback ? null : displayImage.url;
  const longestWord = artistName.split(/\s+/).reduce((n, word) => Math.max(n, word.length), 4);
  const posterStyle = { '--len': Math.min(longestWord, 12) } as CSSProperties;

  const timeStr = doorsTime
    ? doorsTime.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : null;

  const hasOriginalTicketUrl = isTicketPurchaseUrl(ticketUrl, source);
  // Only the link the event came with. Looking one up costs money, so that happens on the
  // event's own page, not for every card in the feed.
  const resolvedTicketUrl = hasOriginalTicketUrl ? ticketUrl : undefined;
  const hasTicketUrl = Boolean(resolvedTicketUrl);

  function handleCardClick(): void {
    // If eventId is available, navigate to the event page
    if (eventId) {
      navigate(`/event/${eventId}`, {
        state: { event, artist, venue, supportActNames: supportActs },
      });
    } else if (onClick) {
      // Fallback to legacy onClick
      onClick();
    }
  }

  function handleArtistClick(e: React.MouseEvent): void {
    e.stopPropagation();
    if (artistId) {
      navigate(`/artist/${artistId}`);
    }
  }

  function handleVenueClick(e: React.MouseEvent): void {
    e.stopPropagation();
    if (venueId) {
      navigate(`/venue/${venueId}`);
    }
  }



  const opensEvent = Boolean(eventId || onClick);
  // Spoken in the order it is shown ("Dec 4 Fri 8:00 PM"), so voice control can say what it sees.
  const stubLabel = [month, date.getDate(), weekday, timeStr].filter(Boolean).join(' ');
  const stub = (
    <>
      <span className="font-mono text-xs uppercase tracking-wider text-stub-amber">{month}</span>
      <span className="font-display text-4xl font-extrabold leading-none text-stub-text">{date.getDate()}</span>
      <span className="font-mono text-xs uppercase tracking-wider text-stub-muted">{weekday}</span>
      {timeStr && <span className="mt-1 font-mono text-xs text-stub-muted">{timeStr}</span>}
    </>
  );

  // A ticket stub: the date on the left, a perforation, then the show. The whole card opens
  // the event for a pointer; the date block is the way in by keyboard.
  return (
    <article
      onClick={handleCardClick}
      className={`group flex overflow-hidden rounded-lg border-2 border-stub-border-light bg-stub-surface transition-colors
        ${opensEvent ? 'cursor-pointer hover:border-stub-text' : ''}`}
    >
      {opensEvent ? (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); handleCardClick(); }}
          className="sb-inset-focus flex w-14 min-[380px]:w-16 shrink-0 flex-col items-center justify-center gap-0.5 py-2 hover:bg-stub-surface-hover"
        >
          <span aria-hidden="true" className="contents">{stub}</span>
          <span className="sr-only">{stubLabel}: details for {artistName}</span>
        </button>
      ) : (
        <div className="flex w-14 min-[380px]:w-16 shrink-0 flex-col items-center justify-center gap-0.5 py-2">
          <span aria-hidden="true" className="contents">{stub}</span>
          <span className="sr-only">{stubLabel}</span>
        </div>
      )}
      <div className="sb-perf-v" aria-hidden="true" />

      <div className="min-w-0 flex-1 p-3">
        <div className="flex gap-3">
          <div className="min-w-0 flex-1">
            {isTonight && <Badge variant="coral" className="mb-1">Tonight</Badge>}
            <h3 className="font-display text-xl font-extrabold uppercase leading-tight text-stub-text">
              {artistId ? (
                <button type="button" onClick={handleArtistClick} className="min-h-6 text-left underline-offset-4 hover:underline">
                  {artistName}
                </button>
              ) : artistName}
            </h3>
            {supportActs && supportActs.length > 0 && (
              <p className="line-clamp-2 text-sm text-stub-muted">
                w/ {supportActs.slice(0, 3).join(', ')}
                {supportActs.length > 3 ? ` +${supportActs.length - 3} more` : ''}
              </p>
            )}
            {venueId ? (
              <button
                type="button"
                onClick={handleVenueClick}
                className="flex min-h-6 max-w-full items-center gap-1 text-left font-mono text-xs text-stub-muted underline-offset-4 hover:text-stub-text hover:underline"
              >
                <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="line-clamp-2">{venueName}{venueNeighborhood ? ` · ${venueNeighborhood}` : ''}</span>
              </button>
            ) : (
              <p className="flex items-center gap-1 font-mono text-xs text-stub-muted">
                <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="line-clamp-2">{venueName}{venueNeighborhood ? ` · ${venueNeighborhood}` : ''}</span>
              </p>
            )}
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {/* A cancelled or sold-out show gets a label, not a Tickets button. */}
          {event?.status === 'cancelled' && <Badge variant="coral">Cancelled</Badge>}
          {event?.status !== 'cancelled' && event?.soldOut && <Badge variant="amber">Sold out</Badge>}
          {event?.status !== 'cancelled' && !event?.soldOut && hasTicketUrl && resolvedTicketUrl && (
            <Button variant="tinted" tintColor="amber" size="xs"
              href={resolvedTicketUrl} target="_blank" rel="noopener noreferrer"
              icon={<Ticket className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {ticketButtonLabel(event)}
            </Button>
          )}
          <ShowbookButton compact show={prefillFromCard({ artistName, venueName, date, eventId, artistId, venueId, artistImage, genres, venue })} />
          {canonicalGenres.map((g) => <Badge key={g}>{g}</Badge>)}
          {matchScore !== undefined && matchScore > 0 && <Badge variant="cyan">{matchScore}% match</Badge>}
          {attendeeCount !== undefined && attendeeCount > 0 && (
            <span className="flex items-center gap-0.5 text-xs text-stub-muted">
              <Users className="h-3 w-3" aria-hidden="true" />
              {attendeeCount}
            </span>
          )}
        </div>
      </div>

      {/* The poster: the act's photo where there is a real one, else the drawn typographic
          poster Showbook uses, so every show gets a picture and no stock image is shown.
          Decoration: the name is already in the card's text. */}
      <div className="relative w-20 shrink-0 self-stretch border-l-2 border-stub-border-light min-[380px]:w-28" aria-hidden="true">
        {photo ? (
          <img
            loading="lazy"
            decoding="async"
            src={photo}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className={`sb-tp sb-tp-panel v${hashOf(eventId ?? artistName) % 4}`} style={posterStyle}>
            <span className="sb-tp-shape" />
            <p className="sb-tp-name"><span>{artistName}</span></p>
          </div>
        )}
      </div>
    </article>
  );
}
