import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import type { StubRecord } from '@/types';
import { archiveCsv, archiveJson, archiveReadme, fileSlug, ownPhotos, photoFilesFor, photoYears, plain } from './archive';

const stub = (over: Partial<StubRecord>): StubRecord => ({
  id: 's1', userId: 'u1', artistName: 'Test Band', venueName: 'The Hall', date: '2025-05-01T12:00:00Z',
  showDate: '2025-05-01', visibility: 'private', createdAt: '2025-05-02T00:00:00Z', updatedAt: '2025-05-02T00:00:00Z',
  ...over,
} as StubRecord);

const photo = (ref: string) => ({ url: `https://x.test/${ref}`, storageRef: ref });

describe('plain', () => {
  it('turns Timestamps, and their plain-object form, into ISO strings, deep inside', () => {
    const ts = Timestamp.fromDate(new Date('2025-05-01T12:00:00Z'));
    expect(plain({ a: ts, b: [{ c: { seconds: ts.seconds, nanoseconds: 0 } }], d: 'x' })).toEqual({
      a: '2025-05-01T12:00:00.000Z', b: [{ c: '2025-05-01T12:00:00.000Z' }], d: 'x',
    });
  });
});

describe('the data download', () => {
  const shows = [
    stub({ id: 'b', showDate: '2025-06-01', artistName: 'Later Band' }),
    stub({
      id: 'a', showDate: '2024-03-02', artistName: '=Sum Band', rating: 4, companions: ['Jordan', 'Jamie'],
      setlist: { source: 'user', songs: [{ title: 'One', encore: false, isCover: false }, { title: 'Two', encore: true, isCover: false }] },
      narrative: { body: 'Loud, "great".' }, privateNotes: 'row 3', photos: [photo('users/u1/stubs/a/p1.jpg')],
    }),
  ];

  it('lists every show oldest first in the JSON, with the count', () => {
    const data = JSON.parse(archiveJson(shows, new Date('2026-01-01T00:00:00Z')));
    expect(data.showCount).toBe(2);
    expect(data.shows.map((s: StubRecord) => s.id)).toEqual(['a', 'b']);
    expect(data.exportedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('writes one CSV row per show, quoted, with formulas defused and UTF-8 marked', () => {
    const csv = archiveCsv(shows);
    expect(csv.startsWith('﻿"Date","Artist"')).toBe(true);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(`"2024-03-02","'=Sum Band","The Hall"`);
    expect(lines[1]).toContain('"Jordan; Jamie"');
    expect(lines[1]).toContain('"One / Two"');
    expect(lines[1]).toContain('"Loud, ""great""."');
    expect(lines[1]).toContain('"row 3"');
  });

  it('says in the README where the photos are, and that it holds private things', () => {
    const text = archiveReadme(shows, new Date('2026-01-01T00:00:00Z'));
    expect(text).toContain('2 shows');
    expect(text).toContain('Your 1 photos are not in this file');
    expect(text).toContain('private notes');
  });
});

describe('photos', () => {
  const shows = [
    stub({ id: 'a', showDate: '2025-05-01', artistName: 'Sigur Rós', photos: [photo('users/u1/stubs/a/1.jpeg'), photo('users/u1/stubs/a/2.png')] }),
    stub({ id: 'b', showDate: '2025-05-01', artistName: 'Sigur Rós', photos: [photo('users/u1/stubs/b/1.jpg')] }),
    stub({ id: 'c', showDate: '2024-01-01', photos: [photo('users/u1/stubs/c/1.jpg'), { url: 'https://elsewhere.test/poster.jpg' }] }),
    stub({ id: 'd', showDate: '2023-01-01' }),
  ];

  it('counts only the owner\'s stored photos, never pictures from elsewhere', () => {
    expect(ownPhotos(shows[2])).toHaveLength(1);
  });

  it('lists years with photos, newest first', () => {
    expect(photoYears(shows)).toEqual([{ year: '2025', count: 3 }, { year: '2024', count: 1 }]);
  });

  it('gives each show its own folder, even two by the same act on one day', () => {
    expect(photoFilesFor(shows, '2025').map((f) => f.path)).toEqual([
      '2025-05-01 sigur-ros/01.jpg', '2025-05-01 sigur-ros/02.png', '2025-05-01 sigur-ros 2/01.jpg',
    ]);
  });

  it('makes safe file names', () => {
    expect(fileSlug('AC/DC: Live!')).toBe('ac-dc-live');
    expect(fileSlug('???')).toBe('show');
  });
});
