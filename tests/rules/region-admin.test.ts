// Region admin, phase R2, against the Firestore emulator: who may read rooms and trial shows;
// what each admin action checks, changes and logs (functions/regionAdminLogic.js); how the
// reader finds its sources in the database (functions/regionConfigLogic.js); and where a
// source's shows are kept while it is on trial, live or paused (functions/venueEvents.js).
// Runs with `npm run test:rules`. No real site is read and no real name is resolved.

import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where, type Firestore } from 'firebase/firestore';
import { startEnvironment } from './helpers';

const require = createRequire(import.meta.url);
const { initializeApp, getApps } = require('../../functions/node_modules/firebase-admin/lib/app/index.js');
const { getFirestore, Timestamp } = require('../../functions/node_modules/firebase-admin/lib/firestore/index.js');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const logic = require('../../functions/regionAdminLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { loadConfig } = require('../../functions/regionConfigLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { refreshVenueEventsNow, placeShows, clearShows } = require('../../functions/venueEvents.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { richmondMove } = require('../../functions/richmondMoveLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { SOURCES } = require('../../functions/venueSources.js') as any;

const OWNER = 'owner-1';
const NORFOLK_OP = 'operator-norfolk';
const AUSTIN_OP = 'operator-austin';
const VISITOR = 'signed-in-visitor';
const NOW = new Date('2026-12-06T12:00:00Z');

let env: RulesTestEnvironment;
let owner: Firestore; let norfolkOp: Firestore; let austinOp: Firestore; let visitor: Firestore; let nobody: Firestore;
let app: ReturnType<typeof initializeApp>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let server: any;

const deps = { now: () => NOW, toTimestamp: (d: Date): unknown => Timestamp.fromDate(d), placeShows, clearShows, allowOrigins: [] };
const quiet = { log: () => undefined, warn: () => undefined, error: () => undefined };
const publicLookup = async (): Promise<{ address: string }[]> => [{ address: '93.184.216.34' }];

const norfolk = { name: 'Norfolk', state: 'VA', lat: 36.8508, lng: -76.2859, radiusMiles: 40, timeZone: 'America/New_York', status: 'live', sourcesFrom: 'database' };
const norva = { name: 'The NorVa', address: '317 Monticello Ave', city: 'Norfolk', state: 'VA', lat: 36.8497, lng: -76.2893 };
const listSource = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ kind: 'jsonld-list', listUrls: ['https://www.thenorva.com/events'], roomMap: {}, defaultRoom: 'the-norva-norfolk-va', ...extra });

const ids = async (path: string): Promise<string[]> => (await server.collection(path).get()).docs.map((d: { id: string }) => d.id).sort();
const logged = async (): Promise<Record<string, unknown>[]> => (await server.collection('adminLog').get()).docs.map((d: { data: () => Record<string, unknown> }) => d.data());
const show = (id: string, sourceId: string, regionId = 'norfolk-va'): Promise<unknown> => server.doc(`trialEvents/${id}`).set({ regionId, sourceId, title: id, start: Timestamp.fromDate(new Date('2026-12-20T01:00:00Z')) });

beforeAll(async () => {
  env = await startEnvironment();
  owner = env.authenticatedContext(OWNER).firestore() as unknown as Firestore;
  norfolkOp = env.authenticatedContext(NORFOLK_OP).firestore() as unknown as Firestore;
  austinOp = env.authenticatedContext(AUSTIN_OP).firestore() as unknown as Firestore;
  visitor = env.authenticatedContext(VISITOR).firestore() as unknown as Firestore;
  nobody = env.unauthenticatedContext().firestore() as unknown as Firestore;
  app = getApps().find((a: { name: string }) => a.name === 'region-admin-test') ?? initializeApp({ projectId: 'demo-stub-live' }, 'region-admin-test');
  server = getFirestore(app);
});

afterAll(async () => {
  await env.cleanup();
  await app?.delete?.();
});

