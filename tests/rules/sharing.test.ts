// Linked companions, phase L2, against the Firestore emulator: what the people on a show can
// read of each other's night, how each person's shared page is kept in step with their show,
// and leaving and removing (functions/sharingLogic.js). Runs with `npm run test:rules`.
//
// The function that runs after every write to a show is called here directly, with the show's
// data either side of the write, exactly as the deployed function passes it.

import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { startEnvironment } from './helpers';

const require = createRequire(import.meta.url);
const { initializeApp, getApps } = require('../../functions/node_modules/firebase-admin/lib/app/index.js');
const { getFirestore, FieldValue, Timestamp } = require('../../functions/node_modules/firebase-admin/lib/firestore/index.js');
const { getStorage } = require('../../functions/node_modules/firebase-admin/lib/storage/index.js');
const { createInvitation, acceptInvitation, forgetPerson } = require('../../functions/invitationsLogic.js');
const { mirrorPage, leaveGroup, removeFromGroup } = require('../../functions/sharingLogic.js');

const PROJECT = 'demo-stub-live';
const BUCKET = 'demo-stub-live.appspot.com';
const ANN = 'ann';
const BEN = 'ben';
const CAT = 'cat';
const DEE = 'dee';

let env: RulesTestEnvironment;
let ann: Firestore; let ben: Firestore; let cat: Firestore; let dee: Firestore; let nobody: Firestore;
let app: ReturnType<typeof initializeApp>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any; let tools: any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = Record<string, any>;
const data = async (path: string): Promise<Data | undefined> => (await db.doc(path).get()).data();
const exists = async (path: string): Promise<boolean> => (await db.doc(path).get()).exists;

/** Ann's show, with everything personal a show can hold. */
const annsShow = {
  userId: ANN, artistName: 'A Band', venueName: 'A Hall', showDate: '2025-03-08', date: '2025-03-08',
  status: 'attended', visibility: 'private',
  rating: 5, vibeRating: { energy: 5, crowd: 4, sound: 5, intimacy: 3 }, highlights: ['The encore'], standoutSong: 'A Song',
  narrative: { body: 'Ann\'s own write-up' },
  privateNotes: 'Ann\'s private notes',
  links: [{ label: 'review', url: 'https://example.test/review' }],
  photos: [{ url: 'https://example.test/ann.jpg', alt: 'The band on stage' }, { url: 'https://example.test/ann-2.jpg' }],
  companions: ['Benny', 'My brother', 'Someone who never joined'],
  reactions: [], comments: [],
};

/** Change a show as its owner would, then run what the deployed function runs after the write. */
async function write(stubId: string, change: Data | null): Promise<string> {
  const before = await data(`stubs/${stubId}`);
  if (change === null) await db.doc(`stubs/${stubId}`).delete();
  else await db.doc(`stubs/${stubId}`).set(change, { merge: true });
  return mirrorPage(tools, stubId, before, await data(`stubs/${stubId}`));
}

/** Ann invites a typed name; `uid` accepts. Returns the accepting person's show id. */
async function link(name: string, uid: string, options: Data = {}): Promise<string> {
  const beforeAnn = await data('stubs/a1');
  const { inviteId } = await createInvitation(tools, ANN, { stubId: 'a1', name, ...options });
  const { stubId } = await acceptInvitation(tools, uid, { inviteId });
  await mirrorPage(tools, 'a1', beforeAnn, await data('stubs/a1'));
  await mirrorPage(tools, stubId, undefined, await data(`stubs/${stubId}`));
  return stubId;
}

const groupId = async (): Promise<string> => (await data('stubs/a1'))!.groupId;

beforeAll(async () => {
  env = await startEnvironment();
  ann = env.authenticatedContext(ANN).firestore() as unknown as Firestore;
  ben = env.authenticatedContext(BEN).firestore() as unknown as Firestore;
  cat = env.authenticatedContext(CAT).firestore() as unknown as Firestore;
  dee = env.authenticatedContext(DEE).firestore() as unknown as Firestore;
  nobody = env.unauthenticatedContext().firestore() as unknown as Firestore;
  app = getApps().find((a: { name: string }) => a.name === 'sharing-test') ?? initializeApp({ projectId: PROJECT, storageBucket: BUCKET }, 'sharing-test');
  db = getFirestore(app);
  tools = { db, bucket: getStorage(app).bucket(BUCKET), Timestamp, FieldValue };
});

afterAll(async () => {
  await env.cleanup();
  await app?.delete?.();
});

beforeEach(async () => {
  await env.clearFirestore();
  await db.doc('stubs/a1').set(annsShow);
  for (const [uid, name] of [[ANN, 'Ann Example'], [BEN, 'Ben Example'], [CAT, 'Cat Example'], [DEE, 'Dee Example']]) {
    await db.doc(`profiles/${uid}`).set({ displayName: name });
  }
});

