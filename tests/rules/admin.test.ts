// The admin's records, against the Firestore emulator: who may read regions, sources, runs and
// the log (nobody may write any of them from the app), and what the venue reader stores about
// each read. Runs with `npm run test:rules`. No real venue site is read: the reader is given a
// made-up page.

import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where, type Firestore } from 'firebase/firestore';
import { startEnvironment } from './helpers';

const require = createRequire(import.meta.url);
const { initializeApp, getApps } = require('../../functions/node_modules/firebase-admin/lib/app/index.js');
const { getFirestore, Timestamp } = require('../../functions/node_modules/firebase-admin/lib/firestore/index.js');
const { recordRun, RICHMOND } = require('../../functions/regionRunsLogic.js');
const { writeAdminLog } = require('../../functions/adminLogLogic.js');
const { refreshVenueEventsNow } = require('../../functions/venueEvents.js');
const { ROOMS } = require('../../functions/venueSources.js');

// Made-up sites the reader's address guard lets through in these tests. Nothing is fetched.
const TEST_SITES = ['https://canal.test', 'https://ember.test'];

const OWNER = 'owner-1';
const RICHMOND_OP = 'operator-richmond';
const NORFOLK_OP = 'operator-norfolk';
const VISITOR = 'signed-in-visitor';

let env: RulesTestEnvironment;
let owner: Firestore; let richmondOp: Firestore; let norfolkOp: Firestore; let visitor: Firestore; let nobody: Firestore;
let app: ReturnType<typeof initializeApp>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let server: any;

const toTimestamp = (d: Date): unknown => Timestamp.fromDate(d);

beforeAll(async () => {
  env = await startEnvironment();
  owner = env.authenticatedContext(OWNER).firestore() as unknown as Firestore;
  richmondOp = env.authenticatedContext(RICHMOND_OP).firestore() as unknown as Firestore;
  norfolkOp = env.authenticatedContext(NORFOLK_OP).firestore() as unknown as Firestore;
  visitor = env.authenticatedContext(VISITOR).firestore() as unknown as Firestore;
  nobody = env.unauthenticatedContext().firestore() as unknown as Firestore;
  app = getApps().find((a: { name: string }) => a.name === 'admin-test') ?? initializeApp({ projectId: 'demo-stub-live' }, 'admin-test');
  server = getFirestore(app);
});

afterAll(async () => {
  await env.cleanup();
  await app?.delete?.();
});

beforeEach(async () => {
  await env.clearFirestore();
  await server.doc(`admins/${OWNER}`).set({ role: 'owner', regions: [] });
  await server.doc(`admins/${RICHMOND_OP}`).set({ role: 'operator', regions: ['richmond-va'] });
  await server.doc(`admins/${NORFOLK_OP}`).set({ role: 'operator', regions: ['norfolk-va'] });
  await server.doc('regions/richmond-va').set({ name: 'Richmond', state: 'VA', status: 'live' });
  await server.doc('regions/norfolk-va').set({ name: 'Norfolk', state: 'VA', status: 'draft' });
  await server.doc('regions/richmond-va/sources/ember').set({ label: 'embermusichall.com' });
  await server.doc('regions/richmond-va/sources/ember/runs/r1').set({ ok: true, shows: 13, readAt: Timestamp.now() });
  await server.doc('regions/norfolk-va/sources/norva').set({ label: 'thenorva.com' });
  await server.doc('adminLog/l1').set({ by: OWNER, regionId: 'richmond-va', action: 'test', target: 'x', at: Timestamp.now() });
  await server.doc('adminLog/l2').set({ by: OWNER, regionId: 'norfolk-va', action: 'test', target: 'y', at: Timestamp.now() });
});

