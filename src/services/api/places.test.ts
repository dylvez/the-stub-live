import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { VenueData } from '@/types';

vi.mock('./config', () => ({ apiKeys: { googleMaps: 'test-key' }, isGoogleMapsConfigured: true }));

// A stand-in for the browser's localStorage, so the test can see what is kept.
const stored = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => { stored.set(k, v); },
  removeItem: (k: string) => { stored.delete(k); },
  key: (i: number) => [...stored.keys()][i] ?? null,
  get length() { return stored.size; },
  clear: () => stored.clear(),
} as Storage;

const ENTERPRISE_FIELDS = ['rating', 'userRatingCount', 'currentOpeningHours', 'nationalPhoneNumber', 'websiteUri', 'editorialSummary'];

interface Call { url: string; mask: string }
let calls: Call[] = [];

function venue(id: string): VenueData {
  return {
    id, name: 'The Broadberry', address: '2729 W Broad St', city: 'Richmond', state: 'VA', lat: 37.56, lng: -77.47,
    venueType: 'club', images: { primary: '', gallery: [] }, externalIds: {},
    accessibility: { wheelchairAccessible: false, assistiveListening: false },
    stats: { totalShowsTracked: 0, topArtists: [], genreBreakdown: [] },
  } as unknown as VenueData;
}

beforeEach(() => {
  stored.clear();
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const mask = (init?.headers as Record<string, string>)['X-Goog-FieldMask'];
    calls.push({ url, mask });
    const body = url.endsWith(':searchText')
      ? { places: [{ id: 'PLACE1' }] }
      : mask.includes('photos')
        ? {
          photos: [1, 2, 3].map((n) => ({ name: `places/PLACE1/photos/p${n}`, authorAttributions: [{ displayName: `Person ${n}` }] })),
          accessibilityOptions: { wheelchairAccessibleEntrance: true },
        }
        : { websiteUri: 'https://example.com', nationalPhoneNumber: '(804) 555-0100' };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});

describe('Google Places, asked as little as the page needs', () => {
  it('opens a venue with an ID-only search and the Pro-tier fields, nothing dearer', async () => {
    const { enrichVenueWithPlaces } = await import('./places');
    const v = await enrichVenueWithPlaces(venue('v1'));
    expect(calls).toHaveLength(2);
    expect(calls[0].mask).toBe('places.id');
    expect(calls[1].mask).toBe('photos,accessibilityOptions');
    for (const f of ENTERPRISE_FIELDS) expect(calls[1].mask).not.toContain(f);
    expect(v.googlePhotos?.map((p) => p.credit)).toEqual(['Person 1', 'Person 2', 'Person 3']);
    expect(v.accessibility.google).toEqual({ entrance: true });
  });

  it('keeps only the place ID in the browser, never what Google said about the place', async () => {
    const { enrichVenueWithPlaces } = await import('./places');
    await enrichVenueWithPlaces(venue('v2'));
    const kept = [...stored.entries()];
    expect(kept).toHaveLength(1);
    expect(kept[0][0]).toContain('placeid:v2');
    expect(kept[0][1]).toContain('PLACE1');
    expect(kept[0][1]).not.toContain('photos');
  });

  it('asks for hours, phone and website only when called, reusing the saved place ID', async () => {
    const { enrichVenueWithPlaces, fetchVenueContact } = await import('./places');
    await enrichVenueWithPlaces(venue('v3'));
    calls = [];
    const c = await fetchVenueContact(venue('v3'));
    expect(calls).toHaveLength(1);
    expect(calls[0].mask).toContain('websiteUri');
    expect(c?.website).toBe('https://example.com');
  });
});
