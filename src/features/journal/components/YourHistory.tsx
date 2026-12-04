import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useMyStubs } from '../useMyStubs';
import { stubShowDate, toIsoDay } from '../lib/dates';
import { formatDay, plural } from '../lib/format';
import { showsAtVenue, showsWithArtist, splitByStatus } from '../lib/showbookLink';
import type { StubRecord } from '@/types';

const textLink = 'text-stub-amber underline underline-offset-4';
/** The most recent shows listed; the rest are in the Showbook. */
const LISTED = 5;

interface PanelProps {
  heading: string;
  seen: StubRecord[];
  upcoming: StubRecord[];
  /** What each line says besides the date: the venue on an artist page, the act on a venue page. */
  detail: (stub: StubRecord) => string;
}

function Panel({ heading, seen, upcoming, detail }: PanelProps): React.JSX.Element {
  const id = useId();
  const recent = seen.slice().reverse().slice(0, LISTED);
  return (
    <section aria-labelledby={`${id}-h`} className="mb-6 rounded-lg border border-stub-border bg-stub-surface p-4">
      <h2 id={`${id}-h`} className="uppercase font-display text-xl font-extrabold text-stub-text">{heading}</h2>
      {upcoming.length > 0 && (
        <p className="mt-2 text-sm text-stub-text">
          {"You're going: "}
          {upcoming.map((s, i) => (
            <span key={s.id}>
              {i > 0 && ', '}
              <Link to={`/stub/${s.id}`} className={`inline-flex min-h-6 items-center ${textLink}`}>{formatDay(stubShowDate(s), 'short')}, {detail(s)}</Link>
            </span>
          ))}
        </p>
      )}
      {recent.length > 0 && (
        <ul className="mt-2 space-y-1">
          {recent.map((s) => (
            <li key={s.id} className="text-sm">
              <Link to={`/stub/${s.id}`} className="group inline-flex min-h-6 items-center gap-1">
                <span className={textLink}>{formatDay(stubShowDate(s), 'short')}</span>
                <span className="text-stub-muted group-hover:text-stub-text">· {detail(s)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {seen.length > LISTED && (
        <p className="mt-2 text-sm text-stub-muted">
          And {plural(seen.length - LISTED, 'more show')} in your <Link to="/stubs" className={`inline-flex min-h-6 items-center ${textLink}`}>Showbook</Link>.
        </p>
      )}
    </section>
  );
}

/** "You've seen them 5 times": your shows with this artist, on the artist's page. Nothing when none. */
export function ArtistHistory({ artistName }: { artistName: string }): React.JSX.Element | null {
  const { user } = useAuth();
  const { stubs, loading } = useMyStubs();
  if (!user || loading) return null;
  const { seen, upcoming } = splitByStatus(showsWithArtist(stubs, artistName), toIsoDay(new Date()));
  if (seen.length === 0 && upcoming.length === 0) return null;
  const heading = seen.length === 0
    ? `You're going to see ${artistName}`
    : seen.length === 1 ? `You've seen ${artistName} once` : `You've seen ${artistName} ${seen.length} times`;
  return <Panel heading={heading} seen={seen} upcoming={upcoming} detail={(s) => s.venueName} />;
}

/** Your shows at this venue, on the venue's page. Nothing when none. */
export function VenueHistory({ venueName, venueId }: { venueName: string; venueId?: string }): React.JSX.Element | null {
  const { user } = useAuth();
  const { stubs, loading } = useMyStubs();
  if (!user || loading) return null;
  const { seen, upcoming } = splitByStatus(showsAtVenue(stubs, venueName, venueId), toIsoDay(new Date()));
  if (seen.length === 0 && upcoming.length === 0) return null;
  const heading = seen.length === 0
    ? "You're going to a show here"
    : `You've been here ${seen.length === 1 ? 'once' : `${seen.length} times`}`;
  return <Panel heading={heading} seen={seen} upcoming={upcoming} detail={(s) => s.artistName} />;
}