describe('admin records', () => {
  it('lets a person read their own, and nobody read another\'s', async () => {
    await assertSucceeds(getDoc(doc(richmondOp, `admins/${RICHMOND_OP}`)));
    await assertSucceeds(getDoc(doc(visitor, `admins/${VISITOR}`))); // not an admin: reads "no such record"
    await assertFails(getDoc(doc(richmondOp, `admins/${OWNER}`)));
    await assertFails(getDoc(doc(owner, `admins/${RICHMOND_OP}`)));
    await assertFails(getDoc(doc(nobody, `admins/${OWNER}`)));
  });

  it('cannot be listed, made or changed from the app, even by the owner', async () => {
    await assertFails(getDocs(collection(owner, 'admins')));
    await assertFails(setDoc(doc(visitor, `admins/${VISITOR}`), { role: 'owner', regions: [] }));
    await assertFails(setDoc(doc(richmondOp, `admins/${RICHMOND_OP}`), { role: 'owner', regions: [] }));
    await assertFails(deleteDoc(doc(owner, `admins/${RICHMOND_OP}`)));
  });
});

describe('regions, sources and runs', () => {
  it('lets the owner read and list every region', async () => {
    await assertSucceeds(getDocs(collection(owner, 'regions')));
    await assertSucceeds(getDoc(doc(owner, 'regions/norfolk-va')));
    await assertSucceeds(getDocs(collection(owner, 'regions/richmond-va/sources')));
    await assertSucceeds(getDocs(collection(owner, 'regions/richmond-va/sources/ember/runs')));
  });

  it('lets an operator read their own region and nothing of another', async () => {
    await assertSucceeds(getDoc(doc(richmondOp, 'regions/richmond-va')));
    await assertSucceeds(getDocs(collection(richmondOp, 'regions/richmond-va/sources')));
    await assertSucceeds(getDoc(doc(richmondOp, 'regions/richmond-va/sources/ember/runs/r1')));
    await assertFails(getDoc(doc(richmondOp, 'regions/norfolk-va')));
    await assertFails(getDocs(collection(richmondOp, 'regions/norfolk-va/sources')));
    await assertFails(getDocs(collection(richmondOp, 'regions'))); // listing would include Norfolk
    await assertFails(getDoc(doc(norfolkOp, 'regions/richmond-va/sources/ember/runs/r1')));
  });

  it('shows a signed-in person with no role, or someone signed out, only that a live region exists', async () => {
    for (const who of [visitor, nobody]) {
      // A live region's name, centre and radius are public: the app uses them to find nearby shows.
      await assertSucceeds(getDoc(doc(who, 'regions/richmond-va')));
      await assertSucceeds(getDocs(query(collection(who, 'regions'), where('status', '==', 'live'))));
      // A draft region is not, and neither is anything under any region.
      await assertFails(getDoc(doc(who, 'regions/norfolk-va')));
      await assertFails(getDocs(collection(who, 'regions')));
      await assertFails(getDocs(query(collection(who, 'regions'), where('status', '==', 'draft'))));
      await assertFails(getDoc(doc(who, 'regions/no-such-region')));
      await assertFails(getDocs(collection(who, 'regions/richmond-va/sources')));
      await assertFails(getDocs(collection(who, 'regions/richmond-va/rooms')));
      await assertFails(getDoc(doc(who, 'regions/richmond-va/sources/ember/runs/r1')));
    }
  });

  it('cannot be written from the app by anyone', async () => {
    for (const who of [owner, richmondOp, visitor]) {
      await assertFails(setDoc(doc(who, 'regions/richmond-va'), { name: 'Changed' }));
      await assertFails(setDoc(doc(who, 'regions/new-region'), { name: 'New' }));
      await assertFails(setDoc(doc(who, 'regions/richmond-va/sources/ember'), { label: 'changed' }));
      await assertFails(setDoc(doc(who, 'regions/richmond-va/sources/ember/runs/r2'), { ok: true }));
      await assertFails(deleteDoc(doc(who, 'regions/richmond-va/sources/ember/runs/r1')));
    }
  });
});

