import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { loadLiveRegions } from '@/services/api/venueEvents';
import { canSee } from '@/services/firebase/admin';
import type { EventData, VenueData } from '@/types';
import type { FixableShow } from '@/types/admin';
import { toEventDate } from '@/utils/eventDate';
import { useAdmin } from './useAdmin';

const MILES_PER_DEGREE = 69;

/** The live region whose circle holds a place, if any. Close enough for picking a region. */
function regionAt(regions: { id: string; lat: number; lng: number; radiusMiles: number }[], lat: number, lng: number): string | null {
  for (const r of regions) {
    const dLat = (lat - r.lat) * MILES_PER_DEGREE;
    const dLng = (lng - r.lng) * MILES_PER_DEGREE * Math.cos((r.lat * Math.PI) / 180);
    if (Math.hypot(dLat, dLng) <= r.radiusMiles) return r.id;
  }
  return null;
}

/**
 * For an admin of the region a show is in: a link to fix its listing. Nobody else sees
 * anything. Only shows from venues' own websites and Ticketmaster's can be fixed.
 */
export function FixThisListing({ event, venue, title }: { event: EventData; venue: VenueData | null; title: string }): React.JSX.Element | null {
  const { admin } = useAdmin();
  const [regionId, setRegionId] = useState<string | null>(null);
  const fixable = /^(vv|tm)-/.test(event.id);
  const lat = venue?.lat;
  const lng = venue?.lng;

  useEffect(() => {
    if (!admin || !fixable || typeof lat !== 'number' || typeof lng !== 'number' || (lat === 0 && lng === 0)) return;
    let cancelled = false;
    void loadLiveRegions().then((regions) => { if (!cancelled) setRegionId(regionAt(regions, lat, lng)); });
    return () => { cancelled = true; };
  }, [admin, fixable, lat, lng]);

  if (!admin || !fixable || !regionId || !canSee(admin, regionId)) return null;
  const target: FixableShow = {
    eventId: event.id,
    title,
    venueName: venue?.name ?? '',
    // Not event.date.toDate(): a show opened from a list has a plain { seconds } date.
    start: toEventDate(event.date),
    from: event.source === 'venue-site' ? event.sourcePage?.label ?? 'a venue’s website' : 'Ticketmaster',
  };
  return (
    <p className="mb-2 text-sm">
      <Link
        to={`/admin/${encodeURIComponent(regionId)}/listings?event=${encodeURIComponent(event.id)}`}
        state={{ fixTarget: { ...target, start: target.start.getTime() } }}
        className="inline-flex min-h-6 items-center text-stub-text underline underline-offset-4"
      >
        Fix this listing
      </Link>
      <span className="text-stub-muted"> (admins only)</span>
    </p>
  );
}
