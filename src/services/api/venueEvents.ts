// Shows read from local venues' own websites by the refreshVenueEvents function
// (functions/venueEvents.js), stored in Firestore at venueEvents/{id}, publicly readable.
//
// Ids in the app:
//   event   vv-{doc id}
//   venue   the venue's Ticketmaster id when it has one, so these shows sit on the existing venue
//           page; otherwise vv-venue-{venueKey} (Gallery5, Reveler)
//   artist  the act's Ticketmaster id when the reader matched one; otherwise vv-act-{actKey}

import { Timestamp, collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '@/services/firebase/config';
import type { ArtistData, EventData, EventStatus, VenueData } from '@/types';

export const VENUE_SOURCE = 'venue-site';

export interface VenueEventDoc {
  id: string;
  sourceLabel: string;
  venueKey: string;
  venueName: string;
  address: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  tmVenueId: string | null;
  /** The room's own picture and its credit, when the region's admins have set one. */
  venueImage?: string | null;
  venueImageCredit?: string | null;
  /** The web page the picture came from, if there is one. */
  venueImageSource?: string | null;
  title: string;
  subtitle?: string | null;
  headliner: string;
  support: string[];
  actKeys: string[];
  tmAttractionIds?: string[];
  start: Timestamp;
  setTimes?: string[];
  pageUrl: string;
  ticketUrl?: string | null;
  image?: string | null;
  priceMin?: number | null;
  priceMax?: number | null;
  soldOut?: boolean;
  status?: string;
  genre?: string | null;
  readAt?: Timestamp;
}

export interface VenueEventEntities {
  event: EventData;
  artists: ArtistData[];
  venue: VenueData;
  supportActNames: string[];
}

/** The same key the reader uses: no accents, no case, no leading "the", letters and digits only. */
export function actKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');
}

export function venueIdFor(d: Pick<VenueEventDoc, 'tmVenueId' | 'venueKey'>): string {
  return d.tmVenueId || `vv-venue-${d.venueKey}`;
}

function artistFor(name: string, id: string, image: string): ArtistData {
  return { id, name, sortName: name, genres: [], tags: [], images: { primary: image, gallery: [] }, externalIds: {} };
}

function ownPictureOf(d: Pick<VenueEventDoc, 'venueImage' | 'venueImageCredit' | 'venueImageSource'>): NonNullable<VenueData['ownPicture']> {
  return { url: d.venueImage ?? '', credit: d.venueImageCredit || '', ...(d.venueImageSource ? { sourceUrl: d.venueImageSource } : {}) };
}

export function venueFromDoc(d: VenueEventDoc): VenueData {
  return {
    id: venueIdFor(d),
    name: d.venueName,
    address: d.address,
    city: d.city,
    state: d.state,
    lat: d.lat,
    lng: d.lng,
    venueType: 'club',
    images: { primary: d.venueImage || '', gallery: [] },
    ...(d.venueImage ? { ownPicture: ownPictureOf(d) } : {}),
    externalIds: d.tmVenueId ? { ticketmasterId: d.tmVenueId.replace(/^tm-/, '') } : {},
    accessibility: { wheelchairAccessible: false, assistiveListening: false },
    stats: { totalShowsTracked: 0, topArtists: [], genreBreakdown: [] },
    website: `https://${d.sourceLabel}`,
    lastUpdated: d.readAt ?? Timestamp.now(),
  };
}

/** One stored show as the app's event, its acts and its venue. */
export function toEntities(d: VenueEventDoc): VenueEventEntities {
  const headKey = actKey(d.headliner) || d.id;
  const headId = d.tmAttractionIds?.[0] || `vv-act-${headKey}`;
  const support = (d.support ?? []).filter((n) => actKey(n));
  const artists = [
    artistFor(d.headliner, headId, d.image ?? ''),
    ...support.map((n) => artistFor(n, `vv-act-${actKey(n)}`, '')),
  ];
  const status: EventStatus = d.status === 'cancelled' || d.status === 'postponed' ? d.status : 'scheduled';
  const event: EventData = {
    id: `vv-${d.id}`,
    artistIds: artists.map((a) => a.id),
    venueId: venueIdFor(d),
    date: d.start,
    showTime: d.start,
    status,
    ticketUrl: d.ticketUrl || d.pageUrl,
    priceRange: typeof d.priceMin === 'number'
      ? { min: d.priceMin, max: typeof d.priceMax === 'number' ? d.priceMax : d.priceMin, currency: 'USD' }
      : undefined,
    source: VENUE_SOURCE,
    sourcePage: { label: d.sourceLabel, url: d.pageUrl },
    setTimes: d.setTimes?.length ? d.setTimes : undefined,
    subtitle: d.subtitle || undefined,
    soldOut: d.soldOut || undefined,
    externalIds: {},
    lastUpdated: d.readAt ?? Timestamp.now(),
  };
  return { event, artists, venue: venueFromDoc(d), supportActNames: support };
}

