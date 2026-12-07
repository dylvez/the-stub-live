// Reading the admin's records. Nothing here writes: every admin change goes through a Cloud
// Function (docs/superpowers/specs/2026-12-06-region-admin-design.md, section 4).

import { Timestamp, collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from './config';
import type { AdminRecord, FixableShow, LogLine, Region, Room, SourceInfo, SourceRoom, SourceRun, SourceStatus, TrialShow } from '@/types/admin';
import { toFix, type ListingFix } from '@/services/api/listingFixes';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** The signed-in person's admin record, or null: they are not an admin, or it could not be read. */
export async function getMyAdmin(uid: string): Promise<AdminRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (data.role !== 'owner' && data.role !== 'operator') return null;
    return { role: data.role, regions: Array.isArray(data.regions) ? data.regions.filter((r: unknown) => typeof r === 'string') : [] };
  } catch {
    return null;
  }
}

function toRegion(id: string, data: Record<string, unknown>): Region {
  return {
    id,
    name: text(data.name) || id,
    state: text(data.state),
    lat: count(data.lat),
    lng: count(data.lng),
    radiusMiles: count(data.radiusMiles),
    timeZone: text(data.timeZone),
    status: data.status === 'live' ? 'live' : 'draft',
    editable: data.sourcesFrom === 'database',
  };
}

/** Whether an admin may see a region: the owner sees all, an operator the ones they are named on. */
export function canSee(admin: AdminRecord | null, regionId: string): boolean {
  return !!admin && (admin.role === 'owner' || admin.regions.includes(regionId));
}

/** One region, or null if it does not exist or this person may not see it. */
export async function getRegion(regionId: string): Promise<Region | null> {
  try {
    const snap = await getDoc(doc(db, 'regions', regionId));
    return snap.exists() ? toRegion(snap.id, snap.data()) : null;
  } catch {
    return null;
  }
}

