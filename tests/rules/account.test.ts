// "Delete my account", run for real against the Firestore, Storage and Auth emulators: one
// person is deleted, another is left. Everything of the first must be gone; nothing of the
// second may be touched. Runs with `npm run test:rules`.

import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { initializeApp, getApps } = require('../../functions/node_modules/firebase-admin/lib/app/index.js');
const { getFirestore, FieldValue } = require('../../functions/node_modules/firebase-admin/lib/firestore/index.js');
const { getStorage } = require('../../functions/node_modules/firebase-admin/lib/storage/index.js');
const { getAuth } = require('../../functions/node_modules/firebase-admin/lib/auth/index.js');
const { deleteAccountData, signedInRecently } = require('../../functions/deleteAccountLogic.js');

const PROJECT = 'demo-stub-live';
const BUCKET = 'demo-stub-live.appspot.com';
const GONE = 'person-gone';
const STAY = 'person-stay';

let app: ReturnType<typeof initializeApp>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any; let bucket: any; let auth: any;

beforeAll(() => {
  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  app = getApps().find((a: { name: string }) => a.name === 'account-test') ?? initializeApp({ projectId: PROJECT, storageBucket: BUCKET }, 'account-test');
  db = getFirestore(app);
  bucket = getStorage(app).bucket(BUCKET);
  auth = getAuth(app);
});

afterAll(async () => {
  await app?.delete?.();
});

async function clearAll(): Promise<void> {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8686'}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  const [files] = await bucket.getFiles();
  await Promise.all(files.map((f: { delete: () => Promise<void> }) => f.delete()));
  for (const uid of [GONE, STAY]) await auth.deleteUser(uid).catch(() => undefined);
}

async function seed(): Promise<void> {
  await auth.createUser({ uid: GONE, email: 'gone@example.test' });
  await auth.createUser({ uid: STAY, email: 'stay@example.test' });
  const stub = (userId: string, visibility = 'private', extra = {}) => ({ userId, artistName: 'A Band', venueName: 'A Hall', date: '2025-01-01', visibility, ...extra });
  await db.doc('stubs/g1').set(stub(GONE));
  await db.doc('stubs/g2').set(stub(GONE, 'public'));
  await db.doc('stubs/legacy-g').set(stub(GONE));
  await db.doc('stubs/s1').set(stub(STAY, 'public', {
    reactions: [{ userId: GONE, type: 'fire' }, { userId: STAY, type: 'heart' }],
    comments: [{ userId: GONE, body: 'was there' }, { userId: STAY, body: 'me too' }],
  }));
  await db.doc(`users/${GONE}`).set({ email: 'gone@example.test' });
  await db.doc(`users/${GONE}/playlists/p1`).set({ name: 'p' });
  await db.doc(`users/${GONE}/imports/b1`).set({ at: 1 });
  await db.doc(`users/${GONE}/imports/b1/rows/r1`).set({ line: 'x' });
  await db.doc(`users/${STAY}`).set({ email: 'stay@example.test' });
  await db.doc(`users/${STAY}/playlists/p1`).set({ name: 'q' });
  await db.doc(`profiles/${GONE}`).set({ displayName: 'Gone', followers: [STAY], following: [STAY] });
  await db.doc(`profiles/${STAY}`).set({ displayName: 'Stay', followers: [GONE], following: [GONE] });
  await db.doc(`usage/${GONE}`).set({ day: '2025-01-01' });
  await db.doc(`appleUsage/${GONE}`).set({ day: '2025-01-01' });
  await db.doc(`usage/${STAY}`).set({ day: '2025-01-01' });
  await db.doc('venueNotes/n1').set({ userId: GONE, text: 'mine' });
  await db.doc('venueNotes/n2').set({ userId: STAY, text: 'theirs' });
  await db.doc('briefings/shared').set({ summary: 'shared cache' });
  const put = (path: string) => bucket.file(path).save(Buffer.from('x'), { contentType: 'image/jpeg' });
  await put(`users/${GONE}/stubs/g1/a.jpg`);
  await put(`users/${GONE}/stubs/g1/a-thumb.jpg`);
  await put('stubs/legacy-g/old.jpg');
  await put(`users/${STAY}/stubs/s1/b.jpg`);
  await put('stubs/s1/old.jpg');
}

const exists = async (path: string): Promise<boolean> => (await db.doc(path).get()).exists;
const fileExists = async (path: string): Promise<boolean> => (await bucket.file(path).exists())[0];

describe('deleteAccountData', () => {
  beforeEach(async () => {
    await clearAll();
    await seed();
  });

  it('removes everything of the person, and nothing of anyone else', async () => {
    const done = await deleteAccountData({ db, bucket, auth, FieldValue }, GONE);
    expect(done).toMatchObject({ shows: 3, venueNotes: 1, othersShowsCleaned: 1, signIn: true });

    // Theirs: gone.
    for (const path of ['stubs/g1', 'stubs/g2', 'stubs/legacy-g', `users/${GONE}`, `users/${GONE}/playlists/p1`,
      `users/${GONE}/imports/b1`, `users/${GONE}/imports/b1/rows/r1`, `profiles/${GONE}`, `usage/${GONE}`,
      `appleUsage/${GONE}`, 'venueNotes/n1']) {
      expect(await exists(path), path).toBe(false);
    }
    for (const path of [`users/${GONE}/stubs/g1/a.jpg`, `users/${GONE}/stubs/g1/a-thumb.jpg`, 'stubs/legacy-g/old.jpg']) {
      expect(await fileExists(path), path).toBe(false);
    }
    await expect(auth.getUser(GONE)).rejects.toMatchObject({ code: 'auth/user-not-found' });

    // Everyone else's: untouched, except that the deleted person's marks on it are gone.
    for (const path of ['stubs/s1', `users/${STAY}`, `users/${STAY}/playlists/p1`, `profiles/${STAY}`, `usage/${STAY}`, 'venueNotes/n2', 'briefings/shared']) {
      expect(await exists(path), path).toBe(true);
    }
    for (const path of [`users/${STAY}/stubs/s1/b.jpg`, 'stubs/s1/old.jpg']) {
      expect(await fileExists(path), path).toBe(true);
    }
    expect((await auth.getUser(STAY)).uid).toBe(STAY);
    const other = (await db.doc(`profiles/${STAY}`).get()).data();
    expect(other.followers).toEqual([]);
    expect(other.following).toEqual([]);
    const show = (await db.doc('stubs/s1').get()).data();
    expect(show.reactions).toEqual([{ userId: STAY, type: 'heart' }]);
    expect(show.comments).toEqual([{ userId: STAY, body: 'me too' }]);
  });

  it('can be run again after stopping part-way, and finishes', async () => {
    await auth.deleteUser(GONE); // as if a first run had already removed the sign-in
    const done = await deleteAccountData({ db, bucket, auth, FieldValue }, GONE);
    expect(done.signIn).toBe(true);
    expect(await exists('stubs/g1')).toBe(false);
  });

  it('refuses to run without a person', async () => {
    await expect(deleteAccountData({ db, bucket, auth, FieldValue }, '')).rejects.toThrow();
    expect(await exists('stubs/s1')).toBe(true);
  });
});

describe('signedInRecently', () => {
  it('accepts a sign-in in the last ten minutes, and nothing older or missing', () => {
    expect(signedInRecently({ auth_time: 1000 }, 1000 + 599)).toBe(true);
    expect(signedInRecently({ auth_time: 1000 }, 1000 + 601)).toBe(false);
    expect(signedInRecently({}, 1000)).toBe(false);
    expect(signedInRecently(undefined, 1000)).toBe(false);
  });
});
