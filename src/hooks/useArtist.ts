import { useState, useEffect } from 'react';
import { isTicketmasterConfigured, isDiscogsConfigured, isGeniusConfigured } from '@/services/api/config';
import { cacheGet, memGet } from '@/services/api/cache';
import { searchArtist as searchMbArtist, type MusicBrainzArtist } from '@/services/api/musicbrainz';
import { searchDiscogsArtist } from '@/services/api/discogs';
import { searchGeniusArtist } from '@/services/api/genius';
import type { ArtistData } from '@/types';
import type { DiscogsArtistInfo } from '@/types/discogs';
import type { GeniusArtistInfo } from '@/types/genius';

export interface UseArtistReturn {
  artist: ArtistData | null;
  mbArtist: MusicBrainzArtist | null;
  discogsInfo: DiscogsArtistInfo | null;
  geniusInfo: GeniusArtistInfo | null;
  isLoading: boolean;
  error: string | null;
}

export function useArtist(id: string | undefined): UseArtistReturn {
  const [artist, setArtist] = useState<ArtistData | null>(null);
  const [mbArtist, setMbArtist] = useState<MusicBrainzArtist | null>(null);
  const [discogsInfo, setDiscogsInfo] = useState<DiscogsArtistInfo | null>(null);
  const [geniusInfo, setGeniusInfo] = useState<GeniusArtistInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    const artistId = id; // capture narrowed value

    async function loadArtist(): Promise<void> {
      let baseArtist: ArtistData | null = null;

      // 1. Check direct artist cache (memory + localStorage, written by useEvents)
      const directCached = cacheGet<ArtistData>(`artist:${artistId}`, true);
      if (directCached) {
        baseArtist = directCached;
      }

      // 2. Check memory-only cache (written by useSearch)
      if (!baseArtist) {
        const memCached = memGet<ArtistData>(`artist:${artistId}`);
        if (memCached) {
          baseArtist = memCached;
        }
      }

      // 3. Scan localStorage caches for the artist
      if (!baseArtist) {
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key?.startsWith('stub_cache_')) continue;
            const raw = localStorage.getItem(key);
            if (!raw) continue;
            const entry = JSON.parse(raw);
            const data = entry.data;
            if (!data) continue;

            // Check [string, ArtistData][] arrays (events cache, search cache)
            for (const field of ['artists', 'eventArtistsArr']) {
              const arr = data[field] as unknown;
              if (Array.isArray(arr) && arr.length > 0 && Array.isArray(arr[0])) {
                const found = (arr as [string, ArtistData][]).find(([k]) => k === artistId);
                if (found) { baseArtist = found[1]; break; }
              }
            }
            if (baseArtist) break;
          }
        } catch { /* ignore */ }
      }

      // 4. For real TM attraction IDs, try fetching from TM API
      if (!baseArtist && artistId.startsWith('tm-') && !artistId.startsWith('tm-event-') && isTicketmasterConfigured) {
        try {
          const { searchEvents, parseTmEvents } = await import('@/services/api/ticketmaster');
          const tmId = artistId.slice(3);
          const result = await searchEvents({ attractionId: tmId, size: 1 });
          if (result.events.length > 0) {
            const parsed = parseTmEvents(result.events);
            baseArtist = parsed.artists.get(artistId) ?? null;
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to fetch artist');
        }
      }

      // 5. An act known only from a venue's own website.
      if (!baseArtist && artistId.startsWith('vv-act-')) {
        const { getActFromEvents } = await import('@/services/api/venueEvents');
        baseArtist = await getActFromEvents(artistId);
      }

      if (cancelled) return;
      if (!baseArtist) {
        setIsLoading(false);
        return;
      }

      setArtist(baseArtist);
      setIsLoading(false);

      // Enrich in parallel (non-blocking — UI shows base data immediately)
      const enrichmentPromises: Promise<void>[] = [];

      // MusicBrainz (always available, no key needed)
      enrichmentPromises.push(
        (async () => {
          try {
            const mb = await searchMbArtist(baseArtist!.name);
            if (cancelled || !mb) return;
            setMbArtist(mb);
          } catch { /* MusicBrainz enrichment is best-effort */ }
        })()
      );

      // Discogs enrichment
      if (isDiscogsConfigured) {
        enrichmentPromises.push(
          (async () => {
            try {
              const info = await searchDiscogsArtist(baseArtist!.name);
              if (cancelled || !info) return;
              setDiscogsInfo(info);

              // Merge styles into tags
              if (info.styles.length > 0) {
                setArtist((prev) => {
                  if (!prev) return prev;
                  return {
                    ...prev,
                    tags: [...new Set([...info.styles, ...prev.tags])].slice(0, 15),
                    externalIds: { ...prev.externalIds, discogsId: String(info.discogsId) },
                  };
                });
              }
            } catch { /* Discogs enrichment is best-effort */ }
          })()
        );
      }

      // Genius enrichment
      if (isGeniusConfigured) {
        enrichmentPromises.push(
          (async () => {
            try {
              const info = await searchGeniusArtist(baseArtist!.name);
              if (cancelled || !info) return;
              setGeniusInfo(info);

              // Store geniusId on artist
              setArtist((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  externalIds: { ...prev.externalIds, geniusId: String(info.geniusId) },
                };
              });
            } catch { /* Genius enrichment is best-effort */ }
          })()
        );
      }

      // The briefing is not asked for here: the artist page asks once, as soon as it has a name.
      await Promise.allSettled(enrichmentPromises);
    }

    loadArtist();
    return () => { cancelled = true; };
  }, [id]);

  return { artist, mbArtist, discogsInfo, geniusInfo, isLoading, error };
}
