// A room's picture, against the Firestore and Storage emulators: who may set and remove one,
// where the file goes, that it reaches the room's shows at once and again at every read, and
// that nobody can put a file there from the app (functions/roomPictureLogic.js).
// Runs with `npm run test:rules`.

import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { ref, uploadBytes, getBytes } from 'firebase/storage';
import { startEnvironment } from './helpers';

const require = createRequire(import.meta.url);
const { initializeApp, getApps } = require('../../functions/node_modules/firebase-admin/lib/app/index.js');
const { getFirestore, Timestamp } = require('../../functions/node_modules/firebase-admin/lib/firestore/index.js');
const { getStorage } = require('../../functions/node_modules/firebase-admin/lib/storage/index.js');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pictures = require('../../functions/roomPictureLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const logic = require('../../functions/regionAdminLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { refreshVenueEventsNow } = require('../../functions/venueEvents.js') as any;

const PROJECT = 'demo-stub-live';
const BUCKET = 'demo-stub-live.appspot.com';
const OWNER = 'owner-1';
const NORFOLK_OP = 'operator-norfolk';
const AUSTIN_OP = 'operator-austin';
const VISITOR = 'signed-in-visitor';
const ROOM = 'the-norva-norfolk-va';

let env: RulesTestEnvironment;
let app: ReturnType<typeof initializeApp>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any; let bucket: any; let tools: any;

let clock = new Date('2026-12-07T12:00:00Z').getTime();
const deps = { now: () => new Date(clock += 1000), toTimestamp: (d: Date): unknown => Timestamp.fromDate(d) };
const quiet = { log: () => undefined, warn: () => undefined, error: () => undefined };

const jpeg = (fill: number): string => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, fill)]).toString('base64');
const picture = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ data: jpeg(1), credit: 'The NorVa', ...extra });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const data = async (path: string): Promise<Record<string, any> | undefined> => (await db.doc(path).get()).data();
const files = async (): Promise<string[]> => (await bucket.getFiles({ prefix: 'regions/' }))[0].map((f: { name: string }) => f.name).sort();
const set = (uid: string, extra: Record<string, unknown> = {}, more: Record<string, unknown> = {}): Promise<{ url: string; shows: number }> =>
  pictures.setRoomPicture(tools, uid, { regionId: 'norfolk-va', roomKey: ROOM, picture: picture(extra), ...more }, deps);

beforeAll(async () => {
  env = await startEnvironment();
  app = getApps().find((a: { name: string }) => a.name === 'room-picture-test') ?? initializeApp({ projectId: PROJECT, storageBucket: BUCKET }, 'room-picture-test');
  db = getFirestore(app);
  bucket = getStorage(app).bucket(BUCKET);
  tools = { db, bucket };
});

afterAll(async () => {
  await env.cleanup();
  await app?.delete?.();
});

beforeEach(async () => {
  await env.clearFirestore();
  const [existing] = await bucket.getFiles({ prefix: 'regions/' });
  await Promise.all(existing.map((f: { delete: () => Promise<void> }) => f.delete()));
  await db.doc(`admins/${OWNER}`).set({ role: 'owner', regions: [] });
  await db.doc(`admins/${NORFOLK_OP}`).set({ role: 'operator', regions: ['norfolk-va'] });
  await db.doc(`admins/${AUSTIN_OP}`).set({ role: 'operator', regions: ['austin-tx'] });
  await db.doc('regions/norfolk-va').set({ name: 'Norfolk', state: 'VA', lat: 36.8508, lng: -76.2859, radiusMiles: 40, timeZone: 'America/New_York', status: 'live', sourcesFrom: 'database' });
  await db.doc(`regions/norfolk-va/rooms/${ROOM}`).set({ name: 'The NorVa', address: '317 Monticello Ave', city: 'Norfolk', state: 'VA', lat: 36.8497, lng: -76.2893, tmVenueId: 'tm-abc' });
  await db.doc('regions/norfolk-va/rooms/the-annex-norfolk-va').set({ name: 'The Annex', address: '1 Granby St', city: 'Norfolk', state: 'VA', lat: 36.85, lng: -76.29, tmVenueId: null });
  await db.doc('regions/richmond-va').set({ name: 'Richmond', state: 'VA', status: 'live' });
  const start = Timestamp.fromDate(new Date('2026-12-20T01:00:00Z'));
  await db.doc('venueEvents/norva-1').set({ regionId: 'norfolk-va', venueKey: ROOM, sourceId: 's', title: 'In the app', start });
  await db.doc('venueEvents/annex-1').set({ regionId: 'norfolk-va', venueKey: 'the-annex-norfolk-va', sourceId: 's', title: 'Another room', start });
  await db.doc('venueEvents/elsewhere-1').set({ regionId: 'austin-tx', venueKey: ROOM, sourceId: 't', title: 'Same key, another region', start });
  await db.doc('trialEvents/norva-2').set({ regionId: 'norfolk-va', venueKey: ROOM, sourceId: 'u', title: 'On trial', start });
});

