// What your Showbook says you like, for recommendations: the acts you have seen and the genres
// you go to. Every attended show counts, imported ones included. Pure.

import type { StubRecord } from '@/types';
import { artistKeys } from './artists';

export interface Taste {
  /** How many of your shows each act was in, by matching key. */
  artists: Map<string, number>;
  /** How many of your shows were in each genre, by lower-case name. */
  genres: Map<string, number>;
}

export function tasteOf(stubs: readonly StubRecord[]): Taste {
  const artists = new Map<string, number>();
  const genres = new Map<string, number>();
  for (const stub of stubs) {
    if (stub.status === 'going') continue;
    for (const key of new Set(artistKeys(stub.artistName))) artists.set(key, (artists.get(key) ?? 0) + 1);
    const genre = stub.genre?.trim().toLowerCase();
    if (genre) genres.set(genre, (genres.get(genre) ?? 0) + 1);
  }
  return { artists, genres };
}

/** Points for an act you have seen before: enough to put them ahead of a genre match. */
const SEEN_BEFORE = 10;

/**
 * How well an upcoming show fits your taste: a lot for an act you have seen, plus a point for
 * each of your shows in one of its genres. `genres` are the show's, in any case; `canonical`
 * turns a genre name into the one your Showbook uses, when they differ.
 */
export function tasteScore(taste: Taste, artistName: string, genres: readonly string[], canonical: (g: string) => string | undefined = () => undefined): number {
  let score = 0;
  if (artistKeys(artistName).some((k) => taste.artists.has(k))) score += SEEN_BEFORE;
  const counted = new Set<string>();
  for (const raw of genres) {
    for (const name of [raw.toLowerCase(), canonical(raw)?.toLowerCase()]) {
      if (!name || counted.has(name)) continue;
      counted.add(name);
      score += taste.genres.get(name) ?? 0;
    }
  }
  return score;
}

/**
 * The best `count` matches, then listed by date, soonest first. Picking is by score (ties go to
 * the sooner show); showing is by date, so the list reads like a calendar.
 */
export function topPicksByDate<T extends { score: number; time: number }>(scored: readonly T[], count: number): T[] {
  return [...scored]
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.time - b.time)
    .slice(0, count)
    .sort((a, b) => a.time - b.time);
}