export interface VenueEventFilter {
  start: Date;
  end: Date;
  lat?: number;
  lng?: number;
  radiusMiles?: number;
  venueId?: string;
  artistId?: string;
  keyword?: string;
  genre?: string;
}

function milesBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
}

/** The shows that belong in one list: a time window, then a place, venue, act, word or genre. */
export function filterVenueEvents(docs: VenueEventDoc[], f: VenueEventFilter): VenueEventDoc[] {
  const word = f.keyword?.trim().toLowerCase();
  const genre = f.genre && f.genre !== 'All' ? f.genre.toLowerCase() : '';
  return docs.filter((d) => {
    const t = d.start.toMillis();
    if (t < f.start.getTime() || t > f.end.getTime()) return false;
    if (f.venueId && venueIdFor(d) !== f.venueId) return false;
    if (f.artistId) {
      const ids = [...(d.tmAttractionIds ?? []), ...d.actKeys.map((k) => `vv-act-${k}`)];
      if (!ids.includes(f.artistId)) return false;
    }
    if (!f.venueId && !f.artistId && f.lat != null && f.lng != null && f.radiusMiles != null) {
      if (milesBetween(f.lat, f.lng, d.lat, d.lng) > f.radiusMiles) return false;
    }
    if (word && ![d.title, d.headliner, d.venueName, ...(d.support ?? [])].some((s) => s?.toLowerCase().includes(word))) return false;
    if (genre && !(d.genre ?? '').toLowerCase().includes(genre)) return false;
    return true;
  });
}

const FRESH_MS = 10 * 60 * 1000;
const loads = new Map<string, { at: number; docs: Promise<VenueEventDoc[]> }>();

function fromSnap(snap: { docs: { id: string; data: () => unknown }[] }): VenueEventDoc[] {
  return snap.docs.map((s) => ({ ...(s.data() as Omit<VenueEventDoc, 'id'>), id: s.id }));
}

/** One query's answer, kept for ten minutes under `key`. A failed load is not kept. */
function kept(key: string, run: () => Promise<VenueEventDoc[]>, onFail: () => Promise<VenueEventDoc[]>): Promise<VenueEventDoc[]> {
  const have = loads.get(key);
  if (have && Date.now() - have.at < FRESH_MS) return have.docs;
  const docs = run().catch(() => {
    loads.delete(key); // try again next time
    return onFail();
  });
  loads.set(key, { at: Date.now(), docs });
  return docs;
}

const since = (): Timestamp => Timestamp.fromMillis(Date.now() - 6 * 60 * 60 * 1000);

/** Every upcoming show the reader stored, from every region. */
function loadEverywhere(): Promise<VenueEventDoc[]> {
  return kept(
    'everywhere',
    () => getDocs(query(collection(db, 'venueEvents'), where('start', '>=', since()), orderBy('start'), limit(800))).then(fromSnap),
    () => Promise.resolve([]),
  );
}

/** A live region as the app needs it: where it is and how far it reaches. */
export interface LiveRegion {
  id: string;
  lat: number;
  lng: number;
  radiusMiles: number;
}

let regionsLoad: { at: number; regions: Promise<LiveRegion[]> } | null = null;

/** The live regions, kept for ten minutes. Empty if they could not be read. */
export function loadLiveRegions(): Promise<LiveRegion[]> {
  if (regionsLoad && Date.now() - regionsLoad.at < FRESH_MS) return regionsLoad.regions;
  const regions = getDocs(query(collection(db, 'regions'), where('status', '==', 'live')))
    .then((snap) => snap.docs.flatMap((d): LiveRegion[] => {
      const data = d.data();
      return [data.lat, data.lng, data.radiusMiles].every((n) => typeof n === 'number' && Number.isFinite(n))
        ? [{ id: d.id, lat: data.lat as number, lng: data.lng as number, radiusMiles: data.radiusMiles as number }]
        : [];
    }))
    .catch(() => {
      regionsLoad = null;
      return [] as LiveRegion[];
    });
  regionsLoad = { at: Date.now(), regions };
  return regions;
}