/** The regions an admin may see: all of them for the owner, the named ones for an operator. */
export async function listRegions(admin: AdminRecord): Promise<Region[]> {
  if (admin.role === 'owner') {
    const snap = await getDocs(collection(db, 'regions'));
    return snap.docs.map((d) => toRegion(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
  }
  const found = await Promise.all(admin.regions.map((id) => getRegion(id)));
  return found.filter((r): r is Region => r !== null).sort((a, b) => a.name.localeCompare(b.name));
}

function toSource(id: string, data: Record<string, unknown>): SourceInfo {
  const rooms: SourceRoom[] = Array.isArray(data.rooms)
    ? data.rooms.filter((r: unknown): r is SourceRoom => !!r && typeof (r as SourceRoom).key === 'string').map((r: SourceRoom) => ({ key: r.key, name: text(r.name) || r.key, ...(r.fallback === true ? { fallback: true } : {}) }))
    : [];
  const managedIn = data.managedIn === 'database' ? 'database' : 'code';
  const status: SourceStatus = managedIn === 'code' ? 'live' : data.status === 'live' || data.status === 'paused' ? data.status : 'trial';
  const roomMap: Record<string, string> = {};
  if (data.roomMap && typeof data.roomMap === 'object') {
    for (const [name, key] of Object.entries(data.roomMap as Record<string, unknown>)) if (typeof key === 'string') roomMap[name] = key;
  }
  return {
    id,
    label: text(data.label) || id,
    kind: text(data.kind),
    listUrls: Array.isArray(data.listUrls) ? data.listUrls.filter((u: unknown) => typeof u === 'string') : [],
    rooms,
    status,
    managedIn,
    linkPrefix: text(data.linkPrefix),
    roomMap,
    defaultRoom: text(data.defaultRoom),
  };
}

export async function listSources(regionId: string): Promise<SourceInfo[]> {
  const snap = await getDocs(collection(db, 'regions', regionId, 'sources'));
  return snap.docs.map((d) => toSource(d.id, d.data())).sort((a, b) => a.label.localeCompare(b.label));
}

/** One source, or null if it does not exist. */
export async function getSource(regionId: string, sourceId: string): Promise<SourceInfo | null> {
  const snap = await getDoc(doc(db, 'regions', regionId, 'sources', sourceId));
  return snap.exists() ? toSource(snap.id, snap.data()) : null;
}

/** A region's rooms, by name. */
export async function listRooms(regionId: string): Promise<Room[]> {
  const snap = await getDocs(collection(db, 'regions', regionId, 'rooms'));
  return snap.docs
    .map((d): Room => {
      const data = d.data();
      const picture = data.image && typeof data.image === 'object' ? (data.image as Record<string, unknown>) : null;
      return {
        key: d.id, name: text(data.name) || d.id, address: text(data.address), city: text(data.city), state: text(data.state), lat: count(data.lat), lng: count(data.lng),
        image: picture && text(picture.url) ? { url: text(picture.url), credit: text(picture.credit), sourceUrl: text(picture.sourceUrl) } : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The shows of a source that is not live, soonest first. Only that region's admins can read them. */
export async function listTrialShows(regionId: string, sourceId: string): Promise<TrialShow[]> {
  const snap = await getDocs(query(collection(db, 'trialEvents'), where('regionId', '==', regionId), where('sourceId', '==', sourceId)));
  return snap.docs
    .flatMap((d): TrialShow[] => {
      const data = d.data();
      if (!(data.start instanceof Timestamp)) return [];
      return [{ id: d.id, title: text(data.title) || d.id, venueName: text(data.venueName), start: data.start.toDate(), hasTime: typeof data.time === 'string' }];
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** What admins have changed in a region, newest first. */
export async function listLog(regionId: string, howMany = 50): Promise<LogLine[]> {
  const snap = await getDocs(query(collection(db, 'adminLog'), where('regionId', '==', regionId), orderBy('at', 'desc'), limit(howMany)));
  return snap.docs.flatMap((d): LogLine[] => {
    const data = d.data();
    if (!(data.at instanceof Timestamp)) return [];
    return [{ id: d.id, at: data.at.toDate(), by: text(data.by), action: text(data.action), target: text(data.target), before: data.before ?? null, after: data.after ?? null }];
  });
}

/** A source's most recent reads, newest first. */
export async function listRuns(regionId: string, sourceId: string, howMany = 8): Promise<SourceRun[]> {
  const snap = await getDocs(query(collection(db, 'regions', regionId, 'sources', sourceId, 'runs'), orderBy('readAt', 'desc'), limit(howMany)));
  return snap.docs.flatMap((d): SourceRun[] => {
    const data = d.data();
    if (!(data.readAt instanceof Timestamp)) return [];
    const byRoom: Record<string, number> = {};
    for (const [key, value] of Object.entries((data.byRoom ?? {}) as Record<string, unknown>)) byRoom[key] = count(value);
    return [{
      readAt: data.readAt.toDate(),
      ok: data.ok === true,
      shows: count(data.shows),
      pages: count(data.pages),
      unrecognised: count(data.unrecognised),
      failed: count(data.failed),
      byRoom,
      error: text(data.error) || undefined,
    }];
  });
}

/** The fixes in force in a region, soonest show first. */
export async function listFixes(regionId: string): Promise<ListingFix[]> {
  const snap = await getDocs(query(collection(db, 'eventFixes'), where('regionId', '==', regionId), where('until', '>=', Timestamp.now())));
  return snap.docs
    .flatMap((d) => { const fix = toFix(d.id, d.data()); return fix ? [fix] : []; })
    .sort((a, b) => a.show.start.getTime() - b.show.start.getTime());
}

/** The region's upcoming shows read from venues' own websites, soonest first. */
export async function listRegionShows(regionId: string): Promise<FixableShow[]> {
  const since = Timestamp.fromMillis(Date.now() - 6 * 3600 * 1000);
  const snap = await getDocs(query(collection(db, 'venueEvents'), where('regionId', '==', regionId), where('start', '>=', since), orderBy('start'), limit(800)));
  return snap.docs.flatMap((d): FixableShow[] => {
    const data = d.data();
    if (!(data.start instanceof Timestamp)) return [];
    return [{ eventId: `vv-${d.id}`, title: text(data.title) || d.id, venueName: text(data.venueName), start: data.start.toDate(), from: text(data.sourceLabel) || 'a venue\u2019s website' }];
  });
}

