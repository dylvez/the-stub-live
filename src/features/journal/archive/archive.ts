// "Download my archive": everything a person has put in their Showbook, as files they can keep
// without the app. Pure: no Firestore, no Storage, no DOM. The screen fetches and saves.
//
// The data download holds every show as JSON (complete) and CSV (one row per show, for a
// spreadsheet), and a README saying what is where. Photos are separate downloads, one year at
// a time, because a whole archive of photos can be hundreds of megabytes.
//
// Only the owner's own photos are included. Posters and review pictures are other people's
// work: their links and credits are in the JSON, the pictures are not.

import type { StubPhoto, StubRecord } from '@/types';
import { toCsv } from '@/utils/csv';
import { chronological, stubShowDate } from '../lib/dates';
import { flatSongs } from '../lib/setlist';

/** A Firestore value made plain: Timestamps become ISO strings, everything else is copied. */
export function plain(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === 'object') {
    const maybe = value as { toDate?: unknown; seconds?: unknown; nanoseconds?: unknown };
    if (typeof maybe.toDate === 'function') return (maybe.toDate as () => Date)().toISOString();
    if (typeof maybe.seconds === 'number' && typeof maybe.nanoseconds === 'number' && Object.keys(value).length === 2) {
      return new Date(maybe.seconds * 1000).toISOString();
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

/** Every show, oldest first, as plain JSON text. */
export function archiveJson(stubs: readonly StubRecord[], exportedAt: Date): string {
  return JSON.stringify({
    app: 'The Stub Live',
    exportedAt: exportedAt.toISOString(),
    showCount: stubs.length,
    shows: chronological(stubs).map((s) => plain(s)),
  }, null, 2);
}

const CSV_COLUMNS = [
  'Date', 'Artist', 'Venue', 'City', 'State', 'Country', 'Status', 'Visibility', 'Rating',
  'Genre', 'Went with', 'Highlights', 'Standout song', 'Setlist', 'Story', 'Private notes',
  'Photos', 'Setlist link', 'Show id',
] as const;

/** One row per show, oldest first, for a spreadsheet. */
export function archiveCsv(stubs: readonly StubRecord[]): string {
  const rows = chronological(stubs).map((s) => [
    stubShowDate(s),
    s.artistName,
    s.venueName,
    s.city,
    s.state,
    s.country ?? 'US',
    s.status ?? 'attended',
    s.visibility,
    s.rating ?? '',
    s.genre,
    (s.companions ?? []).join('; '),
    (s.highlights ?? []).join('; '),
    s.standoutSong,
    flatSongs(s.setlist).map((song) => song.title).join(' / '),
    s.narrative?.body,
    s.privateNotes,
    ownPhotos(s).length,
    s.setlist?.url,
    s.id,
  ]);
  // A byte-order mark so spreadsheet apps read the file as UTF-8 (accents, "Sigur Rós").
  return '﻿' + toCsv([CSV_COLUMNS, ...rows]);
}

/** The README that comes first in the data download. */
export function archiveReadme(stubs: readonly StubRecord[], exportedAt: Date): string {
  const photos = stubs.reduce((n, s) => n + ownPhotos(s).length, 0);
  return [
    'Your Showbook, from The Stub Live',
    `Downloaded ${exportedAt.toISOString().slice(0, 10)}: ${stubs.length} ${stubs.length === 1 ? 'show' : 'shows'}.`,
    '',
    'showbook.csv   One row per show, for a spreadsheet. Oldest first.',
    'showbook.json  Everything about every show, including setlists, ratings, notes and',
    '               the credits and links for posters and review pictures.',
    '',
    photos > 0
      ? `Your ${photos} photos are not in this file. Download them a year at a time from your profile.`
      : 'You have no photos of your own in the app.',
    '',
    'This includes private notes and who you went with. Keep it somewhere private.',
    '',
  ].join('\r\n');
}

/** The owner's own photos on a show: ones stored in the app, not posters or review pictures. */
export function ownPhotos(stub: Pick<StubRecord, 'photos'>): StubPhoto[] {
  return (stub.photos ?? []).filter((p) => typeof p.storageRef === 'string' && p.storageRef.trim() !== '');
}

/** A safe piece of a file name: plain letters and digits, dashes between words. */
export function fileSlug(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'show';
}

export interface PhotoFile {
  /** Where it goes in the zip, e.g. "2026-11-22 sts9/01.jpg". */
  path: string;
  storageRef: string;
}

/** Years that have photos, newest first, with how many photos each. */
export function photoYears(stubs: readonly StubRecord[]): { year: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const s of stubs) {
    const n = ownPhotos(s).length;
    const year = stubShowDate(s).slice(0, 4);
    if (n > 0 && year) counts.set(year, (counts.get(year) ?? 0) + n);
  }
  return [...counts].map(([year, count]) => ({ year, count })).sort((a, b) => b.year.localeCompare(a.year));
}

/** The photos to fetch for one year, each with its place in the zip. */
export function photoFilesFor(stubs: readonly StubRecord[], year: string): PhotoFile[] {
  const files: PhotoFile[] = [];
  const folders = new Set<string>();
  for (const s of chronological(stubs)) {
    const day = stubShowDate(s);
    if (day.slice(0, 4) !== year) continue;
    const photos = ownPhotos(s);
    if (photos.length === 0) continue;
    // Two shows on one day by the same act still get their own folders.
    let folder = `${day} ${fileSlug(s.artistName)}`;
    for (let i = 2; folders.has(folder); i += 1) folder = `${day} ${fileSlug(s.artistName)} ${i}`;
    folders.add(folder);
    photos.forEach((p, i) => {
      const ext = /\.(jpe?g|png|webp|heic|gif)$/i.exec(p.storageRef!)?.[1]?.toLowerCase().replace('jpeg', 'jpg') ?? 'jpg';
      files.push({ path: `${folder}/${String(i + 1).padStart(2, '0')}.${ext}`, storageRef: p.storageRef! });
    });
  }
  return files;
}
