import { apiKeys, isGoogleMapsConfigured } from './config';
import { cacheGet, cacheSet, memGet, memSet } from './cache';
import type { PlaceAccessFeatures, VenueData } from '@/types';

// Google Places, asked as little as the page needs.
//
// Google's terms (Places API policies) let the app keep a place's ID, but nothing else it returns:
// photos, access details, hours, phone, website and ratings are asked for fresh each visit and kept
// only in memory while the page is open. Every request is billed at the dearest field it asks for,
// so the venue page asks in two steps:
//   on opening   photos + wheelchair access   (Place Details Pro, Google's free monthly amount covers it)
//   on request   hours, phone, website, rating (Place Details Enterprise, only when someone taps)
// The place-ID lookup asks for the ID alone, which Google does not charge for.

const PLACES_API_BASE = 'https://places.googleapis.com/v1';

/** Google suggests refreshing a stored place ID once it is a year old. */
const PLACE_ID_TTL = 365 * 24 * 60 * 60 * 1000;
/** Fetched details live in memory for this visit only. */
const IN_MEMORY_TTL = 60 * 60 * 1000;
/** Photos shown when the page opens; the rest only when asked for. Each one shown is billed. */
export const PHOTOS_AT_FIRST = 2;
const MAX_PHOTOS = 6;

const BASIC_FIELDS = 'photos,accessibilityOptions';
const CONTACT_FIELDS = 'currentOpeningHours,nationalPhoneNumber,websiteUri,rating,userRatingCount';

interface PlacesSearchResult {
  places?: { id: string }[];
}

interface PlacesPhoto {
  name: string;
  authorAttributions?: { displayName?: string; uri?: string }[];
}

interface PlacesBasicResult {
  photos?: PlacesPhoto[];
  accessibilityOptions?: {
    wheelchairAccessibleEntrance?: boolean;
    wheelchairAccessibleRestroom?: boolean;
    wheelchairAccessibleSeating?: boolean;
    wheelchairAccessibleParking?: boolean;
  };
}

interface PlacesContactResult {
  rating?: number;
  userRatingCount?: number;
  currentOpeningHours?: { weekdayDescriptions?: string[] };
  nationalPhoneNumber?: string;
  websiteUri?: string;
}

export interface PlacesEnrichment {
  googlePlaceId: string;
  photoUrls: string[];
  /** Who took each photo, as Google credits them, in the same order as photoUrls. */
  photoCredits: string[];
  access: PlaceAccessFeatures;
}

export interface PlacesContact {
  googleRating?: number;
  googleReviewCount?: number;
  phone?: string;
  website?: string;
  hours?: string[];
}

/** Google's accessibility options as the app keeps them: only what was reported. */
export function accessFromPlaces(options: PlacesBasicResult['accessibilityOptions']): PlaceAccessFeatures {
  const out: PlaceAccessFeatures = {};
  if (typeof options?.wheelchairAccessibleEntrance === 'boolean') out.entrance = options.wheelchairAccessibleEntrance;
  if (typeof options?.wheelchairAccessibleRestroom === 'boolean') out.restroom = options.wheelchairAccessibleRestroom;
  if (typeof options?.wheelchairAccessibleSeating === 'boolean') out.seating = options.wheelchairAccessibleSeating;
  if (typeof options?.wheelchairAccessibleParking === 'boolean') out.parking = options.wheelchairAccessibleParking;
  return out;
}

/** True once a venue has Google's details in the current form. */
export function hasPlacesDetails(venue: VenueData): boolean {
  return Boolean(venue.placesEnriched && venue.accessibility.google);
}

/** Find a venue's place ID: the one saved in this browser, else one free ID-only search. */
async function placeIdFor(venue: VenueData): Promise<string | null> {
  if (venue.externalIds.googlePlaceId) return venue.externalIds.googlePlaceId;
  const key = `placeid:${venue.id}`;
  const saved = cacheGet<string>(key, true);
  if (saved) return saved;

  const res = await fetch(`${PLACES_API_BASE}/places:searchText`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKeys.googleMaps!,
      'X-Goog-FieldMask': 'places.id',
    },
    body: JSON.stringify({ textQuery: [venue.name, venue.city, venue.state].filter(Boolean).join(', ') }),
  });
  if (!res.ok) return null;
  const data: PlacesSearchResult = await res.json();
  const id = data.places?.[0]?.id ?? null;
  if (id) cacheSet(key, id, PLACE_ID_TTL, true);
  return id;
}

