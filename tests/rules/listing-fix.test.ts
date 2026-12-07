// Fixing one listing, against the Firestore emulator (functions/listingFixLogic.js): who may,
// which shows, what is stored and what the public may read. Ticketmaster is a made-up stand-in.
// Runs with `npm run test:rules`.

import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp as AppTimestamp, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where, type Firestore } from 'firebase/firestore';
import { startEnvironment } from './helpers';

const require = createRequire(import.meta.url);
const { initializeApp, getApps } = require('../../functions/node_modules/firebase-admin/lib/app/index.js');
const { getFirestore, Timestamp } = require('../../functions/node_modules/firebase-admin/lib/firestore/index.js');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fixes = require('../../functions/listingFixLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const logic = require('../../functions/regionAdminLogic.js') as any;

const OWNER = 'owner-1';
const RICHMOND_OP = 'operator-richmond';
const NORFOLK_OP = 'operator-norfolk';
const VISITOR = 'signed-in-visitor';
const NOW = new Date('2026-12-07T12:00:00Z');
const SHOW_START = new Date('2026-12-20T01:00:00Z');

let env: RulesTestEnvironment;
let visitor: Firestore; let nobody: Firestore; let owner: Firestore;
let app: ReturnType<typeof initializeApp>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any;

const tmShows: Record<string, unknown> = {
  InRichmond: { name: 'A Touring Band', dates: { start: { dateTime: SHOW_START.toISOString() } }, _embedded: { venues: [{ name: 'The Arena', location: { latitude: '37.54', longitude: '-77.43' } }] } },
  InNorfolk: { name: 'Somewhere Else', dates: { start: { dateTime: SHOW_START.toISOString() } }, _embedded: { venues: [{ name: 'Far Hall', location: { latitude: '36.85', longitude: '-76.29' } }] } },
};
const asked: string[] = [];
const deps = {
  now: () => NOW,
  toTimestamp: (d: Date): unknown => Timestamp.fromDate(d),
  lookUpTicketmaster: async (id: string): Promise<unknown> => { asked.push(id); if (id === 'Down') throw new Error('503'); return tmShows[id] ?? null; },
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const data = async (path: string): Promise<Record<string, any> | undefined> => (await db.doc(path).get()).data();
const set = (uid: string, eventId: string, fix: Record<string, unknown>, regionId = 'richmond-va'): Promise<unknown> => fixes.setListingFix(db, uid, { regionId, eventId, fix }, deps);

beforeAll(async () => {
  env = await startEnvironment();
  visitor = env.authenticatedContext(VISITOR).firestore() as unknown as Firestore;
  owner = env.authenticatedContext(OWNER).firestore() as unknown as Firestore;
  nobody = env.unauthenticatedContext().firestore() as unknown as Firestore;
  app = getApps().find((a: { name: string }) => a.name === 'listing-fix-test') ?? initializeApp({ projectId: 'demo-stub-live' }, 'listing-fix-test');
  db = getFirestore(app);
});

afterAll(async () => {
  await env.cleanup();
  await app?.delete?.();
});

beforeEach(async () => {
  await env.clearFirestore();
  asked.length = 0;
  await db.doc(`admins/${OWNER}`).set({ role: 'owner', regions: [] });
  await db.doc(`admins/${RICHMOND_OP}`).set({ role: 'operator', regions: ['richmond-va'] });
  await db.doc(`admins/${NORFOLK_OP}`).set({ role: 'operator', regions: ['norfolk-va'] });
  await db.doc('regions/richmond-va').set({ name: 'Richmond', state: 'VA', lat: 37.5407, lng: -77.436, radiusMiles: 50, timeZone: 'America/New_York', status: 'live', sourcesFrom: 'database' });
  await db.doc('regions/norfolk-va').set({ name: 'Norfolk', state: 'VA', lat: 36.8508, lng: -76.2859, radiusMiles: 40, timeZone: 'America/New_York', status: 'live', sourcesFrom: 'database' });
  await db.doc('venueEvents/camel-2026-12-20-a-band').set({ regionId: 'richmond-va', title: 'A Band w/ Another', venueName: 'The Camel', start: Timestamp.fromDate(SHOW_START), lat: 37.55, lng: -77.46 });
  await db.doc('venueEvents/norva-2026-12-20-x').set({ regionId: 'norfolk-va', title: 'X', venueName: 'The NorVa', start: Timestamp.fromDate(SHOW_START) });
});

describe('fixing a show read from a venue\'s website', () => {
  it('stores what the app needs, the reason and a few facts, never who did it, and logs it', async () => {
    expect(await set(RICHMOND_OP, 'vv-camel-2026-12-20-a-band', { hidden: true, reason: 'A duplicate of another listing' })).toMatchObject({ eventId: 'vv-camel-2026-12-20-a-band' });
    const fix = await data('eventFixes/vv-camel-2026-12-20-a-band');
    expect(fix).toMatchObject({ regionId: 'richmond-va', hidden: true, soldOut: false, cancelled: false, reason: 'A duplicate of another listing', show: { title: 'A Band w/ Another', venueName: 'The Camel' } });
    expect(Object.keys(fix!).sort()).toEqual(['at', 'cancelled', 'hidden', 'reason', 'regionId', 'show', 'soldOut', 'until']);
    expect(JSON.stringify(fix)).not.toContain(RICHMOND_OP);
    // It lapses a day and a half after the show starts.
    expect(fix!.until.toDate().toISOString()).toBe(new Date(SHOW_START.getTime() + 36 * 3600 * 1000).toISOString());
    const log = (await db.collection('adminLog').get()).docs.map((d: { data: () => unknown }) => d.data());
    expect(log).toMatchObject([{ by: RICHMOND_OP, regionId: 'richmond-va', action: 'show hidden', target: 'vv-camel-2026-12-20-a-band', before: null, after: { hidden: true, reason: 'A duplicate of another listing' } }]);
    expect(asked).toEqual([]);
  });

  it('can be changed and undone, each with a line in the log', async () => {
    await set(RICHMOND_OP, 'vv-camel-2026-12-20-a-band', { soldOut: true });
    await set(OWNER, 'vv-camel-2026-12-20-a-band', { cancelled: true, reason: 'The venue posted it' });
    expect(await data('eventFixes/vv-camel-2026-12-20-a-band')).toMatchObject({ soldOut: false, cancelled: true, reason: 'The venue posted it' });
    expect(await fixes.removeListingFix(db, RICHMOND_OP, { regionId: 'richmond-va', eventId: 'vv-camel-2026-12-20-a-band' }, deps)).toEqual({ removed: true });
    expect(await data('eventFixes/vv-camel-2026-12-20-a-band')).toBeUndefined();
    expect(await fixes.removeListingFix(db, RICHMOND_OP, { regionId: 'richmond-va', eventId: 'vv-camel-2026-12-20-a-band' }, deps)).toEqual({ removed: false });
    const actions = (await db.collection('adminLog').get()).docs.map((d: { data: () => { action: string } }) => d.data().action).sort();
    expect(actions).toEqual(['listing fix changed', 'listing fix undone', 'show marked sold out']);
  });

  it('is refused for another region\'s show, a show that is not listed, and for anyone not an admin of the region', async () => {
    await expect(set(RICHMOND_OP, 'vv-norva-2026-12-20-x', { soldOut: true })).rejects.toThrow(/another region/);
    await expect(set(RICHMOND_OP, 'vv-no-such-show', { soldOut: true })).rejects.toBeInstanceOf(logic.Missing);
    await expect(set(NORFOLK_OP, 'vv-camel-2026-12-20-a-band', { soldOut: true })).rejects.toBeInstanceOf(logic.Missing);
    await expect(set(VISITOR, 'vv-camel-2026-12-20-a-band', { soldOut: true })).rejects.toBeInstanceOf(logic.Missing);
    await expect(set(RICHMOND_OP, 'bit-12345', { soldOut: true })).rejects.toThrow(/Only shows read from venues/);
    await expect(set(RICHMOND_OP, 'vv-camel-2026-12-20-a-band', {})).rejects.toThrow(/Choose what to do/);
    expect((await db.collection('eventFixes').get()).size).toBe(0);
    // Nor undone from another region.
    await set(OWNER, 'vv-camel-2026-12-20-a-band', { soldOut: true });
    await expect(fixes.removeListingFix(db, NORFOLK_OP, { regionId: 'norfolk-va', eventId: 'vv-camel-2026-12-20-a-band' }, deps)).rejects.toBeInstanceOf(logic.Missing);
    expect(await data('eventFixes/vv-camel-2026-12-20-a-band')).toBeDefined();
  });
});

describe('fixing one of Ticketmaster\'s shows', () => {
  it('asks Ticketmaster where the show is, and only fixes it in its own region', async () => {
    await set(RICHMOND_OP, 'tm-InRichmond', { cancelled: true });
    expect(asked).toEqual(['InRichmond']);
    expect(await data('eventFixes/tm-InRichmond')).toMatchObject({ cancelled: true, show: { title: 'A Touring Band', venueName: 'The Arena' } });
    await expect(set(RICHMOND_OP, 'tm-InNorfolk', { hidden: true, reason: 'Not a show' })).rejects.toThrow(/not in Richmond/);
    await expect(set(RICHMOND_OP, 'tm-Unknown', { soldOut: true })).rejects.toThrow(/no such show/);
    await expect(set(RICHMOND_OP, 'tm-Down', { soldOut: true })).rejects.toThrow(/did not answer/);
    expect((await db.collection('eventFixes').get()).docs.map((d: { id: string }) => d.id)).toEqual(['tm-InRichmond']);
  });
});

describe('what the app may read and write', () => {
  it('lets anyone read fixes, so every visitor\'s app can apply them', async () => {
    await set(OWNER, 'vv-camel-2026-12-20-a-band', { hidden: true, reason: 'Not a show' });
    for (const who of [nobody, visitor]) {
      await assertSucceeds(getDoc(doc(who, 'eventFixes/vv-camel-2026-12-20-a-band')));
      await assertSucceeds(getDocs(query(collection(who, 'eventFixes'), where('until', '>=', AppTimestamp.fromDate(NOW)))));
    }
  });

  it('lets nobody write a fix from the app, not even the owner', async () => {
    await set(OWNER, 'vv-camel-2026-12-20-a-band', { soldOut: true });
    await assertFails(setDoc(doc(owner, 'eventFixes/tm-x'), { hidden: true }));
    await assertFails(setDoc(doc(visitor, 'eventFixes/vv-camel-2026-12-20-a-band'), { hidden: true }));
    await assertFails(deleteDoc(doc(owner, 'eventFixes/vv-camel-2026-12-20-a-band')));
  });
});
