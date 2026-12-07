// The admin's records (docs/superpowers/specs/2026-12-06-region-admin-design.md).

/** admins/{uid}: who may open the admin. The owner sees every region; an operator, the ones named. */
export interface AdminRecord {
  role: 'owner' | 'operator';
  regions: string[];
}

/** regions/{id}: a city and the area around it. */
export interface Region {
  id: string;
  name: string;
  state: string;
  lat: number;
  lng: number;
  radiusMiles: number;
  timeZone: string;
  status: 'draft' | 'live';
  /** True once the region's venue sites are kept in the database, so they can be changed in the admin. */
  editable: boolean;
}

/** regions/{id}/rooms/{key}: one venue room. */
export interface Room {
  key: string;
  name: string;
  address: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  /** The room's own picture, shown on its cards and its page in place of a generic print. */
  image: RoomPicture | null;
}

/** A room's picture: where it is, and whose it is. */
export interface RoomPicture {
  url: string;
  credit: string;
  sourceUrl: string;
}

/** Whether a source's shows are in the app (live), only in the admin (trial), or not being read (paused). */
export type SourceStatus = 'trial' | 'live' | 'paused';

/** A room a source lists. */
export interface SourceRoom {
  key: string;
  name: string;
  /** True for a room that only catches shows naming no room: it is normal for it to be empty. */
  fallback?: boolean;
}

/** regions/{id}/sources/{sourceId}: one venue website the reader visits. */
export interface SourceInfo {
  id: string;
  label: string;
  kind: string;
  listUrls: string[];
  rooms: SourceRoom[];
  /** Sources kept in code are always live; they have no status of their own. */
  status: SourceStatus;
  /** "database" when the admin can change it; "code" when it is still part of the app's code. */
  managedIn: 'database' | 'code';
  /** Where the site's show pages are: the start of their address. */
  linkPrefix: string;
  /** The site's name for a room (lower case) and the room it means. */
  roomMap: Record<string, string>;
  /** The room for shows that name no room. */
  defaultRoom: string;
}

/** regions/{id}/sources/{sourceId}/runs/{runId}: what one read came to. */
export interface SourceRun {
  readAt: Date;
  ok: boolean;
  shows: number;
  pages: number;
  unrecognised: number;
  failed: number;
  /** Shows found per room, by the room's key. */
  byRoom: Record<string, number>;
  error?: string;
}

/** One show held for admins only, from a source that is not live. */
export interface TrialShow {
  id: string;
  title: string;
  venueName: string;
  start: Date;
  hasTime: boolean;
}

/** adminLog/{id}: one change an admin made. */
export interface LogLine {
  id: string;
  at: Date;
  by: string;
  action: string;
  target: string;
  before: unknown;
  after: unknown;
}

/** What "Try it" found at an address. */
export interface SourcePreview {
  kind: 'jsonld-pages' | 'jsonld-list' | 'squarespace' | 'event-data' | null;
  found: number;
  upcoming: number;
  sample: { title: string; day: string; time: string | null; place: string }[];
  places: { name: string; count: number }[];
  groups: { prefix: string; count: number }[];
  pagesRead: number;
  unrecognised: number;
}

/** A show an admin may fix: one read from a venue's website, or one of Ticketmaster's. */
export interface FixableShow {
  /** The app's id for the show: vv-… or tm-…. */
  eventId: string;
  title: string;
  venueName: string;
  start: Date;
  /** Where the listing comes from, in words. */
  from: string;
}

