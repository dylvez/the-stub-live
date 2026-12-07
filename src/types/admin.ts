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
}

/** A room a source lists. */
export interface SourceRoom {
  key: string;
  name: string;
}

/** regions/{id}/sources/{sourceId}: one venue website the reader visits. */
export interface SourceInfo {
  id: string;
  label: string;
  kind: string;
  listUrls: string[];
  rooms: SourceRoom[];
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
