// Small pieces the admin's forms share: reading what was typed, and the words for a source's
// kind and status.

import type { SourceStatus } from '@/types/admin';

/** "37.5617, -77.4693" (as Google Maps copies it) as a position, or null. */
export function parsePosition(value: string): { lat: number; lng: number } | null {
  const match = /^\s*\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?\s*$/.exec(value);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** The lines of a text box, trimmed, without empties or repeats. */
export function lines(value: string): string[] {
  return [...new Set(value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];
}

/** How a source is read, in words. */
export function kindWords(kind: string): string {
  if (kind === 'jsonld-pages') return 'One page per show, each carrying show details';
  if (kind === 'event-data') return 'One page per show, each with a block of show details';
  if (kind === 'jsonld-list') return 'One page carrying every show’s details';
  if (kind === 'squarespace') return 'A Squarespace calendar';
  if (kind === 'reveler') return 'A reader written for this site';
  return 'Not known';
}

export const STATUS_WORDS: Record<SourceStatus, string> = {
  live: 'Live',
  trial: 'On trial',
  paused: 'Paused',
};

/** What a status means for the people using the app. */
export function statusMeaning(status: SourceStatus, regionLive: boolean): string {
  if (status === 'paused') return 'Not being read. Its shows are out of the app.';
  if (status === 'trial') return 'Read on schedule. Only admins can see its shows.';
  return regionLive ? 'Read on schedule. Its shows are in the app.' : 'Read on schedule. Its shows join the app when this region goes live.';
}

/** The time zones offered for a region. Any other is typed by its name. */
export const TIME_ZONES: { value: string; label: string }[] = [
  { value: 'America/New_York', label: 'Eastern (America/New_York)' },
  { value: 'America/Chicago', label: 'Central (America/Chicago)' },
  { value: 'America/Denver', label: 'Mountain (America/Denver)' },
  { value: 'America/Phoenix', label: 'Arizona (America/Phoenix)' },
  { value: 'America/Los_Angeles', label: 'Pacific (America/Los_Angeles)' },
  { value: 'America/Anchorage', label: 'Alaska (America/Anchorage)' },
  { value: 'Pacific/Honolulu', label: 'Hawaii (Pacific/Honolulu)' },
];

/** Whether a source reads one page per show, found under the start of an address. */
export function readsPages(kind: string | null | undefined): boolean {
  return kind === 'jsonld-pages' || kind === 'event-data';
}