describe('the admin log', () => {
  it('is read by the admins of the region a line is about', async () => {
    await assertSucceeds(getDoc(doc(owner, 'adminLog/l2')));
    await assertSucceeds(getDoc(doc(richmondOp, 'adminLog/l1')));
    await assertSucceeds(getDocs(query(collection(richmondOp, 'adminLog'), where('regionId', '==', 'richmond-va'))));
    await assertFails(getDoc(doc(richmondOp, 'adminLog/l2')));
    await assertFails(getDocs(query(collection(richmondOp, 'adminLog'), where('regionId', '==', 'norfolk-va'))));
    await assertFails(getDoc(doc(visitor, 'adminLog/l1')));
  });

  it('cannot be written or cleared from the app', async () => {
    await assertFails(setDoc(doc(owner, 'adminLog/l3'), { by: OWNER, regionId: 'richmond-va', action: 'x', target: 'y' }));
    await assertFails(deleteDoc(doc(owner, 'adminLog/l1')));
  });

  it('gets a line from the server-side helper', async () => {
    const id = await writeAdminLog(server, { by: OWNER, regionId: 'richmond-va', action: 'hide-show', target: 'venueEvents/abc', after: { hidden: true } }, { now: new Date('2026-12-06T12:00:00Z'), toTimestamp });
    const line = (await server.doc(`adminLog/${id}`).get()).data();
    expect(line).toMatchObject({ by: OWNER, regionId: 'richmond-va', action: 'hide-show', target: 'venueEvents/abc', before: null, after: { hidden: true } });
    expect(line.at.toDate().toISOString()).toBe('2026-12-06T12:00:00.000Z');
  });
});