describe('setting a room\'s picture', () => {
  it('stores the file under the room, records it with its credit, and reaches the room\'s shows at once', async () => {
    const { url, shows } = await set(NORFOLK_OP, { sourceUrl: 'https://www.thenorva.com/press' });
    expect(shows).toBe(2);
    const stored = await files();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatch(/^regions\/norfolk-va\/rooms\/the-norva-norfolk-va\/picture-\d+\.jpg$/);
    const [meta] = await bucket.file(stored[0]).getMetadata();
    expect(meta.contentType).toBe('image/jpeg');

    const room = await data(`regions/norfolk-va/rooms/${ROOM}`);
    expect(room!.image).toMatchObject({ url, storageRef: stored[0], credit: 'The NorVa', sourceUrl: 'https://www.thenorva.com/press' });
    // Nothing else about the room is touched.
    expect(room).toMatchObject({ name: 'The NorVa', tmVenueId: 'tm-abc' });

    expect(await data('venueEvents/norva-1')).toMatchObject({ venueImage: url, venueImageCredit: 'The NorVa', venueImageSource: 'https://www.thenorva.com/press' });
    expect(await data('trialEvents/norva-2')).toMatchObject({ venueImage: url, venueImageCredit: 'The NorVa', venueImageSource: 'https://www.thenorva.com/press' });
    // Not another room's shows, and not a room of the same key in another region.
    expect((await data('venueEvents/annex-1'))!.venueImage).toBeUndefined();
    expect((await data('venueEvents/elsewhere-1'))!.venueImage).toBeUndefined();

    const log = (await db.collection('adminLog').get()).docs.map((d: { data: () => unknown }) => d.data());
    expect(log).toMatchObject([{ by: NORFOLK_OP, regionId: 'norfolk-va', action: 'room picture set', target: ROOM, before: null, after: { credit: 'The NorVa', file: stored[0] } }]);
    // The log holds the credit and the file's name, never the picture itself.
    expect(JSON.stringify(log)).not.toContain(jpeg(1).slice(0, 40));
  });

  it('can be fetched by its address without signing in, as a card on the home page needs', async () => {
    const { url } = await set(OWNER);
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
  });

  it('replaces the old file when the picture is changed', async () => {
    const first = await set(OWNER, { sourceUrl: 'https://www.thenorva.com/press' });
    const second = await set(OWNER, { data: jpeg(2), credit: 'A photographer' });
    expect(second.url).not.toBe(first.url);
    expect(await files()).toHaveLength(1);
    expect((await data(`regions/norfolk-va/rooms/${ROOM}`))!.image.credit).toBe('A photographer');
    // The second picture named no source, so the first one's source is not left behind.
    expect(await data('venueEvents/norva-1')).toMatchObject({ venueImage: second.url, venueImageCredit: 'A photographer', venueImageSource: null });
    const actions = (await db.collection('adminLog').get()).docs.map((d: { data: () => { action: string } }) => d.data().action).sort();
    expect(actions).toEqual(['room picture changed', 'room picture set']);
  });

  it('is refused without a credit, for a file that is not a picture, and for a room that does not exist', async () => {
    await expect(set(OWNER, { credit: '' })).rejects.toThrow(/whose picture/);
    await expect(set(OWNER, { data: Buffer.from('<script>alert(1)</script>').toString('base64') })).rejects.toThrow(/not a JPEG, PNG or WebP/);
    await expect(set(OWNER, {}, { roomKey: 'no-such-room' })).rejects.toBeInstanceOf(logic.Missing);
    await expect(set(OWNER, {}, { roomKey: '../../admins/x' })).rejects.toBeInstanceOf(logic.Missing);
    expect(await files()).toEqual([]);
    expect((await data(`regions/norfolk-va/rooms/${ROOM}`))!.image).toBeUndefined();
  });

  it('is only for the region\'s admins, and only once its rooms are kept in the database', async () => {
    await expect(set(AUSTIN_OP)).rejects.toBeInstanceOf(logic.Missing);
    await expect(set(VISITOR)).rejects.toBeInstanceOf(logic.Missing);
    await expect(set('')).rejects.toBeInstanceOf(logic.Missing);
    await expect(set(OWNER, {}, { regionId: 'richmond-va', roomKey: 'broadberry' })).rejects.toThrow(/still kept in the app's code/);
    expect(await files()).toEqual([]);
  });
});

describe('removing a room\'s picture', () => {
  it('clears it from the room and its shows, deletes the file, and is logged', async () => {
    await set(OWNER);
    expect(await pictures.removeRoomPicture(tools, NORFOLK_OP, { regionId: 'norfolk-va', roomKey: ROOM }, deps)).toEqual({ removed: true, shows: 2 });
    expect((await data(`regions/norfolk-va/rooms/${ROOM}`))!.image).toBeNull();
    expect(await data('venueEvents/norva-1')).toMatchObject({ venueImage: null, venueImageCredit: null, venueImageSource: null });
    expect(await files()).toEqual([]);
    const last = (await db.collection('adminLog').orderBy('at', 'desc').limit(1).get()).docs[0].data();
    expect(last).toMatchObject({ by: NORFOLK_OP, action: 'room picture removed', target: ROOM, after: null, before: { credit: 'The NorVa' } });
    // Asking again changes nothing.
    expect(await pictures.removeRoomPicture(tools, OWNER, { regionId: 'norfolk-va', roomKey: ROOM }, deps)).toEqual({ removed: false, shows: 0 });
    await expect(pictures.removeRoomPicture(tools, VISITOR, { regionId: 'norfolk-va', roomKey: ROOM }, deps)).rejects.toBeInstanceOf(logic.Missing);
  });
});

describe('a room\'s picture and the rest of the system', () => {
  it('is carried onto its shows again at every read', async () => {
    const { url } = await set(OWNER);
    await db.doc('regions/richmond-va').set({ sourcesFrom: 'database' }, { merge: true }); // Richmond's real sites are never read in a test
    await db.doc('regions/norfolk-va/sources/s').set({ label: 'thenorva.com', kind: 'jsonld-list', listUrls: ['https://www.thenorva.com/events'], roomMap: {}, defaultRoom: ROOM, status: 'live', managedIn: 'database' });
    const event = { '@context': 'https://schema.org', '@type': 'MusicEvent', name: 'A Made-Up Band', startDate: '2026-12-21T20:00:00-05:00' };
    const fetchImpl = async (address: string): Promise<Response> => new Response(address.endsWith('/robots.txt') ? '' : `<script type="application/ld+json">${JSON.stringify(event)}</script>`, { status: 200 });
    await refreshVenueEventsNow({ db, fetchImpl, now: new Date('2026-12-07T12:00:00Z'), pauseMs: 0, log: quiet, lookup: async () => [{ address: '93.184.216.34' }] });
    expect(await data(`venueEvents/${ROOM}-2026-12-21-a-made-up-band`)).toMatchObject({ venueImage: url, venueImageCredit: 'The NorVa', venueName: 'The NorVa' });
  });

  it('survives a correction to the room\'s details', async () => {
    const { url } = await set(OWNER);
    await logic.saveRoom(db, OWNER, { regionId: 'norfolk-va', roomKey: ROOM, room: { name: 'The NorVa', address: '317 Monticello Avenue', city: 'Norfolk', state: 'VA', lat: 36.8497, lng: -76.2893, image: { url: 'https://evil.example.com/x.jpg' } } }, { ...deps, placeShows: async () => 0, clearShows: async () => 0 });
    expect((await data(`regions/norfolk-va/rooms/${ROOM}`))!.image.url).toBe(url);
  });

  it('cannot be put in place, or read by its path, from the app: only through the function', async () => {
    await set(OWNER);
    const [name] = await files();
    for (const uid of [OWNER, NORFOLK_OP, VISITOR]) {
      const storage = env.authenticatedContext(uid).storage(`gs://${BUCKET}`);
      await assertFails(uploadBytes(ref(storage, `regions/norfolk-va/rooms/${ROOM}/picture-999.jpg`), new Uint8Array([0xff, 0xd8, 0xff]), { contentType: 'image/jpeg' }));
      await assertFails(getBytes(ref(storage, name)));
    }
  });
});
