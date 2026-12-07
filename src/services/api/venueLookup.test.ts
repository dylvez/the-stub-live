import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import type { VenueData } from '@/types';
import { lookUpVenue } from './venueLookup';

const venue = (id: string, extra: Partial<VenueData> = {}): VenueData => ({
  id, name: 'A Hall', address: '', city: 'Richmond', state: 'VA', lat: 37.5, lng: -77.4, venueType: 'club',
  images: { primary: '', gallery: [] }, externalIds: {}, accessibility: { wheelchairAccessible: false, assistiveListening: false },
  stats: { totalShowsTracked: 0, topArtists: [], genreBreakdown: [] }, lastUpdated: Timestamp.fromMillis(0), ...extra,
});
const offline = async (): Promise<never> => { throw new TypeError('Failed to fetch'); };
const none = async (): Promise<null> => null;

describe('a venue not seen in this browser yet', () => {
  it('is asked of Ticketmaster by its own id, without the app\'s "tm-"', async () => {
    const asked: string[] = [];
    const found = await lookUpVenue('tm-Z7r9jZaeES', {
      ticketmaster: async (tmId) => { asked.push(tmId); return venue('tm-Z7r9jZaeES', { address: '2729 W Broad St', images: { primary: 'https://tm.test/stock.jpg', gallery: [] } }); },
      stored: none,
    });
    expect(asked).toEqual(['Z7r9jZaeES']);
    expect(found).toMatchObject({ failed: false, venue: { id: 'tm-Z7r9jZaeES', address: '2729 W Broad St' } });
  });

  it('puts Ticketmaster\'s record together with the stored one, keeping the room\'s own picture', async () => {
    const fromTm = venue('tm-1', { address: '2729 W Broad St', images: { primary: 'https://tm.test/stock.jpg', gallery: [] } });
    const fromSite = venue('tm-1', { address: '', images: { primary: 'https://files.test/own.jpg', gallery: [] }, ownPicture: { url: 'https://files.test/own.jpg', credit: 'Someone' } });
    const { venue: found } = await lookUpVenue('tm-1', { ticketmaster: async () => fromTm, stored: async () => fromSite });
    expect(found).toMatchObject({ address: '2729 W Broad St', images: { primary: 'https://files.test/own.jpg' }, ownPicture: { credit: 'Someone' } });
  });

  it('is found from the stored shows alone when Ticketmaster is down, or not set up', async () => {
    const fromSite = venue('tm-1', { name: 'The Camel' });
    expect(await lookUpVenue('tm-1', { ticketmaster: offline, stored: async () => fromSite })).toMatchObject({ failed: false, venue: { name: 'The Camel' } });
    expect(await lookUpVenue('tm-1', { stored: async () => fromSite })).toMatchObject({ failed: false, venue: { name: 'The Camel' } });
  });

  it('is a venue known only from its own website, by the stored shows', async () => {
    const asked: string[] = [];
    const found = await lookUpVenue('vv-venue-gallery5', { ticketmaster: async () => { asked.push('ticketmaster'); return null; }, stored: async (id) => { asked.push(id); return venue(id); } });
    expect(asked).toEqual(['vv-venue-gallery5']);
    expect(found.venue?.id).toBe('vv-venue-gallery5');
  });

  it('says "not found" when nobody knows it, and "could not be loaded" only when nobody could be reached', async () => {
    expect(await lookUpVenue('tm-gone', { ticketmaster: none, stored: none })).toEqual({ venue: null, failed: false });
    expect(await lookUpVenue('tm-1', { ticketmaster: offline, stored: offline })).toEqual({ venue: null, failed: true });
    expect(await lookUpVenue('vv-venue-x', { ticketmaster: none, stored: offline })).toEqual({ venue: null, failed: true });
  });

  it('takes Ticketmaster failing for an id it does not know as "not found", when the database answered', async () => {
    // A browser sees Ticketmaster's "no such venue" as a failed request.
    expect(await lookUpVenue('tm-NotARealVenue123', { ticketmaster: offline, stored: none })).toEqual({ venue: null, failed: false });
  });

  it('never shows another venue\'s record, and does not try ids it cannot look up', async () => {
    expect(await lookUpVenue('tm-1', { ticketmaster: async () => venue('tm-2'), stored: none })).toEqual({ venue: null, failed: false });
    let asked = false;
    const ask = async (): Promise<null> => { asked = true; return null; };
    expect(await lookUpVenue('bit-venue-a-hall', { ticketmaster: ask, stored: ask })).toEqual({ venue: null, failed: false });
    expect(asked).toBe(false);
  });
});

describe('Ticketmaster\'s addresses', () => {
  it('lose doubled spaces and a trailing comma', async () => {
    const { tidyAddress } = await import('./ticketmaster');
    expect(tidyAddress('2729 W Broad St,')).toBe('2729 W Broad St');
    expect(tidyAddress('1332  West Burnside St')).toBe('1332 West Burnside St');
    expect(tidyAddress(undefined)).toBe('');
  });
});