describe('sharing, for the person who invites', () => {
  it('is on from the first invitation, as the dialog says', async () => {
    await createInvitation(tools, ANN, { stubId: 'a1', name: 'Benny' });
    expect((await data('stubs/a1'))!.shareWithGroup).toBe(true);
  });

  it('is off if they chose that in the dialog', async () => {
    await createInvitation(tools, ANN, { stubId: 'a1', name: 'Benny', share: false });
    expect((await data('stubs/a1'))!.shareWithGroup).toBe(false);
  });

  it('is left as it is once they have chosen on the show', async () => {
    await db.doc('stubs/a1').update({ shareWithGroup: false });
    await createInvitation(tools, ANN, { stubId: 'a1', name: 'Benny' });
    await createInvitation(tools, ANN, { stubId: 'a1', name: 'My brother', share: true });
    expect((await data('stubs/a1'))!.shareWithGroup).toBe(false);
  });
});

describe('the moment of accepting', () => {
  it('already has what the inviter shares, without waiting for anything else to run', async () => {
    const { inviteId } = await createInvitation(tools, ANN, { stubId: 'a1', name: 'Benny' });
    await acceptInvitation(tools, BEN, { inviteId });
    const page = await data(`showGroups/${await groupId()}/pages/${ANN}`);
    expect(page).toMatchObject({ stubId: 'a1', rating: 5, writeUp: 'Ann\'s own write-up' });
    await assertSucceeds(getDoc(doc(ben, `showGroups/${await groupId()}/pages/${ANN}`)));
  });

  it('has nothing of the inviter\'s when they chose not to share', async () => {
    const { inviteId } = await createInvitation(tools, ANN, { stubId: 'a1', name: 'Benny', share: false });
    await acceptInvitation(tools, BEN, { inviteId });
    expect(await exists(`showGroups/${await groupId()}/pages/${ANN}`)).toBe(false);
  });
});

