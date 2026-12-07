// How shows read from venues' own websites become the app's events, which lists they belong in,
// and how they merge with Ticketmaster's copy of the same show.

import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { actKey, filterVenueEvents, regionsNear, toEntities, type VenueEventDoc } from '@/services/api/venueEvents';
import { dedupeEvents } from '@/hooks/useEvents';
import { mergeVenueData } from '@/utils/entityMerge';
import type { ArtistData, EventData, VenueData } from '@/types';

const at = (iso: string): Timestamp => Timestamp.fromDate(new Date(iso));

const reveler: VenueEventDoc = {
  id: 'reveler-2026-12-04-black-janis', sourceLabel: 'revelerexperiences.com', venueKey: 'reveler',
  venueName: 'Reveler', address: '3108 W Cary St', city: 'Richmond', state: 'VA', lat: 37.55322, lng: -77.48052,
  tmVenueId: null, title: 'Black Janis', subtitle: 'Sam Reed performs Janis Joplin', headliner: 'Black Janis', support: [],
  actKeys: ['blackjanis'], tmAttractionIds: [], start: at('2026-12-05T00:30:00Z'), setTimes: ['7:30PM', '9:30PM'],
  pageUrl: 'https://revelerexperiences.com/event/black-janis-122026', ticketUrl: 'https://buytickets.at/reveler/1',
  image: 'https://img.test/tile.png', priceMin: 20, priceMax: null, soldOut: false, status: 'scheduled', genre: 'Rock + Soul',
};

const rmh: VenueEventDoc = {
  ...reveler, id: 'richmondmusichall-2026-12-08-the-test-band', sourceLabel: 'thebroadberry.com', venueKey: 'richmondmusichall',
  venueName: 'Richmond Music Hall', address: '619 E Main St', lat: 37.53922, lng: -77.43866, tmVenueId: 'tm-KovZpZA6eFIA',
  title: 'The Test Band w/ Opener', headliner: 'The Test Band', support: ['Opener'], actKeys: ['testband', 'opener'],
  tmAttractionIds: ['tm-K8vZ9171'], start: at('2026-12-09T01:00:00Z'), setTimes: undefined, genre: null,
  pageUrl: 'https://thebroadberry.com/event/test-band/', ticketUrl: 'https://www.etix.com/ticket/p/1/test',
};

describe('a stored show as the app sees it', () => {
  it('uses vv- ids where Ticketmaster has none, and carries the credit, sets and price', () => {
    const { event, artists, venue } = toEntities(reveler);
    expect(event).toMatchObject({
      id: 'vv-reveler-2026-12-04-black-janis', venueId: 'vv-venue-reveler', artistIds: ['vv-act-blackjanis'],
      ticketUrl: 'https://buytickets.at/reveler/1', priceRange: { min: 20, max: 20, currency: 'USD' },
      source: 'venue-site', setTimes: ['7:30PM', '9:30PM'],
      sourcePage: { label: 'revelerexperiences.com', url: 'https://revelerexperiences.com/event/black-janis-122026' },
    });
    expect(artists[0]).toMatchObject({ name: 'Black Janis', images: { primary: 'https://img.test/tile.png' } });
    expect(venue).toMatchObject({ id: 'vv-venue-reveler', name: 'Reveler', website: 'https://revelerexperiences.com' });
  });

  it('sits on the existing venue and artist pages when Ticketmaster knows them', () => {
    const { event, artists } = toEntities(rmh);
    expect(event.venueId).toBe('tm-KovZpZA6eFIA');
    expect(event.artistIds).toEqual(['tm-K8vZ9171', 'vv-act-opener']);
    expect(artists.map((a) => a.name)).toEqual(['The Test Band', 'Opener']);
  });

  it('matches names the way the reader does', () => {
    expect(actKey('The Test Band')).toBe('testband');
    expect(actKey('Beyoncé')).toBe('beyonce');
  });
});

