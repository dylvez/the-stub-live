import { useState, useEffect, useCallback } from 'react';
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
  /** The MusicBrainz lookup: still asking, answered (with or without a match), or it could not be reached. */
  mbState: 'loading' | 'done' | 'failed';
  /** Ask MusicBrainz again after a failed lookup. */
  retryMb: () => void;
  discogsInfo: DiscogsArtistInfo | null;
  geniusInfo: GeniusArtistInfo | null;
  isLoading: boolean;
  error: string | null;
}

export function useArtist(id: string | undefined): UseArtistReturn {
  const [artist, setArtist] = useState<ArtistData | null>(null);
  // What MusicBrainz said, and for which name, so an answer for one artist is never shown for another.
  const [mb, setMb] = useState<{ name: string; state: 'done' | 'failed'; artist: MusicBrainzArtist | null } | null>(null);
  const [mbTry, setMbTry] = useState(0);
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

  // MusicBrainz gives the id that past shows are looked up by. It is often too busy to answer, so
  // the outcome is kept: the page can say the lookup failed, and offer to try again, instead of
  // saying there are no past shows.
  const name = artist?.name;
  useEffect(() => {
    if (!name) return;
    let cancelled = false;
    searchMbArtist(name)
      .then((found) => { if (!cancelled) setMb({ name, state: 'done', artist: found }); })
      .catch(() => { if (!cancelled) setMb({ name, state: 'failed', artist: null }); });
    return () => { cancelled = true; };
  }, [name, mbTry]);
  const retryMb = useCallback(() => { setMb(null); setMbTry((n) => n + 1); }, []);
  const answered = mb && mb.name === name ? mb : null;
  const mbArtist = answered?.artist ?? null;
  const mbState = answered ? answered.state : 'loading';

  return { artist, mbArtist, mbState, retryMb, discogsInfo, geniusInfo, isLoading, error };
}