beforeEach(async () => {
  await env.clearFirestore();
  await server.doc(`admins/${OWNER}`).set({ role: 'owner', regions: [] });
  await server.doc(`admins/${NORFOLK_OP}`).set({ role: 'operator', regions: ['norfolk-va'] });
  await server.doc(`admins/${AUSTIN_OP}`).set({ role: 'operator', regions: ['austin-tx'] });
  await server.doc('regions/norfolk-va').set(norfolk);
  await server.doc('regions/norfolk-va/rooms/the-norva-norfolk-va').set({ ...norva, tmVenueId: null });
  // Richmond as R1 left it: recorded by the reader, its sources still in code.
  await server.doc('regions/richmond-va').set({ name: 'Richmond', state: 'VA', lat: 37.5407, lng: -77.436, radiusMiles: 50, timeZone: 'America/New_York', status: 'live' });
});

describe('rooms and trial shows, from the app', () => {
  beforeEach(async () => {
    await show('norva-1', 'norfolk-va.thenorva-com');
    await server.doc('venueEvents/public-1').set({ regionId: 'norfolk-va', sourceId: 'x', title: 'Public', start: Timestamp.now() });
  });

  it('lets a region\'s admins read its rooms and its trial shows', async () => {
    for (const who of [owner, norfolkOp]) {
      await assertSucceeds(getDocs(collection(who, 'regions/norfolk-va/rooms')));
      await assertSucceeds(getDoc(doc(who, 'trialEvents/norva-1')));
      await assertSucceeds(getDocs(query(collection(who, 'trialEvents'), where('regionId', '==', 'norfolk-va'), where('sourceId', '==', 'norfolk-va.thenorva-com'))));
    }
  });

  it('keeps trial shows from everyone else, while public shows stay public', async () => {
    for (const who of [austinOp, visitor, nobody]) {
      await assertFails(getDocs(collection(who, 'regions/norfolk-va/rooms')));
      await assertFails(getDoc(doc(who, 'trialEvents/norva-1')));
      await assertFails(getDocs(query(collection(who, 'trialEvents'), where('regionId', '==', 'norfolk-va'))));
      await assertFails(getDocs(collection(who, 'trialEvents')));
      await assertSucceeds(getDoc(doc(who, 'venueEvents/public-1')));
    }
    // An operator cannot read trial shows by naming a region that is not theirs, or none.
    await assertFails(getDocs(collection(norfolkOp, 'trialEvents')));
  });

  it('cannot be written from the app, even by the owner', async () => {
    await assertFails(setDoc(doc(owner, 'regions/norfolk-va/rooms/new'), norva));
    await assertFails(setDoc(doc(owner, 'trialEvents/new'), { regionId: 'norfolk-va' }));
    await assertFails(deleteDoc(doc(norfolkOp, 'trialEvents/norva-1')));
    await assertFails(setDoc(doc(norfolkOp, 'regions/norfolk-va/sources/s'), { status: 'live' }));
  });
});

