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
    images: { primary: '', gallery: [] },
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
let loaded: { at: number; docs: Promise<VenueEventDoc[]> } | null = null;

/** Every upcoming show the reader stored (a few hundred at most), kept for ten minutes. */
export function loadVenueEvents(): Promise<VenueEventDoc[]> {
  if (loaded && Date.now() - loaded.at < FRESH_MS) return loaded.docs;
  const since = Timestamp.fromMillis(Date.now() - 6 * 60 * 60 * 1000);
  const docs = getDocs(query(collection(db, 'venueEvents'), where('start', '>=', since), orderBy('start'), limit(800)))
    .then((snap) => snap.docs.map((s) => ({ ...(s.data() as Omit<VenueEventDoc, 'id'>), id: s.id })))
    .catch(() => {
      loaded = null; // try again next time
      return [] as VenueEventDoc[];
    });
  loaded = { at: Date.now(), docs };
  return docs;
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

/** A venue known only from its own website (vv-venue-…), from any one of its shows. */
export async function getVenueFromEvents(venueId: string): Promise<VenueData | null> {
  if (!venueId.startsWith('vv-venue-')) return null;
  try {
    const snap = await getDocs(query(collection(db, 'venueEvents'), where('venueKey', '==', venueId.slice(9)), limit(1)));
    const first = snap.docs[0];
    return first ? venueFromDoc({ ...(first.data() as Omit<VenueEventDoc, 'id'>), id: first.id }) : null;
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