describe('one person shares, the other only accepted', () => {
  let bensShow: string;
  beforeEach(async () => { bensShow = await link('Benny', BEN); });

  it('copies the sharer\'s rating, write-up and described photos, and nothing private', async () => {
    const page = await data(`showGroups/${await groupId()}/pages/${ANN}`);
    expect(page).toMatchObject({
      stubId: 'a1', rating: 5, vibeRating: { energy: 5, crowd: 4, sound: 5, intimacy: 3 }, highlights: ['The encore'],
      standoutSong: 'A Song', writeUp: 'Ann\'s own write-up', photos: [{ url: 'https://example.test/ann.jpg', alt: 'The band on stage' }],
    });
    expect(Object.keys(page!).sort()).toEqual(['highlights', 'photos', 'rating', 'standoutSong', 'stubId', 'updatedAt', 'vibeRating', 'writeUp']);
    const text = JSON.stringify(page);
    for (const hidden of ['private notes', 'review', 'My brother', 'Someone who never joined', 'Benny', 'ann-2.jpg']) expect(text).not.toContain(hidden);
  });

  it('makes no page for the person who accepted, until they turn sharing on', async () => {
    const group = await groupId();
    expect((await data(`stubs/${bensShow}`))!.shareWithGroup).toBeUndefined();
    expect(await exists(`showGroups/${group}/pages/${BEN}`)).toBe(false);

    await db.doc(`stubs/${bensShow}`).update({ rating: 4, narrative: { body: 'Ben was there too' }, privateNotes: 'Ben\'s notes' });
    expect(await write(bensShow, { shareWithGroup: true })).toBe('shared');
    const page = await data(`showGroups/${group}/pages/${BEN}`);
    expect(page).toMatchObject({ stubId: bensShow, rating: 4, writeUp: 'Ben was there too' });
    expect(JSON.stringify(page)).not.toContain('notes');
  });

  it('lets the people on the show read the pages, and nobody else', async () => {
    const group = await groupId();
    for (const who of [ann, ben]) {
      await assertSucceeds(getDoc(doc(who, `showGroups/${group}/pages/${ANN}`)));
      await assertSucceeds(getDocs(collection(who, `showGroups/${group}/pages`)));
    }
    for (const who of [cat, nobody]) {
      await assertFails(getDoc(doc(who, `showGroups/${group}/pages/${ANN}`)));
      await assertFails(getDocs(collection(who, `showGroups/${group}/pages`)));
      await assertFails(getDoc(doc(who, `showGroups/${group}`)));
    }
  });

  it('still does not let them read each other\'s shows', async () => {
    await assertFails(getDoc(doc(ben, 'stubs/a1')));
    await assertFails(getDoc(doc(ann, `stubs/${bensShow}`)));
    await assertSucceeds(getDoc(doc(ben, `stubs/${bensShow}`)));
  });

  it('lets nobody write a page from the app, not even their own', async () => {
    const group = await groupId();
    await assertFails(setDoc(doc(ann, `showGroups/${group}/pages/${ANN}`), { stubId: 'a1', writeUp: 'changed' }));
    await assertFails(setDoc(doc(ben, `showGroups/${group}/pages/${BEN}`), { stubId: bensShow, writeUp: 'mine' }));
    await assertFails(deleteDoc(doc(ben, `showGroups/${group}/pages/${ANN}`)));
    await assertFails(updateDoc(doc(ben, `showGroups/${group}`), { members: [BEN] }));
  });

  it('lets a person switch their own sharing on and off, and only as a yes or a no', async () => {
    await assertSucceeds(updateDoc(doc(ann, 'stubs/a1'), { shareWithGroup: false }));
    await assertSucceeds(updateDoc(doc(ann, 'stubs/a1'), { shareWithGroup: true }));
    await assertFails(updateDoc(doc(ann, 'stubs/a1'), { shareWithGroup: 'everyone' }));
    await assertFails(updateDoc(doc(ben, 'stubs/a1'), { shareWithGroup: false }));
  });

  it('follows the show: an edit updates the page, switching off removes it at once', async () => {
    const group = await groupId();
    expect(await write('a1', { privateNotes: 'More private notes' })).toBe('unchanged');
    expect(await write('a1', { narrative: { body: 'A better write-up' } })).toBe('shared');
    expect((await data(`showGroups/${group}/pages/${ANN}`))!.writeUp).toBe('A better write-up');

    expect(await write('a1', { shareWithGroup: false })).toBe('hidden');
    expect(await exists(`showGroups/${group}/pages/${ANN}`)).toBe(false);
    expect(await write('a1', { shareWithGroup: true })).toBe('shared');
    expect(await exists(`showGroups/${group}/pages/${ANN}`)).toBe(true);
  });

  it('gives nothing to someone who writes this group\'s id onto a show of their own', async () => {
    const group = await groupId();
    await db.doc('stubs/c1').set({ userId: CAT, artistName: 'A Band', venueName: 'A Hall', visibility: 'private', narrative: { body: 'Let me in' } });
    expect(await write('c1', { groupId: group, shareWithGroup: true })).toBe('nothing');
    expect(await exists(`showGroups/${group}/pages/${CAT}`)).toBe(false);
    await assertFails(getDoc(doc(cat, `showGroups/${group}/pages/${ANN}`)));
    // Nor by pointing one of their shows at another member's place.
    await db.doc('stubs/c2').set({ userId: CAT, groupId: group, shareWithGroup: true, visibility: 'private' });
    expect(await mirrorPage(tools, 'a1', undefined, { ...(await data('stubs/a1')), userId: CAT })).toBe('nothing');
  });
});