describe('what the reader records', () => {
  const source = { id: 'testroom', label: 'testroom.test', kind: 'jsonld-list', listUrls: ['https://testroom.test/'], rooms: { 'test room': 'testroom' }, defaultRoom: 'testroom' };
  const rooms = { testroom: { key: 'testroom', name: 'Test Room' } };

  it('makes the region and the source, keeps the run, and sets the latest run on the source', async () => {
    await env.clearFirestore();
    const now = new Date('2026-12-06T12:00:00Z');
    await recordRun(server, { source, rooms, outcome: { records: [{ venueKey: 'testroom' }, { venueKey: 'testroom' }], notes: { pages: 1, unrecognised: 0, failed: 0 } }, now, toTimestamp });

    expect((await server.doc('regions/richmond-va').get()).data()).toEqual({ name: 'Richmond', state: 'VA', lat: RICHMOND.lat, lng: RICHMOND.lng, radiusMiles: 50, timeZone: 'America/New_York', status: 'live' });
    const stored = (await server.doc('regions/richmond-va/sources/testroom').get()).data();
    expect(stored).toMatchObject({ label: 'testroom.test', kind: 'jsonld-list', listUrls: ['https://testroom.test/'], rooms: [{ key: 'testroom', name: 'Test Room' }], managedIn: 'code' });
    expect(stored.lastRun).toMatchObject({ ok: true, shows: 2, byRoom: { testroom: 2 } });
    const runs = await server.collection('regions/richmond-va/sources/testroom/runs').get();
    expect(runs.docs.map((d: { id: string }) => d.id)).toEqual(['2026-12-06T12-00-00-000Z']);
  });

  it('keeps only the newest runs', async () => {
    await env.clearFirestore();
    for (let i = 0; i < 6; i += 1) {
      const now = new Date(Date.UTC(2026, 11, 1 + i, 12));
      await recordRun(server, { source, rooms, outcome: { records: [], notes: {} }, now, toTimestamp, keep: 4 });
    }
    const runs = await server.collection('regions/richmond-va/sources/testroom/runs').orderBy('readAt').get();
    expect(runs.docs.map((d: { id: string }) => d.id.slice(0, 10))).toEqual(['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  });

  it('does not overwrite what an admin later changes about a region', async () => {
    await env.clearFirestore();
    await server.doc('regions/richmond-va').set({ name: 'Richmond', note: 'kept' });
    await recordRun(server, { source, rooms, outcome: { error: 'timeout' }, now: new Date('2026-12-06T12:00:00Z'), toTimestamp });
    expect((await server.doc('regions/richmond-va').get()).data().note).toBe('kept');
  });

  it('is written by a real read: one source that works and one that does not', async () => {
    await env.clearFirestore();
    const now = new Date('2026-12-06T12:00:00Z');
    const event = { '@context': 'https://schema.org', '@type': 'MusicEvent', name: 'A Made-Up Band', startDate: '2026-12-20T20:00:00-05:00', url: 'https://canal.test/e/1', location: { '@type': 'Place', name: 'The Canal Club' } };
    const page = `<html><script type="application/ld+json">${JSON.stringify([event])}</script></html>`;
    const fetchImpl = async (url: string): Promise<Response> => {
      if (url.endsWith('/robots.txt')) return new Response('', { status: 200 });
      if (url.startsWith('https://canal.test')) return new Response(page, { status: 200 });
      return new Response('down', { status: 503 });
    };
    const quiet = { log: () => undefined, warn: () => undefined, error: () => undefined };
    const sources = [
      { id: 'canalclub', label: 'canal.test', kind: 'jsonld-list', listUrls: ['https://canal.test/'], rooms: { 'the canal club': 'canalclub' }, defaultRoom: 'canalclub', status: 'live' },
      { id: 'ember', label: 'ember.test', kind: 'jsonld-list', listUrls: ['https://ember.test/'], rooms: { 'ember music hall': 'ember' }, defaultRoom: 'ember', status: 'live' },
    ];
    const config = [{ region: RICHMOND, rooms: ROOMS, sources, fromCode: true }];
    // A show from an earlier read of the source that is about to fail: it must be kept.
    await server.doc('venueEvents/ember-old').set({ sourceId: 'ember', title: 'Kept', start: Timestamp.fromDate(new Date('2026-12-30T01:00:00Z')) });

    const summary = await refreshVenueEventsNow({ db: server, fetchImpl, now, config, pauseMs: 0, log: quiet, allowOrigins: TEST_SITES });

    expect(summary.canalclub.shows).toBe(1);
    expect((await server.doc('venueEvents/canalclub-2026-12-20-a-made-up-band').get()).data()).toMatchObject({ regionId: 'richmond-va', sourceId: 'canalclub' });
    expect(summary.ember.error).toContain('503');
    const good = (await server.doc('regions/richmond-va/sources/canalclub').get()).data();
    expect(good.lastRun).toMatchObject({ ok: true, shows: 1, pages: 1, byRoom: { canalclub: 1 } });
    const bad = (await server.doc('regions/richmond-va/sources/ember').get()).data();
    expect(bad.lastRun.ok).toBe(false);
    expect(bad.lastRun.error).toContain('503');
    expect((await server.doc('venueEvents/ember-old').get()).exists).toBe(true);
    expect((await server.collection('regions/richmond-va/sources/ember/runs').get()).size).toBe(1);
  });

  it('can be switched off, and a failure to record never stops the reading', async () => {
    await env.clearFirestore();
    const fetchImpl = async (): Promise<Response> => new Response('', { status: 200 });
    const quiet = { log: () => undefined, warn: () => undefined, error: () => undefined };
    const sources = [{ id: 'canalclub', label: 'canal.test', kind: 'jsonld-list', listUrls: ['https://canal.test/'], defaultRoom: 'canalclub', status: 'live' }];
    await refreshVenueEventsNow({ db: server, fetchImpl, config: [{ region: RICHMOND, rooms: ROOMS, sources, fromCode: true }], pauseMs: 0, log: quiet, keepRuns: false, allowOrigins: TEST_SITES });
    expect((await server.collection('regions').get()).size).toBe(0);

    // A region with an id the database refuses: recording fails, the summary still comes back.
    const summary = await refreshVenueEventsNow({ db: server, fetchImpl, config: [{ region: { ...RICHMOND, id: '' }, rooms: ROOMS, sources, fromCode: true }], pauseMs: 0, log: quiet, allowOrigins: TEST_SITES });
    expect(summary.canalclub.shows).toBe(0);
  });
});