describe('adding and changing a region', () => {
  const roanoke = { name: 'Roanoke', state: 'VA', lat: 37.271, lng: -79.9414, radiusMiles: 40, timeZone: 'America/New_York', status: 'draft' };

  it('is the owner\'s alone', async () => {
    expect(await logic.saveRegion(server, OWNER, { region: roanoke }, deps)).toEqual({ regionId: 'roanoke-va' });
    expect((await server.doc('regions/roanoke-va').get()).data()).toEqual({ ...roanoke, sourcesFrom: 'database' });
    expect(await logged()).toMatchObject([{ by: OWNER, regionId: 'roanoke-va', action: 'region added', target: 'roanoke-va', before: null }]);

    await expect(logic.saveRegion(server, NORFOLK_OP, { region: { ...roanoke, name: 'Salem' } }, deps)).rejects.toBeInstanceOf(logic.Denied);
    await expect(logic.saveRegion(server, NORFOLK_OP, { regionId: 'norfolk-va', region: { ...norfolk, radiusMiles: 150 } }, deps)).rejects.toBeInstanceOf(logic.Denied);
    // Someone who is no admin is told nothing, not even that there is an owner.
    await expect(logic.saveRegion(server, VISITOR, { region: roanoke }, deps)).rejects.toBeInstanceOf(logic.Missing);
    await expect(logic.saveRegion(server, '', { region: roanoke }, deps)).rejects.toBeInstanceOf(logic.Missing);
    expect(await ids('regions')).toEqual(['norfolk-va', 'richmond-va', 'roanoke-va']);
  });

  it('refuses a second region of the same name, and bad details', async () => {
    await expect(logic.saveRegion(server, OWNER, { region: { ...roanoke, name: 'Norfolk' } }, deps)).rejects.toThrow(/already a region/);
    await expect(logic.saveRegion(server, OWNER, { region: { ...roanoke, name: 'Richmond' } }, deps)).rejects.toThrow(/already a region/);
    await expect(logic.saveRegion(server, OWNER, { region: { ...roanoke, timeZone: 'Eastern' } }, deps)).rejects.toBeInstanceOf(logic.NotValid);
  });

  it('will not change a region whose sources are still in code', async () => {
    await expect(logic.saveRegion(server, OWNER, { regionId: 'richmond-va', region: { ...roanoke, name: 'Richmond' } }, deps)).rejects.toThrow(/still kept in the app's code/);
    await expect(logic.saveRoom(server, OWNER, { regionId: 'richmond-va', room: norva }, deps)).rejects.toThrow(/still kept in the app's code/);
    await expect(logic.saveSource(server, OWNER, { regionId: 'richmond-va', source: listSource() }, deps)).rejects.toThrow(/still kept in the app's code/);
  });

  it('moves shows in and out of the app when a region goes live or back to draft', async () => {
    await server.doc('regions/norfolk-va').update({ status: 'draft' });
    await server.doc('regions/norfolk-va/sources/live-one').set({ status: 'live' });
    await server.doc('regions/norfolk-va/sources/trial-one').set({ status: 'trial' });
    await show('a', 'live-one');
    await show('b', 'trial-one');

    await logic.saveRegion(server, OWNER, { regionId: 'norfolk-va', region: { ...norfolk, status: 'live' } }, deps);
    expect(await ids('venueEvents')).toEqual(['a']);
    expect(await ids('trialEvents')).toEqual(['b']);

    await logic.saveRegion(server, OWNER, { regionId: 'norfolk-va', region: { ...norfolk, status: 'draft' } }, deps);
    expect(await ids('venueEvents')).toEqual([]);
    expect(await ids('trialEvents')).toEqual(['a', 'b']);
    expect((await logged()).map((l) => l.action).sort()).toEqual(['region changed', 'region changed']);
  });
});

describe('rooms', () => {
  it('are added and corrected by the region\'s admins, and logged', async () => {
    const annex = { ...norva, name: 'The Annex', address: '1 Granby St' };
    const { roomKey } = await logic.saveRoom(server, NORFOLK_OP, { regionId: 'norfolk-va', room: annex }, deps);
    expect(roomKey).toBe('the-annex-norfolk-va');
    expect((await server.doc(`regions/norfolk-va/rooms/${roomKey}`).get()).data()).toEqual({ ...annex, tmVenueId: null });

    // A second room of the same name gets its own key.
    expect((await logic.saveRoom(server, OWNER, { regionId: 'norfolk-va', room: annex }, deps)).roomKey).toBe('the-annex-norfolk-va-2');

    // A correction keeps the Ticketmaster match, which is not set from here.
    await server.doc('regions/norfolk-va/rooms/the-norva-norfolk-va').update({ tmVenueId: 'tm-abc' });
    await logic.saveRoom(server, NORFOLK_OP, { regionId: 'norfolk-va', roomKey: 'the-norva-norfolk-va', room: { ...norva, address: '317 Monticello Avenue', tmVenueId: 'tm-other' } }, deps);
    expect((await server.doc('regions/norfolk-va/rooms/the-norva-norfolk-va').get()).data()).toMatchObject({ address: '317 Monticello Avenue', tmVenueId: 'tm-abc' });

    const lines = await logged();
    expect(lines.map((l) => l.action).sort()).toEqual(['room added', 'room added', 'room changed']);
    expect(lines.find((l) => l.action === 'room changed')).toMatchObject({ by: NORFOLK_OP, target: 'the-norva-norfolk-va', before: { address: '317 Monticello Ave' }, after: { address: '317 Monticello Avenue' } });
  });

  it('are refused outside the region, from another region\'s operator, and from non-admins', async () => {
    await expect(logic.saveRoom(server, OWNER, { regionId: 'norfolk-va', room: { ...norva, lat: 37.5407, lng: -77.436 } }, deps)).rejects.toThrow(/outside its 40 miles/);
    await expect(logic.saveRoom(server, AUSTIN_OP, { regionId: 'norfolk-va', room: norva }, deps)).rejects.toBeInstanceOf(logic.Missing);
    await expect(logic.saveRoom(server, VISITOR, { regionId: 'norfolk-va', room: norva }, deps)).rejects.toBeInstanceOf(logic.Missing);
    await expect(logic.saveRoom(server, OWNER, { regionId: 'no-such-region', room: norva }, deps)).rejects.toBeInstanceOf(logic.Missing);
    await expect(logic.saveRoom(server, OWNER, { regionId: 'norfolk-va', roomKey: 'no-such-room', room: norva }, deps)).rejects.toBeInstanceOf(logic.Missing);
    await expect(logic.saveRoom(server, OWNER, { regionId: '../admins', room: norva }, deps)).rejects.toBeInstanceOf(logic.Missing);
    expect(await ids('regions/norfolk-va/rooms')).toEqual(['the-norva-norfolk-va']);
  });
});

describe('sources', () => {
  it('start on trial when an operator adds one', async () => {
    const saved = await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', source: listSource({ status: 'live', managedIn: 'code', linkPattern: '^(a+)+$' }) }, deps);
    expect(saved).toEqual({ sourceId: 'norfolk-va.thenorva-com', status: 'trial' });
    const stored = (await server.doc('regions/norfolk-va/sources/norfolk-va.thenorva-com').get()).data();
    expect(stored).toMatchObject({ label: 'thenorva.com', kind: 'jsonld-list', status: 'trial', managedIn: 'database', defaultRoom: 'the-norva-norfolk-va', addedBy: NORFOLK_OP });
    expect(stored).not.toHaveProperty('linkPattern');
    expect(await logged()).toMatchObject([{ by: NORFOLK_OP, regionId: 'norfolk-va', action: 'source added on trial', target: 'norfolk-va.thenorva-com' }]);
  });

  it('must name rooms of this region, and addresses on the public web', async () => {
    await expect(logic.saveSource(server, OWNER, { regionId: 'norfolk-va', source: listSource({ defaultRoom: 'broadberry' }) }, deps)).rejects.toThrow(/does not exist/);
    await expect(logic.saveSource(server, OWNER, { regionId: 'norfolk-va', source: listSource({ listUrls: ['https://169.254.169.254/'] }) }, deps)).rejects.toBeInstanceOf(logic.NotValid);
    await expect(logic.saveSource(server, AUSTIN_OP, { regionId: 'norfolk-va', source: listSource() }, deps)).rejects.toBeInstanceOf(logic.Missing);
    await expect(logic.saveSource(server, VISITOR, { regionId: 'norfolk-va', source: listSource() }, deps)).rejects.toBeInstanceOf(logic.Missing);
    expect(await ids('regions/norfolk-va/sources')).toEqual([]);
  });

  it('go live only on the owner\'s say, and their shows move at once', async () => {
    const { sourceId } = await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', source: listSource() }, deps);
    await show('norva-1', sourceId);
    await show('norva-2', sourceId);
    await show('someone-elses', 'another-source');

    await expect(logic.setSourceStatus(server, NORFOLK_OP, { regionId: 'norfolk-va', sourceId, status: 'live' }, deps)).rejects.toThrow(/Only the owner/);
    expect(await ids('venueEvents')).toEqual([]);

    expect(await logic.setSourceStatus(server, OWNER, { regionId: 'norfolk-va', sourceId, status: 'live' }, deps)).toEqual({ status: 'live', moved: 2 });
    expect(await ids('venueEvents')).toEqual(['norva-1', 'norva-2']);
    expect(await ids('trialEvents')).toEqual(['someone-elses']);

    // An operator can pause a live source, which takes its shows out of the app.
    expect(await logic.setSourceStatus(server, NORFOLK_OP, { regionId: 'norfolk-va', sourceId, status: 'paused' }, deps)).toEqual({ status: 'paused', moved: 2 });
    expect(await ids('venueEvents')).toEqual([]);
    expect(await ids('trialEvents')).toEqual(['norva-1', 'norva-2', 'someone-elses']);

    // Asking for the status it already has changes nothing and logs nothing.
    expect(await logic.setSourceStatus(server, NORFOLK_OP, { regionId: 'norfolk-va', sourceId, status: 'paused' }, deps)).toEqual({ status: 'paused', moved: 0 });
    await expect(logic.setSourceStatus(server, OWNER, { regionId: 'norfolk-va', sourceId, status: 'deleted' }, deps)).rejects.toBeInstanceOf(logic.NotValid);
    expect((await logged()).map((l) => l.action).sort()).toEqual(['source added on trial', 'source made live', 'source paused']);
  });

  it('stay out of the app while their region is a draft, even when made live', async () => {
    await server.doc('regions/norfolk-va').update({ status: 'draft' });
    const { sourceId } = await logic.saveSource(server, OWNER, { regionId: 'norfolk-va', source: listSource() }, deps);
    await show('norva-1', sourceId);
    await logic.setSourceStatus(server, OWNER, { regionId: 'norfolk-va', sourceId, status: 'live' }, deps);
    expect(await ids('venueEvents')).toEqual([]);
    expect(await ids('trialEvents')).toEqual(['norva-1']);
  });

  it('cannot be changed or removed by an operator once live', async () => {
    const { sourceId } = await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', source: listSource() }, deps);
    const elsewhere = listSource({ listUrls: ['https://www.thenorva.com/calendar'] });
    // On trial: the operator may change it.
    await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', sourceId, source: elsewhere }, deps);
    await logic.setSourceStatus(server, OWNER, { regionId: 'norfolk-va', sourceId, status: 'live' }, deps);
    await expect(logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', sourceId, source: listSource() }, deps)).rejects.toThrow(/only the owner can change it/);
    await expect(logic.removeSource(server, NORFOLK_OP, { regionId: 'norfolk-va', sourceId }, deps)).rejects.toThrow(/only the owner can remove it/);
    // The owner may, and a change keeps the status.
    expect(await logic.saveSource(server, OWNER, { regionId: 'norfolk-va', sourceId, source: listSource() }, deps)).toEqual({ sourceId, status: 'live' });
    expect((await server.doc(`regions/norfolk-va/sources/${sourceId}`).get()).data()).toMatchObject({ status: 'live', listUrls: ['https://www.thenorva.com/events'], addedBy: NORFOLK_OP });
    const change = (await logged()).filter((l) => l.action === 'source changed');
    expect(change).toHaveLength(2);
  });

  it('with a reader of their own cannot be changed here', async () => {
    await server.doc('regions/norfolk-va/sources/special').set({ kind: 'reveler', listUrls: ['https://special.example.com/'], defaultRoom: 'the-norva-norfolk-va', status: 'live', managedIn: 'database' });
    await expect(logic.saveSource(server, OWNER, { regionId: 'norfolk-va', sourceId: 'special', source: listSource() }, deps)).rejects.toThrow(/reader written specially/);
    // But it can be paused.
    await expect(logic.setSourceStatus(server, OWNER, { regionId: 'norfolk-va', sourceId: 'special', status: 'paused' }, deps)).resolves.toMatchObject({ status: 'paused' });
  });

  it('are removed with their reads and their shows, leaving a line in the log', async () => {
    const { sourceId } = await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', source: listSource() }, deps);
    await server.doc(`regions/norfolk-va/sources/${sourceId}/runs/r1`).set({ ok: true, readAt: Timestamp.now() });
    await show('norva-1', sourceId);
    await server.doc('venueEvents/norva-2').set({ regionId: 'norfolk-va', sourceId, title: 'x' });
    await server.doc('venueEvents/kept').set({ regionId: 'norfolk-va', sourceId: 'another-source', title: 'kept' });

    expect(await logic.removeSource(server, NORFOLK_OP, { regionId: 'norfolk-va', sourceId }, deps)).toEqual({ removed: true, shows: 2 });
    expect(await ids('regions/norfolk-va/sources')).toEqual([]);
    expect(await ids(`regions/norfolk-va/sources/${sourceId}/runs`)).toEqual([]);
    expect(await ids('venueEvents')).toEqual(['kept']);
    expect(await ids('trialEvents')).toEqual([]);
    expect((await logged()).find((l) => l.action === 'source removed')).toMatchObject({ target: sourceId, before: { label: 'thenorva.com', status: 'trial' }, after: null });
    await expect(logic.removeSource(server, OWNER, { regionId: 'norfolk-va', sourceId }, deps)).rejects.toBeInstanceOf(logic.Missing);
  });
});

describe('what the reader is told to read', () => {
  it('is Richmond from the code, plus any region kept in the database, until Richmond is moved', async () => {
    await logic.saveSource(server, OWNER, { regionId: 'norfolk-va', source: listSource() }, deps);
    const config = await loadConfig(server, quiet);
    expect(config.map((c: { region: { id: string }; fromCode: boolean }) => [c.region.id, c.fromCode])).toEqual([['richmond-va', true], ['norfolk-va', false]]);
    expect(config[0].sources.map((s: { id: string }) => s.id)).toEqual(SOURCES.map((s: { id: string }) => s.id));
    expect(config[1]).toMatchObject({ region: { id: 'norfolk-va', timeZone: 'America/New_York', status: 'live' }, rooms: { 'the-norva-norfolk-va': { key: 'the-norva-norfolk-va', name: 'The NorVa' } } });
    expect(config[1].sources).toMatchObject([{ id: 'norfolk-va.thenorva-com', kind: 'jsonld-list', defaultRoom: 'the-norva-norfolk-va', status: 'trial' }]);
    expect(config[1].region).not.toHaveProperty('sourcesFrom');
  });

  it('is Richmond from the database once it has been moved, with the same sources', async () => {
    const plan = richmondMove();
    for (const [key, room] of Object.entries(plan.rooms)) await server.doc(`regions/richmond-va/rooms/${key}`).set(room);
    for (const [id, source] of Object.entries(plan.sources)) await server.doc(`regions/richmond-va/sources/${id}`).set(source, { merge: true });
    await server.doc('regions/richmond-va').set(plan.region, { merge: true });

    const config = await loadConfig(server, quiet);
    const richmond = config.filter((c: { region: { id: string } }) => c.region.id === 'richmond-va');
    expect(richmond).toHaveLength(1);
    expect(richmond[0].fromCode).toBe(false);
    expect(richmond[0].sources.map((s: { id: string }) => s.id).sort()).toEqual(SOURCES.map((s: { id: string }) => s.id).sort());
    expect(richmond[0].rooms.camel).toMatchObject({ key: 'camel', name: 'The Camel', tmVenueId: 'tm-Z7r9jZaetE' });
    for (const source of richmond[0].sources) expect(source).not.toHaveProperty('linkPattern');
  });

  it('leaves out paused sources, and skips what it cannot read safely, saying so', async () => {
    const said: string[] = [];
    const log = { ...quiet, error: (line: string): void => { said.push(line); } };
    await server.doc('regions/norfolk-va/sources/paused').set({ kind: 'jsonld-list', listUrls: ['https://a.example.com/'], defaultRoom: 'the-norva-norfolk-va', status: 'paused' });
    await server.doc('regions/norfolk-va/sources/hand-edited').set({ kind: 'jsonld-pages', listUrls: ['https://b.example.com/'], linkPattern: '^(a+)+$', defaultRoom: 'the-norva-norfolk-va', status: 'live' });
    await server.doc('regions/norfolk-va/sources/good').set({ kind: 'jsonld-list', listUrls: ['https://c.example.com/'], defaultRoom: 'the-norva-norfolk-va', status: 'live' });
    await server.doc('regions/no-clock').set({ ...norfolk, timeZone: 'Eastern' });

    const config = await loadConfig(server, log);
    const inDatabase = config.filter((c: { fromCode: boolean }) => !c.fromCode);
    expect(inDatabase.map((c: { region: { id: string } }) => c.region.id)).toEqual(['norfolk-va']);
    expect(inDatabase[0].sources.map((s: { id: string }) => s.id)).toEqual(['good']);
    expect(said.join('\n')).toMatch(/hand-edited was skipped: it does not say where its show pages are/);
    expect(said.join('\n')).toMatch(/no-clock has no usable time zone/);
  });

  it('falls back to the code when the database cannot be read', async () => {
    const broken = { collection: () => ({ get: async (): Promise<never> => { throw new Error('unavailable'); } }) };
    const config = await loadConfig(broken, quiet);
    expect(config).toHaveLength(1);
    expect(config[0]).toMatchObject({ fromCode: true, region: { id: 'richmond-va' } });
  });
});

describe('a read of a region kept in the database', () => {
  const event = (name: string, startDate: string): unknown => ({ '@context': 'https://schema.org', '@type': 'MusicEvent', name, startDate, location: { '@type': 'Place', name: 'The NorVa' } });
  const page = `<html><script type="application/ld+json">${JSON.stringify([event('A Made-Up Band', '2026-12-20T23:30'), event('Another Act', '2026-12-21T20:00:00-05:00')])}</script></html>`;
  const fetched: string[] = [];
  const fetchImpl = async (url: string): Promise<Response> => {
    fetched.push(url);
    if (url.endsWith('/robots.txt')) return new Response('', { status: 200 });
    return new Response(page, { status: 200 });
  };
  const read = (): Promise<Record<string, { shows?: number; error?: string }>> => refreshVenueEventsNow({
    db: server, fetchImpl, now: NOW, pauseMs: 0, log: quiet, lookup: publicLookup,
    // Only the database's regions: Richmond's real sites are never read in a test.
    config: undefined, allowOrigins: [],
  });

  beforeEach(async () => {
    fetched.length = 0;
    // Richmond is moved to the database with no sources, so the code's list is not read.
    await server.doc('regions/richmond-va').set({ sourcesFrom: 'database' }, { merge: true });
  });

  it('keeps a trial source\'s shows where only admins can read them, in the region\'s own time', async () => {
    await server.doc('regions/norfolk-va').update({ timeZone: 'America/Chicago' });
    const { sourceId } = await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', source: listSource() }, deps);

    const summary = await read();
    expect(summary[sourceId].shows).toBe(2);
    expect(fetched).toEqual(['https://www.thenorva.com/robots.txt', 'https://www.thenorva.com/events']);
    expect(await ids('venueEvents')).toEqual([]);
    // 23:30 with no zone is read as the region's clock (Central), so the show is on the 20th there.
    expect(await ids('trialEvents')).toEqual(['the-norva-norfolk-va-2026-12-20-a-made-up-band', 'the-norva-norfolk-va-2026-12-21-another-act']);
    expect((await server.doc('trialEvents/the-norva-norfolk-va-2026-12-20-a-made-up-band').get()).data()).toMatchObject({ regionId: 'norfolk-va', sourceId, venueName: 'The NorVa', day: '2026-12-20', time: '23:30', city: 'Norfolk' });

    // The read is recorded on the source without disturbing what the admin saved.
    const stored = (await server.doc(`regions/norfolk-va/sources/${sourceId}`).get()).data();
    expect(stored).toMatchObject({ status: 'trial', managedIn: 'database', kind: 'jsonld-list', lastRun: { ok: true, shows: 2, byRoom: { 'the-norva-norfolk-va': 2 } }, rooms: [{ key: 'the-norva-norfolk-va', name: 'The NorVa' }] });
    expect(await ids(`regions/norfolk-va/sources/${sourceId}/runs`)).toHaveLength(1);
    // And the region's own record is not rewritten by the reader.
    expect((await server.doc('regions/norfolk-va').get()).data()).toMatchObject({ timeZone: 'America/Chicago', sourcesFrom: 'database' });
  });

  it('puts a live source\'s shows in the app, and clears its trial copies', async () => {
    const { sourceId } = await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', source: listSource() }, deps);
    await read();
    expect(await ids('trialEvents')).toHaveLength(2);
    await server.doc(`regions/norfolk-va/sources/${sourceId}`).update({ status: 'live' }); // as if by hand: no move
    await read();
    expect(await ids('venueEvents')).toHaveLength(2);
    expect(await ids('trialEvents')).toEqual([]);
  });

  it('does not read a paused source', async () => {
    const { sourceId } = await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', source: listSource() }, deps);
    await logic.setSourceStatus(server, NORFOLK_OP, { regionId: 'norfolk-va', sourceId, status: 'paused' }, deps);
    expect(await read()).toEqual({});
    expect(fetched).toEqual([]);
  });

  it('refuses to fetch an address that is not on the public web, and records why', async () => {
    const { sourceId } = await logic.saveSource(server, NORFOLK_OP, { regionId: 'norfolk-va', source: listSource() }, deps);
    const summary = await refreshVenueEventsNow({ db: server, fetchImpl, now: NOW, pauseMs: 0, log: quiet, lookup: async () => [{ address: '10.0.0.7' }] });
    expect(summary[sourceId].error).toMatch(/not the address of a public website/);
    expect(fetched).toEqual([]);
    expect((await server.doc(`regions/norfolk-va/sources/${sourceId}`).get()).data().lastRun).toMatchObject({ ok: false });
  });
});