async function getPlace<T>(placeId: string, fields: string): Promise<T | null> {
  const res = await fetch(`${PLACES_API_BASE}/places/${placeId}`, {
    headers: { 'X-Goog-Api-Key': apiKeys.googleMaps!, 'X-Goog-FieldMask': fields },
  });
  if (!res.ok) return null;
  return res.json();
}

/** Build a photo URL from a Places photo resource name. Each load of it is billed. */
export function getPlacePhotoUrl(photoName: string, maxWidth = 800): string {
  return `${PLACES_API_BASE}/${photoName}/media?maxWidthPx=${maxWidth}&key=${apiKeys.googleMaps}`;
}

/**
 * Add Google's photos and wheelchair access details to a venue, for its own page.
 * Returns the venue unchanged when Google has nothing or cannot be reached (including when the
 * project's daily cap is used up).
 */
export async function enrichVenueWithPlaces(venue: VenueData): Promise<VenueData> {
  if (!isGoogleMapsConfigured) return venue;
  if (hasPlacesDetails(venue)) return venue;

  const memKey = `places-basic:${venue.id}`;
  const known = memGet<PlacesEnrichment>(memKey);
  if (known) return applyEnrichment(venue, known);

  try {
    const placeId = await placeIdFor(venue);
    if (!placeId) return venue;
    const details = await getPlace<PlacesBasicResult>(placeId, BASIC_FIELDS);
    if (!details) return venue;

    const photos = (details.photos ?? []).slice(0, MAX_PHOTOS);
    const enrichment: PlacesEnrichment = {
      googlePlaceId: placeId,
      photoUrls: photos.map((p) => getPlacePhotoUrl(p.name)),
      photoCredits: photos.map((p) => p.authorAttributions?.map((a) => a.displayName).filter(Boolean).join(', ') ?? ''),
      access: accessFromPlaces(details.accessibilityOptions),
    };
    memSet(memKey, enrichment, IN_MEMORY_TTL);
    return applyEnrichment(venue, enrichment);
  } catch {
    // Places is best-effort — never block the venue page
    return venue;
  }
}

/** Hours, phone, website and rating: the dearer request, made only when someone asks for them. */
export async function fetchVenueContact(venue: VenueData): Promise<PlacesContact | null> {
  if (!isGoogleMapsConfigured) return null;
  const memKey = `places-contact:${venue.id}`;
  const known = memGet<PlacesContact>(memKey);
  if (known) return known;
  try {
    const placeId = await placeIdFor(venue);
    if (!placeId) return null;
    const d = await getPlace<PlacesContactResult>(placeId, CONTACT_FIELDS);
    if (!d) return null;
    const contact: PlacesContact = {
      googleRating: d.rating,
      googleReviewCount: d.userRatingCount,
      phone: d.nationalPhoneNumber,
      website: d.websiteUri,
      hours: d.currentOpeningHours?.weekdayDescriptions,
    };
    memSet(memKey, contact, IN_MEMORY_TTL);
    return contact;
  } catch {
    return null;
  }
}

/** Merge Places enrichment into VenueData */
function applyEnrichment(venue: VenueData, enrichment: PlacesEnrichment): VenueData {
  return {
    ...venue,
    externalIds: { ...venue.externalIds, googlePlaceId: enrichment.googlePlaceId },
    googlePhotos: enrichment.photoUrls.map((url, i) => ({ url, credit: enrichment.photoCredits[i] ?? '' })),
    accessibility: {
      ...venue.accessibility,
      wheelchairAccessible: enrichment.access.entrance ?? venue.accessibility.wheelchairAccessible,
      google: enrichment.access,
    },
    placesEnriched: true,
  };
}
