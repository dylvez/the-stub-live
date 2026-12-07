import { useState, useEffect } from 'react';
import { cacheGet, cacheSet, memGet, CacheTTL } from '@/services/api/cache';
import { isGoogleMapsConfigured } from '@/services/api/config';
import { enrichVenueWithPlaces, hasPlacesDetails } from '@/services/api/places';
import type { VenueData } from '@/types';
import { getRoomPicture, getVenueFromEvents } from '@/services/api/venueEvents';

export interface UseVenueReturn {
  venue: VenueData | null;
  isLoading: boolean;
  error: string | null;
}

export function useVenue(id: string | undefined): UseVenueReturn {
  const [venue, setVenue] = useState<VenueData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // Nothing here can fail loudly any more: a venue is found in the caches or not at all.
  const error: string | null = null;

  useEffect(() => {
    if (!id) return;

    let cancelled = false;
    const venueId = id;

    async function loadVenue(): Promise<void> {
      // 1. Check direct venue cache (memory + storage)
      const cached = cacheGet<VenueData>(`venue:${venueId}`, true);
      if (cached) {
        setVenue(cached);
        setIsLoading(false);
        return;
      }

      // 2. Check memory-only venue cache (written by useEvents/useSearch)
      const memCached = memGet<VenueData>(`venue:${venueId}`);
      if (memCached) {
        setVenue(memCached);
        setIsLoading(false);
        return;
      }

      // 3. Scan localStorage for venue in events/search caches
      let foundVenue: VenueData | null = null;
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key?.startsWith('stub_cache_')) continue;
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const entry = JSON.parse(raw);
          const data = entry.data;
          if (!data) continue;

          for (const field of ['venues', 'eventVenuesArr']) {
            const arr = data[field] as unknown;
            if (Array.isArray(arr) && arr.length > 0 && Array.isArray(arr[0])) {
              const found = (arr as [string, VenueData][]).find(([k]) => k === venueId);
              if (found) {
                foundVenue = found[1];
                break;
              }
            }
          }
          if (foundVenue) break;
        }
      } catch { /* ignore */ }

      if (foundVenue) {
        setVenue(foundVenue);
        cacheSet(`venue:${venueId}`, foundVenue, CacheTTL.VENUE, true);
        setIsLoading(false);
        return;
      }

      // 4. A venue known only from its own website (Reveler, Gallery5).
      const fromSite = await getVenueFromEvents(venueId);
      if (cancelled) return;
      if (fromSite) {
        setVenue(fromSite);
        cacheSet(`venue:${venueId}`, fromSite, CacheTTL.VENUE, true);
      }
      setIsLoading(false);
    }

    loadVenue();
    return () => { cancelled = true; };
  }, [id]);

  // The venue's own picture, set in the admin, for a venue that Ticketmaster also lists. (A
  // venue known only from its website already carries it.) It replaces the listing's picture.
  const venueId = venue?.id;
  const hasOwnPicture = !!venue?.ownPicture;
  useEffect(() => {
    if (!venueId || hasOwnPicture || !venueId.startsWith('tm-')) return;
    let cancelled = false;
    void getRoomPicture(venueId).then((picture) => {
      if (cancelled || !picture) return;
      setVenue((current) => (current && current.id === venueId ? { ...current, ownPicture: picture, images: { ...current.images, primary: picture.url } } : current));
    });
    return () => { cancelled = true; };
  }, [venueId, hasOwnPicture]);

  // Places enrichment — runs after base venue loads
  useEffect(() => {
    if (!venue || !isGoogleMapsConfigured || hasPlacesDetails(venue)) return;
    let cancelled = false;

    enrichVenueWithPlaces(venue).then((enriched) => {
      if (!cancelled && enriched !== venue) {
        setVenue(enriched);
      }
    });

    return () => { cancelled = true; };
  }, [venue?.id, venue?.placesEnriched, venue?.accessibility.google]);

  // With no id there is nothing to load.
  return { venue, isLoading: id ? isLoading : false, error };
}
