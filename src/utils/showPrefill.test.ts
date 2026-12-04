import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import type { ArtistData, EventData, VenueData } from '@/types';
import { prefillFromCard, prefillFromEvent, prefillFromSetlist } from './showPrefill';

const artist = { id: 'tm-artist-1', name: 'Thundercat', genres: ['R&B', 'Funk'], images: { primary: 'https://x/t.jpg', gallery: [] } } as unknown as ArtistData;
const venue = { id: 'tm-venue-1', name: 'The National', city: 'Richmond', state: 'VA', lat: 37.54, lng: -77.44 } as unknown as VenueData;

describe('prefillFromEvent', () => {
  it('takes the day on the local calendar, and the place and genre the listing knows', () => {
    const event = { id: 'tm-ev-1', date: Timestamp.fromDate(new Date(2027, 2, 1, 20, 0)) } as unknown as EventData;
    expect(prefillFromEvent(event, artist, venue)).toEqual({
      artistName: 'Thundercat', venueName: 'The National', showDate: '2027-03-01', eventId: 'tm-ev-1', artistId: 'tm-artist-1', venueId: 'tm-venue-1',
      artistImage: 'https://x/t.jpg', city: 'Richmond', state: 'VA', genre: 'R&B', lat: 37.54, lng: -77.44,
    });
  });

  it('reads an event handed over in router state, whose Timestamp is now a plain object', () => {
    const plain = { ...Timestamp.fromDate(new Date(2027, 2, 1, 20, 0)) };
    const event = { id: 'tm-ev-1', date: { seconds: plain.seconds, nanoseconds: plain.nanoseconds } } as unknown as EventData;
    expect(prefillFromEvent(event, artist, venue).showDate).toBe('2027-03-01');
  });

  it('gives no day, rather than crashing, when the event has none', () => {
    const event = { id: 'tm-ev-1' } as unknown as EventData;
    expect(prefillFromEvent(event, artist, venue).showDate).toBe('');
  });
});

describe('prefillFromCard', () => {
  it('works from a feed card\'s plain fields', () => {
    const p = prefillFromCard({ artistName: 'Phish', venueName: 'MSG', date: new Date(2026, 11, 31, 20), eventId: 'tm-2', genres: ['Rock'] });
    expect(p).toMatchObject({ artistName: 'Phish', venueName: 'MSG', showDate: '2026-12-31', eventId: 'tm-2', genre: 'Rock' });
    expect(p).not.toHaveProperty('lat');
  });
});

describe('prefillFromSetlist', () => {
  it('turns setlist.fm\'s DD-MM-YYYY into the show day directly, with no time zone in between', () => {
    const p = prefillFromSetlist({ id: 'sfm1', url: 'https://www.setlist.fm/x', date: '05-08-2023', artistName: 'Thundercat', venueName: 'Newport Jazz Festival', venueCity: 'Newport', songs: [{ title: 'Them Changes', encore: false, isCover: false }] }, artist);
    expect(p.showDate).toBe('2023-08-05');
    expect(p.setlist).toEqual({ id: 'sfm1', url: 'https://www.setlist.fm/x', songs: [{ title: 'Them Changes', encore: false, isCover: false }] });
    expect(p).toMatchObject({ venueName: 'Newport Jazz Festival', city: 'Newport', artistId: 'tm-artist-1' });
  });
});