/** A place a visitor is looking at: a centre and how far around it. */
export interface Near {
  lat: number;
  lng: number;
  radiusMiles: number;
}

/** The regions whose area overlaps the area a visitor chose. */
export function regionsNear(regions: LiveRegion[], near: Near): string[] {
  return regions
    .filter((r) => milesBetween(near.lat, near.lng, r.lat, r.lng) <= near.radiusMiles + r.radiusMiles)
    .map((r) => r.id);
}

/**
 * The upcoming shows the reader stored (a few hundred per region), kept for ten minutes.
 *
 * With a place, only the shows of the regions near it are asked for, so that one city's
 * visitors do not download every city's shows. That only starts to matter with a second live
 * region: with one or none, or with no place, everything is loaded as before. If the narrower
 * question fails for any reason, everything is loaded instead.
 */
export async function loadVenueEvents(near?: Near): Promise<VenueEventDoc[]> {
  if (!near) return loadEverywhere();
  const regions = await loadLiveRegions();
  if (regions.length <= 1) return loadEverywhere();
  const ids = regionsNear(regions, near).sort();
  if (ids.length === 0) return [];
  // Firestore's "in" takes at most 30 values; more regions than that near one place is not expected.
  if (ids.length === regions.length || ids.length > 30) return loadEverywhere();
  return kept(
    `regions:${ids.join(',')}`,
    () => getDocs(query(collection(db, 'venueEvents'), where('regionId', 'in', ids), where('start', '>=', since()), orderBy('start'), limit(800))).then(fromSnap),
    loadEverywhere,
  );
}

/** One show by its app id (vv-…), for a link opened cold. */
export async function getVenueEvent(appId: string): Promise<VenueEventEntities | null> {
  if (!appId.startsWith('vv-')) return null;
  try {
    const snap = await getDoc(doc(db, 'venueEvents', appId.slice(3)));
    if (!snap.exists()) return null;
    return toEntities({ ...(snap.data() as Omit<VenueEventDoc, 'id'>), id: snap.id });
  } catch {
    return null;
  }
}

/**
 * A venue from any one of its shows read from a venue's own website: one known only from its
 * website (vv-venue-…), or one Ticketmaster also lists (tm-…) when it is one of the rooms the
 * reader reads. Null when there is no such show. Throws when the database cannot be reached.
 */
export async function getVenueFromEvents(venueId: string): Promise<VenueData | null> {
  const where_ = venueId.startsWith('vv-venue-') ? where('venueKey', '==', venueId.slice(9))
    : venueId.startsWith('tm-') ? where('tmVenueId', '==', venueId)
      : null;
  if (!where_) return null;
  const snap = await getDocs(query(collection(db, 'venueEvents'), where_, limit(1)));
  const first = snap.docs[0];
  return first ? venueFromDoc({ ...(first.data() as Omit<VenueEventDoc, 'id'>), id: first.id }) : null;
}

/**
 * The picture the app's admins set for a venue that Ticketmaster also lists (tm-…), from any
 * one of that room's shows. Null when there is none.
 */
export async function getRoomPicture(venueId: string): Promise<NonNullable<VenueData['ownPicture']> | null> {
  if (!venueId.startsWith('tm-')) return null;
  try {
    const snap = await getDocs(query(collection(db, 'venueEvents'), where('tmVenueId', '==', venueId), limit(1)));
    const d = snap.docs[0]?.data() as VenueEventDoc | undefined;
    return d?.venueImage ? ownPictureOf(d) : null;
  } catch {
    return null;
  }
}

/** An act known only from a venue's website (vv-act-…), named as that venue names it. */
export async function getActFromEvents(artistId: string): Promise<ArtistData | null> {
  if (!artistId.startsWith('vv-act-')) return null;
  const key = artistId.slice(7);
  try {
    const snap = await getDocs(query(collection(db, 'venueEvents'), where('actKeys', 'array-contains', key), limit(1)));
    const first = snap.docs[0];
    if (!first) return null;
    const d = first.data() as VenueEventDoc;
    const name = [d.headliner, ...(d.support ?? [])].find((n) => actKey(n) === key) ?? d.headliner;
    return artistFor(name, artistId, name === d.headliner ? d.image ?? '' : '');
  } catch {
    return null;
  }
}
