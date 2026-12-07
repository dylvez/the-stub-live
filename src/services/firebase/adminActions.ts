// The admin's actions. Each is a Cloud Function (functions/regionAdmin.js) that checks the
// caller is an admin of the region, checks what was sent, makes the change and logs it.
// Nothing in the admin writes to the database directly.

import { httpsCallable } from 'firebase/functions';
import { functions } from './config';
import type { SourcePreview, SourceStatus } from '@/types/admin';

export interface RegionInput {
  name: string;
  state: string;
  lat: number;
  lng: number;
  radiusMiles: number;
  timeZone: string;
  status: 'draft' | 'live';
}

export interface RoomInput {
  name: string;
  address: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
}

export interface SourceInput {
  kind: string;
  listUrls: string[];
  linkPrefix: string;
  roomMap: Record<string, string>;
  defaultRoom: string;
}

const call = <In, Out>(name: string) => httpsCallable<In, Out>(functions, name);

export async function saveRegion(regionId: string, region: RegionInput): Promise<string> {
  return (await call<{ regionId: string; region: RegionInput }, { regionId: string }>('saveRegion')({ regionId, region })).data.regionId;
}

export async function saveRoom(regionId: string, roomKey: string, room: RoomInput): Promise<string> {
  return (await call<{ regionId: string; roomKey: string; room: RoomInput }, { roomKey: string }>('saveRoom')({ regionId, roomKey, room })).data.roomKey;
}

export async function saveSource(regionId: string, sourceId: string, source: SourceInput): Promise<string> {
  return (await call<{ regionId: string; sourceId: string; source: SourceInput }, { sourceId: string }>('saveSource')({ regionId, sourceId, source })).data.sourceId;
}

export async function setSourceStatus(regionId: string, sourceId: string, status: SourceStatus): Promise<void> {
  await call<{ regionId: string; sourceId: string; status: SourceStatus }, unknown>('setSourceStatus')({ regionId, sourceId, status });
}

export async function removeSource(regionId: string, sourceId: string): Promise<void> {
  await call<{ regionId: string; sourceId: string }, unknown>('removeSource')({ regionId, sourceId });
}

export interface PictureInput {
  /** The picture's bytes, base64, already shrunk in the browser. */
  data: string;
  /** Whose picture it is. Required. */
  credit: string;
  /** Where it came from, if that is a web page. */
  sourceUrl: string;
}

export async function setRoomPicture(regionId: string, roomKey: string, picture: PictureInput): Promise<void> {
  await call<{ regionId: string; roomKey: string; picture: PictureInput }, unknown>('setRoomPicture')({ regionId, roomKey, picture });
}

export async function removeRoomPicture(regionId: string, roomKey: string): Promise<void> {
  await call<{ regionId: string; roomKey: string }, unknown>('removeRoomPicture')({ regionId, roomKey });
}

export interface FixInput {
  hidden: boolean;
  soldOut: boolean;
  cancelled: boolean;
  reason: string;
}

export async function setListingFix(regionId: string, eventId: string, fix: FixInput): Promise<void> {
  await call<{ regionId: string; eventId: string; fix: FixInput }, unknown>('setListingFix')({ regionId, eventId, fix });
}

export async function removeListingFix(regionId: string, eventId: string): Promise<void> {
  await call<{ regionId: string; eventId: string }, unknown>('removeListingFix')({ regionId, eventId });
}

/** "Try it". Returns what was found, or { problem } in words when the page could not be read. */
export async function previewSource(regionId: string, url: string, linkPrefix: string): Promise<SourcePreview | { problem: string }> {
  return (await call<{ regionId: string; url: string; linkPrefix: string }, SourcePreview | { problem: string }>('previewSource')({ regionId, url, linkPrefix })).data;
}

/** The words to show when an action is refused or fails. The functions' own messages are written to be shown. */
export function actionProblem(err: unknown): string {
  const code = (err as { code?: string } | null)?.code ?? '';
  const message = (err as { message?: string } | null)?.message ?? '';
  if (code === 'functions/invalid-argument' || code === 'functions/permission-denied' || code === 'functions/resource-exhausted') return message;
  if (code === 'functions/not-found') return 'That could not be found. It may have been removed.';
  if (code === 'functions/unauthenticated') return 'Sign in again, then try once more.';
  return 'That did not work. Nothing was changed. Check your connection and try again.';
}
