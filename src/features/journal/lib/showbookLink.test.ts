import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import { buttonStateFor, findInShowbook, goingStub, nextShow, showsAtVenue, showsWithArtist, splitByStatus, wasThereUrl, type ShowPrefill } from './showbookLink';

const stub = (id: string, artistName: string, showDate: string, extra: Partial<StubRecord> = {}): StubRecord => ({
  id, userId: 'u', artistName, venueName: 'The National', date: '', showDate, status: 'attended', visibility: 'private', createdAt: '', updatedAt: '', ...extra,
} as StubRecord);

const mine: StubRecord[] = [
  stub('a', 'Phish', '2026-10-06', { venueName: 'Allianz Amphitheater' }),
  stub('b', 'Thundercat', '2023-08-05', { eventId: 'tm-123' }),
  stub('c', 'Julian Lage Trio', '2024-02-01', { venueName: "Brown's Island" }),
  stub('d', 'Fonville + Fribush / Charlie Hunter', '2026-01-23'),
  stub('e', 'Cory Henry', '2027-02-10', { status: 'going' }),
  stub('f', 'Thundercat', '2027-03-01', { status: 'going', venueId: 'tm-venue-9' }),
];
const show = (extra: Partial<ShowPrefill>): ShowPrefill => ({ artistName: 'Nobody', venueName: 'Somewhere', showDate: '2026-12-03', ...extra });

describe('findInShowbook', () => {
  it('finds a show by its event id, whatever the date says', () => {
    expect(findInShowbook(mine, show({ eventId: 'tm-123', showDate: '2023-08-06' }))?.id).toBe('b');
  });

  it('finds a show by the same act on the same day, however the name is typed', () => {
    expect(findInShowbook(mine, show({ artistName: 'Julian Lage', showDate: '2024-02-01' }))?.id).toBe('c');
    expect(findInShowbook(mine, show({ artistName: 'Charlie Hunter', showDate: '2026-01-23' }))?.id).toBe('d');
  });

  it('keeps the next night of a run as a different show', () => {
    expect(findInShowbook(mine, show({ artistName: 'Phish', showDate: '2026-10-07' }))).toBeNull();
  });

  it('ignores made-up ids from hand-entered shows', () => {
    const withManual = [stub('m', 'Someone', '2020-01-01', { eventId: 'manual-1' })];
    expect(findInShowbook(withManual, show({ eventId: 'manual-1', artistName: 'Other', showDate: '2021-01-01' }))).toBeNull();
  });
});

describe('buttonStateFor', () => {
  const today = '2026-12-03';
  it('says "In your Showbook" for a show you have', () => {
    expect(buttonStateFor(mine, show({ artistName: 'Phish', showDate: '2026-10-06' }), today)).toEqual({ kind: 'in-showbook', stub: mine[0] });
  });
  it('offers "I\'m going" for today or later, and "I was there" for a day gone by', () => {
    expect(buttonStateFor(mine, show({ showDate: today }), today).kind).toBe('going');
    expect(buttonStateFor(mine, show({ showDate: '2027-01-01' }), today).kind).toBe('going');
    expect(buttonStateFor(mine, show({ showDate: '2026-12-02' }), today).kind).toBe('was-there');
  });
});

describe('goingStub', () => {
  const now = new Date('2026-12-03T15:00:00Z');
  it('holds everything the screen knew, private, and dated at noon UTC on the show day', () => {
    const s = goingStub(show({ artistName: ' Thundercat ', venueName: 'The National', showDate: '2027-03-01', eventId: 'tm-9', artistId: 'tm-artist-1', venueId: 'tm-venue-9', artistImage: 'https://x/a.jpg', city: 'Richmond', state: 'va', genre: 'Funk', lat: 37.5, lng: -77.4 }), 'u1', 'stub-1', now);
    expect(s).toMatchObject({
      id: 'stub-1', userId: 'u1', eventId: 'tm-9', artistIds: ['tm-artist-1'], artistName: 'Thundercat', venueId: 'tm-venue-9', venueName: 'The National',
      showDate: '2027-03-01', date: '2027-03-01T12:00:00.000Z', city: 'Richmond', state: 'VA', genre: 'Funk', geo: { lat: 37.5, lng: -77.4 },
      status: 'going', visibility: 'private', photos: [], photoCount: 0,
    });
  });
  it('leaves out what it does not know, and never stores a made-up event id', () => {
    const s = goingStub(show({ eventId: 'manual-5', lat: 0, lng: 0 }), 'u1', 'stub-2', now);
    for (const key of ['eventId', 'geo', 'city', 'state', 'genre', 'artistImage']) expect(s).not.toHaveProperty(key);
    expect(s.artistIds).toEqual([]);
  });
});

describe('wasThereUrl', () => {
  it('carries the day as the day at the venue, and what else is known', () => {
    const url = new URL(wasThereUrl(show({ artistName: 'Phish', venueName: 'MSG', showDate: '2025-12-31', eventId: 'tm-1', city: 'New York', state: 'NY', genre: 'Rock' })), 'http://x');
    expect(url.pathname).toBe('/create');
    expect(Object.fromEntries(url.searchParams)).toEqual({ artist: 'Phish', venue: 'MSG', day: '2025-12-31', eventId: 'tm-1', city: 'New York', state: 'NY', genre: 'Rock' });
  });
});

describe('your history', () => {
  it('finds your shows with an artist, the way the archive counts acts', () => {
    expect(showsWithArtist(mine, 'Thundercat').map((s) => s.id)).toEqual(['b', 'f']);
    expect(showsWithArtist(mine, 'Julian Lage').map((s) => s.id)).toEqual(['c']);
    expect(showsWithArtist(mine, 'Charlie Hunter').map((s) => s.id)).toEqual(['d']);
    expect(showsWithArtist(mine, '').length).toBe(0);
  });

  it('finds your shows at a venue by id or by name, however typed', () => {
    expect(showsAtVenue(mine, 'Browns Island').map((s) => s.id)).toEqual(['c']);
    expect(showsAtVenue(mine, 'National').map((s) => s.id)).toEqual(['b', 'd', 'e', 'f']);
    expect(showsAtVenue(mine, 'Somewhere else', 'tm-venue-9').map((s) => s.id)).toEqual(['f']);
  });

  it('splits seen from still to come, and finds the next one', () => {
    const { seen, upcoming } = splitByStatus(showsWithArtist(mine, 'Thundercat'), '2026-12-03');
    expect(seen.map((s) => s.id)).toEqual(['b']);
    expect(upcoming.map((s) => s.id)).toEqual(['f']);
    expect(nextShow(mine, '2026-12-03')?.id).toBe('e');
    expect(nextShow(mine, '2027-02-11')?.id).toBe('f');
    expect(nextShow(mine, '2027-04-01')).toBeNull();
  });
});