describe('which lists a show belongs in', () => {
  const window = { start: new Date('2026-12-04T12:00:00Z'), end: new Date('2027-02-01T00:00:00Z') };

  it('by distance from the person, unless a venue or act is asked for', () => {
    const near = { ...window, lat: 37.54, lng: -77.44, radiusMiles: 25 };
    const far = { ...window, lat: 38.9, lng: -77.03, radiusMiles: 25 }; // Washington
    expect(filterVenueEvents([reveler, rmh], near)).toHaveLength(2);
    expect(filterVenueEvents([reveler, rmh], far)).toHaveLength(0);
    expect(filterVenueEvents([reveler, rmh], { ...far, venueId: 'vv-venue-reveler' })).toEqual([reveler]);
  });

  it('by venue, act, word, genre and date', () => {
    expect(filterVenueEvents([reveler, rmh], { ...window, venueId: 'tm-KovZpZA6eFIA' })).toEqual([rmh]);
    expect(filterVenueEvents([reveler, rmh], { ...window, artistId: 'tm-K8vZ9171' })).toEqual([rmh]);
    expect(filterVenueEvents([reveler, rmh], { ...window, artistId: 'vv-act-opener' })).toEqual([rmh]);
    expect(filterVenueEvents([reveler, rmh], { ...window, keyword: 'janis' })).toEqual([reveler]);
    expect(filterVenueEvents([reveler, rmh], { ...window, genre: 'Rock' })).toEqual([reveler]);
    expect(filterVenueEvents([reveler, rmh], { ...window, genre: 'All' })).toHaveLength(2);
    expect(filterVenueEvents([reveler, rmh], { ...window, end: new Date('2026-12-06T00:00:00Z') })).toEqual([reveler]);
  });
});

describe('the same show from Ticketmaster and from the venue', () => {
  it('keeps one, Ticketmaster\'s, with the venue\'s own ticket link and credit', () => {
    const fromSite = toEntities(rmh);
    const tmEvent: EventData = {
      id: 'tm-G5v0', artistIds: ['tm-K8vZ9171'], venueId: 'tm-KovZpZA6eFIA', date: at('2026-12-09T01:00:00Z'),
      status: 'scheduled', ticketUrl: 'https://www.ticketmaster.com/resale/x', ticketIsResale: true, source: 'ticketmaster',
      externalIds: { ticketmasterId: 'G5v0' }, lastUpdated: at('2026-12-04T00:00:00Z'),
    };
    const artists = new Map<string, ArtistData>([
      ['tm-K8vZ9171', { id: 'tm-K8vZ9171', name: 'Test Band', sortName: 'Test Band', genres: ['Rock'], tags: [], images: { primary: '', gallery: [] }, externalIds: {} }],
      ['vv-act-opener', fromSite.artists[1]],
    ]);
    const venues = new Map<string, VenueData>([['tm-KovZpZA6eFIA', fromSite.venue]]);
    const out = dedupeEvents([tmEvent, fromSite.event], artists, venues);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: 'tm-G5v0', ticketUrl: 'https://www.etix.com/ticket/p/1/test', ticketIsResale: false,
      resaleUrl: 'https://www.ticketmaster.com/resale/x', sourcePage: { label: 'thebroadberry.com' },
    });
  });
});

describe('a venue naming the show more fully than Ticketmaster', () => {
  it('is still one show, but two different acts the same night stay two', () => {
    const site = toEntities({ ...rmh, headliner: 'A Bobby Nsenga Experience', actKeys: ['abobbynsengaexperience'], tmAttractionIds: [], support: [] });
    const other = toEntities({ ...rmh, id: 'x', headliner: 'Quarters', actKeys: ['quarters'], tmAttractionIds: [], support: [] });
    const tmEvent: EventData = {
      id: 'tm-B1', artistIds: ['tm-B'], venueId: 'tm-KovZpZA6eFIA', date: at('2026-12-09T01:00:00Z'), status: 'scheduled',
      ticketUrl: 'https://www.ticketmaster.com/x', source: 'ticketmaster', externalIds: {}, lastUpdated: at('2026-12-04T00:00:00Z'),
    };
    const artists = new Map<string, ArtistData>([
      ['tm-B', { id: 'tm-B', name: 'Bobby Nsenga', sortName: 'Bobby Nsenga', genres: [], tags: [], images: { primary: '', gallery: [] }, externalIds: {} }],
      [site.artists[0].id, site.artists[0]], [other.artists[0].id, other.artists[0]],
    ]);
    const venues = new Map<string, VenueData>([['tm-KovZpZA6eFIA', site.venue]]);
    const out = dedupeEvents([tmEvent, site.event, other.event], artists, venues);
    expect(out.map((e) => e.id)).toEqual(['tm-B1', 'vv-x']);
    expect(out[0].ticketUrl).toBe('https://www.etix.com/ticket/p/1/test');
  });
});

