// Turning a reviewed import row into a stub. Pure.

import type { StubRecord, StubSetlist } from '@/types';
import { noonUtc } from '../lib/dates';
import { findSameShow, type ShowLike } from '../lib/duplicates';
import { fold } from '../lib/filters';
import type { Candidate } from './match';
import type { ImportRow, ImportSource } from './types';

/** What a row will become, after combining what was typed with the chosen match. */
export interface Resolved {
  artistName: string;
  /** "YYYY-MM-DD", or null when neither the row nor a chosen match has a date. */
  showDate: string | null;
  venueName: string;
  city?: string;
  state?: string;
  country?: string;
  geo?: { lat: number; lng: number };
  genre?: string;
  companions: string[];
  setlist?: StubSetlist;
  confidence: 'exact' | 'likely' | 'unmatched';
  chosen: Candidate | null;
}

/** A stub ready to save. Dates are plain Dates; Firestore stores them as Timestamps. */
export type NewStub = Omit<StubRecord, 'date' | 'createdAt' | 'updatedAt'> & { date: Date; createdAt: Date; updatedAt: Date };

export function chosenCandidate(row: ImportRow): Candidate | null {
  return row.choice >= 0 ? row.candidates[row.choice] ?? null : null;
}

/**
 * Combine a row with its chosen match. What the person typed always wins: a match only fills
 * in what they left out. The place details of a match (state, country, map position) are used
 * only when its city is the city being saved.
 */
export function resolveRow(row: ImportRow): Resolved {
  const chosen = chosenCandidate(row);
  const city = row.city ?? chosen?.city ?? undefined;
  const sameCity = !!chosen && !!city && fold(city) === fold(chosen.city);
  const state = row.state ?? (sameCity ? chosen?.state : undefined);
  const setlist: StubSetlist | undefined = chosen && chosen.sets.length > 0
    ? {
        sets: chosen.sets,
        // setlist.fm's name for the act, kept when it is not what was typed.
        ...(chosen.artist && fold(chosen.artist) !== fold(row.artist) ? { artist: chosen.artist } : {}),
        source: 'setlistfm',
        setlistfmId: chosen.setlistfmId,
        ...(chosen.url ? { url: chosen.url } : {}),
      }
    : undefined;
  return {
    artistName: row.artist,
    showDate: row.date ?? chosen?.date ?? null,
    venueName: row.venue ?? chosen?.venue ?? 'Unknown Venue',
    ...(city ? { city } : {}),
    ...(state ? { state } : {}),
    ...(sameCity && chosen?.country ? { country: chosen.country } : {}),
    ...(sameCity && chosen?.geo ? { geo: chosen.geo } : {}),
    ...(row.genre ? { genre: row.genre } : {}),
    companions: row.companions ?? [],
    ...(setlist ? { setlist } : {}),
    confidence: !chosen ? 'unmatched' : row.status === 'exact' && row.choice === 0 ? 'exact' : 'likely',
    chosen,
  };
}

/** A row can be saved once it has a date, from the person or from a chosen match. */
export function canSave(row: ImportRow): boolean {
  return row.status !== 'pending' && resolveRow(row).showDate !== null;
}

/** The existing stub that is the same show as this row, if there is one. */
export function duplicateOf<T extends ShowLike>(row: ImportRow, existing: readonly T[]): T | null {
  const { showDate, artistName } = resolveRow(row);
  return showDate ? findSameShow({ artistName, showDate }, existing) : null;
}

/**
 * Whether a row is ticked to be saved. Until the person decides, a row is included when it
 * can be saved and is not already in the archive.
 */
export function isIncluded<T extends ShowLike>(row: ImportRow, existing: readonly T[]): boolean {
  if (!canSave(row)) return false;
  return row.include ?? !duplicateOf(row, existing);
}

export function stubIdFor(batchId: string, rowKey: number): string {
  return `imp-${batchId}-${rowKey}`;
}

/** Build the stub for a row. Returns null when the row has no date. */
export function buildStub(
  row: ImportRow,
  context: { uid: string; batchId: string; source: ImportSource; now: Date },
): NewStub | null {
  const resolved = resolveRow(row);
  if (!resolved.showDate) return null;
  return {
    id: stubIdFor(context.batchId, row.key),
    userId: context.uid,
    artistName: resolved.artistName,
    venueName: resolved.venueName,
    date: noonUtc(resolved.showDate),
    showDate: resolved.showDate,
    ...(resolved.genre ? { genre: resolved.genre } : {}),
    ...(resolved.city ? { city: resolved.city } : {}),
    ...(resolved.state ? { state: resolved.state } : {}),
    ...(resolved.country ? { country: resolved.country } : {}),
    ...(resolved.geo ? { geo: resolved.geo } : {}),
    companions: resolved.companions,
    highlights: [],
    photos: [],
    photoCount: 0,
    ...(resolved.setlist ? { setlist: resolved.setlist } : {}),
    import: { source: context.source, sourceId: String(row.key), batchId: context.batchId, confidence: resolved.confidence },
    status: 'attended',
    visibility: 'private',
    reactions: [],
    comments: [],
    shares: 0,
    createdAt: context.now,
    updatedAt: context.now,
  };
}

/** True when a stub has not been changed since the import created it. */
export function untouchedSinceImport(stub: Pick<StubRecord, 'createdAt' | 'updatedAt'>): boolean {
  const millis = (value: StubRecord['createdAt']): number =>
    (typeof value === 'string' ? new Date(value).getTime() : value.toMillis());
  return millis(stub.createdAt) === millis(stub.updatedAt);
}
