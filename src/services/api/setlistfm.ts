// setlist.fm API client (uses Vite proxy for CORS)

import { apiFetch, apiKeys, isSetlistFmConfigured } from './config';
import { cacheGet, cacheSet, CacheTTL } from './cache';
import type { SetlistSong } from '@/types';
import {
  candidateFromSetlistFm, sfmDate, type Candidate, type SetlistQuery, type SfmSetlist as RawSetlist,
} from '@/features/journal/import/match';

const PROXY_BASE = '/api/setlistfm/rest/1.0';

interface SfmSong {
  name: string;
  info?: string;
  cover?: { name: string };
}

interface SfmSet {
  song: SfmSong[];
  encore?: number;
}

interface SfmSetlist {
  id: string;
  url?: string;
  eventDate: string;
  artist: { name: string; mbid: string };
  venue: { name: string; city: { name: string; state?: string; country: { code: string } } };
  sets: { set: SfmSet[] };
}

export interface SetlistResult {
  id: string;
  url?: string;
  date: string;
  artistName?: string;
  venueName: string;
  venueCity: string;
  songs: SetlistSong[];
}

/** Convert a raw setlist.fm setlist into our SetlistResult shape */
function mapSetlist(s: SfmSetlist): SetlistResult {
  return {
    id: s.id,
    url: s.url,
    date: s.eventDate,
    artistName: s.artist.name,
    venueName: s.venue.name,
    venueCity: `${s.venue.city.name}${s.venue.city.state ? `, ${s.venue.city.state}` : ''}`,
    songs: s.sets.set.flatMap((set) =>
      set.song.map((song) => ({
        title: song.name,
        encore: !!set.encore,
        notes: song.info,
        isCover: !!song.cover,
        originalArtist: song.cover?.name,
      }))
    ),
  };
}

/** Fetch raw setlists from a setlist.fm endpoint */
async function fetchSetlists(path: string): Promise<SfmSetlist[]> {
  if (!isSetlistFmConfigured) return [];

  const data = await apiFetch<{ setlist: SfmSetlist[] }>(
    `${PROXY_BASE}${path}`,
    {
      headers: {
        'x-api-key': apiKeys.setlistfm!,
        'Accept': 'application/json',
      },
    }
  );

  return data?.setlist ?? [];
}

/** Search setlists by artist name — returns past shows with venue/date/setlist data */
export async function searchSetlists(artistName: string, limit = 10): Promise<SetlistResult[]> {
  if (!isSetlistFmConfigured) return [];

  const cacheKey = `setlistfm:search:${artistName.toLowerCase()}`;
  const cached = cacheGet<SetlistResult[]>(cacheKey, true);
  if (cached) return cached;

  const raw = await fetchSetlists(`/search/setlists?artistName=${encodeURIComponent(artistName)}&p=1`);
  const results = raw.slice(0, limit).map(mapSetlist);

  cacheSet(cacheKey, results, CacheTTL.SETLISTFM, true);
  return results;
}

/** Search setlists by venue name — returns past shows at that venue */
export async function searchSetlistsByVenue(venueName: string, limit = 15): Promise<SetlistResult[]> {
  if (!isSetlistFmConfigured) return [];

  const cacheKey = `setlistfm:venue:${venueName.toLowerCase()}`;
  const cached = cacheGet<SetlistResult[]>(cacheKey, true);
  if (cached) return cached;

  const raw = await fetchSetlists(`/search/setlists?venueName=${encodeURIComponent(venueName)}&p=1`);
  const results = raw.slice(0, limit).map(mapSetlist);

  cacheSet(cacheKey, results, CacheTTL.SETLISTFM, true);
  return results;
}

/** Get setlists for a specific artist by MusicBrainz ID */
export async function getArtistSetlists(mbid: string, limit = 5): Promise<SetlistResult[]> {
  if (!isSetlistFmConfigured) return [];

  const cacheKey = `setlistfm:${mbid}`;
  const cached = cacheGet<SetlistResult[]>(cacheKey, true);
  if (cached) return cached;

  const raw = await fetchSetlists(`/artist/${mbid}/setlists?p=1`);
  const results = raw
    .filter((s) => s.sets.set.length > 0)
    .slice(0, limit)
    .map(mapSetlist);

  cacheSet(cacheKey, results, CacheTTL.SETLISTFM, true);
  return results;
}

/**
 * Find shows for the import: an artist on a date, in a year, or (with neither) their recent
 * shows. Throws when the lookup fails, so the caller can tell "nothing found" from "could not
 * ask". Not cached: each row of an import is looked up once and its answer is saved with it.
 */
export async function findSetlists(query: SetlistQuery): Promise<Candidate[]> {
  if (!isSetlistFmConfigured) throw new Error('setlist.fm is not set up for this app.');
  const params = new URLSearchParams({ artistName: query.artistName, p: '1' });
  if (query.date) params.set('date', sfmDate(query.date));
  else if (query.year) params.set('year', query.year);
  if (query.cityName) params.set('cityName', query.cityName);
  if (query.stateCode) params.set('stateCode', query.stateCode);
  const raw = await fetchSetlists(`/search/setlists?${params.toString()}`) as unknown as RawSetlist[];
  return raw.map(candidateFromSetlistFm).filter((c): c is Candidate => c !== null);
}