describe('the regions near a place', () => {
  const richmond = { id: 'richmond-va', lat: 37.5407, lng: -77.436, radiusMiles: 50 };
  const norfolk = { id: 'norfolk-va', lat: 36.8508, lng: -76.2859, radiusMiles: 40 };
  const austin = { id: 'austin-tx', lat: 30.2672, lng: -97.7431, radiusMiles: 50 };

  it('are those whose area overlaps the area a visitor chose', () => {
    const regions = [richmond, norfolk, austin];
    // Downtown Richmond, 25 miles around: Richmond only. Norfolk's edge is about 40 miles short.
    expect(regionsNear(regions, { lat: 37.54, lng: -77.44, radiusMiles: 25 })).toEqual(['richmond-va']);
    // Williamsburg, between the two, 30 miles around: both.
    expect(regionsNear(regions, { lat: 37.2707, lng: -76.7075, radiusMiles: 30 })).toEqual(['richmond-va', 'norfolk-va']);
    // Denver: none.
    expect(regionsNear(regions, { lat: 39.7392, lng: -104.9903, radiusMiles: 100 })).toEqual([]);
  });
});

describe('a room\'s own picture', () => {
  const pictured: VenueEventDoc = { ...rmh, venueImage: 'https://files.test/rmh.jpg', venueImageCredit: 'Richmond Music Hall' };

  it('becomes the venue\'s picture, with its credit', () => {
    const { venue } = toEntities(pictured);
    expect(venue.images.primary).toBe('https://files.test/rmh.jpg');
    expect(venue.ownPicture).toEqual({ url: 'https://files.test/rmh.jpg', credit: 'Richmond Music Hall' });
    expect(venue.ownPicture).not.toHaveProperty('sourceUrl');
  });

  it('carries where the picture came from, when that is known, so the credit can link to it', () => {
    const { venue } = toEntities({ ...pictured, venueImageSource: 'https://commons.wikimedia.org/?curid=1' });
    expect(venue.ownPicture).toEqual({ url: 'https://files.test/rmh.jpg', credit: 'Richmond Music Hall', sourceUrl: 'https://commons.wikimedia.org/?curid=1' });
    const listing: VenueData = { ...toEntities(rmh).venue, images: { primary: 'https://tm.test/stock.jpg', gallery: [] } };
    expect(mergeVenueData(listing, venue).ownPicture?.sourceUrl).toBe('https://commons.wikimedia.org/?curid=1');
  });

  it('is absent when the room has none, so the card falls back to a print', () => {
    const { venue } = toEntities(rmh);
    expect(venue.images.primary).toBe('');
    expect(venue.ownPicture).toBeUndefined();
    expect(toEntities({ ...rmh, venueImage: null, venueImageCredit: null }).venue.ownPicture).toBeUndefined();
  });

  it('wins over a listing\'s picture of the same venue, whichever copy arrives first', () => {
    const fromTicketmaster: VenueData = { ...toEntities(rmh).venue, images: { primary: 'https://tm.test/stock.jpg', gallery: [] } };
    const fromSite = toEntities(pictured).venue;
    for (const merged of [mergeVenueData(fromTicketmaster, fromSite), mergeVenueData(fromSite, fromTicketmaster)]) {
      expect(merged.images.primary).toBe('https://files.test/rmh.jpg');
      expect(merged.ownPicture?.credit).toBe('Richmond Music Hall');
    }
    // With no picture of its own, the listing's picture is kept as before.
    expect(mergeVenueData(fromTicketmaster, toEntities(rmh).venue).images.primary).toBe('https://tm.test/stock.jpg');
  });
});
