// What The Roadie is told about your Showbook when you allow it: counts and names only.
// Never private notes, never who came, never photos, never links. Pure.

import type { StubRecord } from '@/types';
import { artistKeys, artistLabel } from './artists';
import { chronological, stubShowDate } from './dates';

export interface RoadieHistory {
  shows: number;
  artists: { name: string; count: number }[];
  genres: { name: string; count: number }[];
  venues: { name: string; count: number }[];
  going: { artist: string; venue: string; date: string }[];
}

function top(counts: Map<string, number>, limit: number): { name: string; count: number }[] {
  return Array.from(counts, ([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export function roadieHistory(stubs: readonly StubRecord[], today: string): RoadieHistory {
  const attended = chronological(stubs.filter((s) => s.status !== 'going'));
  const names = attended.map((s) => s.artistName);
  const artists = new Map<string, number>();
  const genres = new Map<string, number>();
  const venues = new Map<string, number>();
  for (const s of attended) {
    for (const key of new Set(artistKeys(s.artistName))) {
      const label = artistLabel(key, names);
      artists.set(label, (artists.get(label) ?? 0) + 1);
    }
    if (s.genre?.trim()) genres.set(s.genre.trim(), (genres.get(s.genre.trim()) ?? 0) + 1);
    if (s.venueName?.trim()) venues.set(s.venueName.trim(), (venues.get(s.venueName.trim()) ?? 0) + 1);
  }
  const going = chronological(stubs.filter((s) => s.status === 'going' && stubShowDate(s) >= today))
    .slice(0, 10)
    .map((s) => ({ artist: s.artistName, venue: s.venueName, date: stubShowDate(s) }));
  return { shows: attended.length, artists: top(artists, 15), genres: top(genres, 8), venues: top(venues, 8), going };
}