describe('leaving', () => {
  it('a group of two closes; both shows stay, unlinked, with the typed names kept', async () => {
    const bensShow = await link('Benny', BEN);
    const group = await groupId();
    await write(bensShow, { shareWithGroup: true });

    expect(await leaveGroup(tools, BEN, { groupId: group })).toEqual({ left: true, closed: true });
    expect(await exists(`showGroups/${group}`)).toBe(false);
    expect(await exists(`showGroups/${group}/pages/${ANN}`)).toBe(false);
    expect(await exists(`showGroups/${group}/pages/${BEN}`)).toBe(false);

    const hers = await data('stubs/a1');
    expect(hers!.groupId).toBeUndefined();
    expect(hers!.companions).toEqual(['Benny', 'My brother', 'Someone who never joined']);
    expect(hers!.companionLinks).toEqual([]);
    // Ann's own choice to share is hers; it is simply not shared with anyone now.
    expect(hers!.rating).toBe(5);

    const his = await data(`stubs/${bensShow}`);
    expect(his).toMatchObject({ userId: BEN, artistName: 'A Band', companions: ['Ann Example'], companionLinks: [] });
    expect(his!.groupId).toBeUndefined();
    expect(his!.shareWithGroup).toBeUndefined();
  });

  it('a group of three carries on as two', async () => {
    const bensShow = await link('Benny', BEN);
    const catsShow = await link('My brother', CAT);
    const group = await groupId();
    await write(bensShow, { shareWithGroup: true });

    expect(await leaveGroup(tools, BEN, { groupId: group })).toEqual({ left: true, closed: false });
    expect(await data(`showGroups/${group}`)).toMatchObject({ members: [ANN, CAT], stubOf: { [ANN]: 'a1', [CAT]: catsShow } });
    expect(await exists(`showGroups/${group}/pages/${BEN}`)).toBe(false);
    expect(await exists(`showGroups/${group}/pages/${ANN}`)).toBe(true);
    expect((await data('stubs/a1'))!.companionLinks.map((l: Data) => l.uid)).toEqual([CAT]);
    expect((await data(`stubs/${bensShow}`))!.groupId).toBeUndefined();
    // Ben no longer reads the group; Cat still does.
    await assertFails(getDoc(doc(ben, `showGroups/${group}/pages/${ANN}`)));
    await assertSucceeds(getDoc(doc(cat, `showGroups/${group}/pages/${ANN}`)));
  });

  it('is only for someone in the group', async () => {
    await link('Benny', BEN);
    const group = await groupId();
    await expect(leaveGroup(tools, CAT, { groupId: group })).rejects.toMatchObject({ code: 'not-found' });
    await expect(leaveGroup(tools, BEN, { groupId: 'no-such-group' })).rejects.toMatchObject({ code: 'not-found' });
    await expect(leaveGroup(tools, BEN, { groupId: '../stubs' })).rejects.toMatchObject({ code: 'invalid-argument' });
    expect((await data(`showGroups/${group}`))!.members).toEqual([ANN, BEN]);
  });

  it('happens when a linked show is deleted', async () => {
    const bensShow = await link('Benny', BEN);
    const group = await groupId();
    expect(await write(bensShow, null)).toBe('left');
    expect(await exists(`showGroups/${group}`)).toBe(false);
    expect((await data('stubs/a1'))!.groupId).toBeUndefined();
    expect((await data('stubs/a1'))!.companionLinks).toEqual([]);
  });

  it('happens when a linked person deletes their account, and their page goes too', async () => {
    const bensShow = await link('Benny', BEN);
    await link('My brother', CAT);
    const group = await groupId();
    await write(bensShow, { shareWithGroup: true });
    await forgetPerson(tools, BEN);
    expect(await exists(`showGroups/${group}/pages/${BEN}`)).toBe(false);
    expect((await data(`showGroups/${group}`))!.members).toEqual([ANN, CAT]);
  });
});

describe('removing someone', () => {
  let bensShow: string;
  beforeEach(async () => {
    bensShow = await link('Benny', BEN);
    await link('My brother', CAT);
  });

  it('is for the person who invited them, and leaves their show in their own book', async () => {
    const group = await groupId();
    expect(await removeFromGroup(tools, ANN, { groupId: group, uid: BEN })).toEqual({ removed: true, closed: false });
    expect((await data(`showGroups/${group}`))!.members).toEqual([ANN, CAT]);
    expect(await data(`stubs/${bensShow}`)).toMatchObject({ userId: BEN, artistName: 'A Band' });
    expect((await data(`stubs/${bensShow}`))!.groupId).toBeUndefined();
    await assertFails(getDoc(doc(ben, `showGroups/${group}/pages/${ANN}`)));
    // The typed name stays on the inviter's show; only the link goes.
    expect((await data('stubs/a1'))!.companions).toContain('Benny');
    expect((await data('stubs/a1'))!.companionLinks.map((l: Data) => l.uid)).toEqual([CAT]);
  });

  it('is refused for anyone else, however their own show is edited', async () => {
    const group = await groupId();
    // Ben did not invite Ann or Cat.
    await expect(removeFromGroup(tools, BEN, { groupId: group, uid: ANN })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(removeFromGroup(tools, BEN, { groupId: group, uid: CAT })).rejects.toMatchObject({ code: 'permission-denied' });
    // Writing a link onto his own show, as if he had invited Cat, changes nothing.
    await db.doc(`stubs/${bensShow}`).update({ companionLinks: [{ name: 'Cat', uid: CAT, inviteId: 'made-up' }] });
    await expect(removeFromGroup(tools, BEN, { groupId: group, uid: CAT })).rejects.toMatchObject({ code: 'permission-denied' });
    // Someone outside the group, yourself, and a person who is not in it.
    await expect(removeFromGroup(tools, DEE, { groupId: group, uid: BEN })).rejects.toMatchObject({ code: 'not-found' });
    await expect(removeFromGroup(tools, ANN, { groupId: group, uid: ANN })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(removeFromGroup(tools, ANN, { groupId: group, uid: DEE })).rejects.toMatchObject({ code: 'not-found' });
    expect((await data(`showGroups/${group}`))!.members).toEqual([ANN, BEN, CAT]);
    await assertFails(getDoc(doc(dee, `showGroups/${group}`)));
  });

  it('means the used invitation cannot bring them back', async () => {
    const group = await groupId();
    const used = (await data('stubs/a1'))!.companionLinks.find((l: Data) => l.uid === BEN).inviteId;
    await removeFromGroup(tools, ANN, { groupId: group, uid: BEN });
    await expect(acceptInvitation(tools, BEN, { inviteId: used })).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});
