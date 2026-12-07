// Reading the admin's records. Nothing here writes: every admin change goes through a Cloud
// Function (docs/superpowers/specs/2026-12-06-region-admin-design.md, section 4).

import { Timestamp, collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from './config';
import type { AdminRecord, Region, SourceInfo, SourceRoom, SourceRun } from '@/types/admin';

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
  };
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

export async function listSources(regionId: string): Promise<SourceInfo[]> {
  const snap = await getDocs(collection(db, 'regions', regionId, 'sources'));
  return snap.docs
    .map((d): SourceInfo => {
      const data = d.data();
      const rooms: SourceRoom[] = Array.isArray(data.rooms)
        ? data.rooms.filter((r: unknown): r is SourceRoom => !!r && typeof (r as SourceRoom).key === 'string').map((r: SourceRoom) => ({ key: r.key, name: text(r.name) || r.key }))
        : [];
      return {
        id: d.id,
        label: text(data.label) || d.id,
        kind: text(data.kind),
        listUrls: Array.isArray(data.listUrls) ? data.listUrls.filter((u: unknown) => typeof u === 'string') : [],
        rooms,
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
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
