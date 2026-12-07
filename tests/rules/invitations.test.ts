// Inviting the people you went with, run for real against the Firestore and Storage emulators.
// The promises being checked: an accepting person gets the show's facts and nothing personal,
// nothing of theirs is overwritten, a link cannot be used twice, and a poster path cannot be
// used to fetch someone else's file. Runs with `npm run test:rules`.

import { createRequire } from 'node:module';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { initializeApp, getApps } = require('../../functions/node_modules/firebase-admin/lib/app/index.js');
const { getFirestore, FieldValue, Timestamp } = require('../../functions/node_modules/firebase-admin/lib/firestore/index.js');
const { getStorage } = require('../../functions/node_modules/firebase-admin/lib/storage/index.js');
const {
  LIMITS, COPIED_FACTS, createInvitation, cancelInvitation, acceptInvitation, forgetPerson,
} = require('../../functions/invitationsLogic.js');

const PROJECT = 'demo-stub-live';
const BUCKET = 'demo-stub-live.appspot.com';
const ANN = 'ann';
const BEN = 'ben';
const CAT = 'cat';

let app: ReturnType<typeof initializeApp>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any; let bucket: any; let tools: any;

beforeAll(() => {
  app = getApps().find((a: { name: string }) => a.name === 'invite-test') ?? initializeApp({ projectId: PROJECT, storageBucket: BUCKET }, 'invite-test');
  db = getFirestore(app);
  bucket = getStorage(app).bucket(BUCKET);
  tools = { db, bucket, Timestamp, FieldValue };
});

afterAll(async () => {
  await app?.delete?.();
});

const data = async (path: string): Promise<Record<string, any> | undefined> => (await db.doc(path).get()).data(); // eslint-disable-line @typescript-eslint/no-explicit-any
const fileExists = async (path: string): Promise<boolean> => (await bucket.file(path).exists())[0];
const put = (path: string): Promise<void> => bucket.file(path).save(Buffer.from('poster'), { contentType: 'image/jpeg' });

/** Ann's show, with everything personal a show can hold. */
const annsShow = {
  userId: ANN,
  artistName: 'A Band',
  venueName: 'A Hall',
  showDate: '2025-03-08',
  date: '2025-03-08',
  city: 'Richmond',
  state: 'VA',
  genre: 'Jazz',
  status: 'attended',
  visibility: 'private',
  rating: 5,
  vibeRating: { energy: 5, crowd: 4, sound: 5, intimacy: 3 },
  highlights: ['encore'],
  standoutSong: 'A Song',
  narrative: { body: 'Ann\'s own write-up' },
  privateNotes: 'Ann\'s private notes',
  links: [{ label: 'review', url: 'https://example.test/review' }],
  photos: [{ url: 'https://example.test/ann.jpg', alt: 'Ann\'s photo' }],
  companions: ['Benny', 'My brother'],
  setlist: { source: 'user', sets: [{ songs: [{ title: 'A Song', encore: false, isCover: false }] }] },
  poster: {
    url: 'https://example.test/poster.jpg',
    storageRef: `users/${ANN}/stubs/a1/poster.jpg`,
    thumbUrl: 'https://example.test/poster-thumb.jpg',
    thumbRef: `users/${ANN}/stubs/a1/poster-thumb.jpg`,
    kind: 'show poster',
    sourceName: 'The venue',
  },
};

async function clearAll(): Promise<void> {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8686'}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  const [files] = await bucket.getFiles();
  await Promise.all(files.map((f: { delete: () => Promise<void> }) => f.delete()));
}

async function seed(): Promise<void> {
  await db.doc('stubs/a1').set(annsShow);
  await db.doc(`profiles/${ANN}`).set({ displayName: 'Ann Example' });
  await db.doc(`profiles/${BEN}`).set({ displayName: 'Ben Example' });
  await put(`users/${ANN}/stubs/a1/poster.jpg`);
  await put(`users/${ANN}/stubs/a1/poster-thumb.jpg`);
}

async function invite(name = 'Benny'): Promise<string> {
  return (await createInvitation(tools, ANN, { stubId: 'a1', name })).inviteId;
}

beforeEach(async () => {
  await clearAll();
  await seed();
});

describe('making an invitation', () => {
  it('holds only what the invited person may see', async () => {
    const id = await invite();
    const invitation = await data(`invitations/${id}`);
    expect(Object.keys(invitation!).sort()).toEqual(['createdAt', 'expiresAt', 'fromName', 'fromUid', 'shows', 'stubIds']);
    expect(invitation).toMatchObject({
      fromUid: ANN,
      fromName: 'Ann Example',
      stubIds: ['a1'],
      shows: [{ artistName: 'A Band', venueName: 'A Hall', showDate: '2025-03-08', going: false }],
    });
    // The name Ann typed for them is hers; it is not in the invitation.
    expect(JSON.stringify(invitation)).not.toContain('Benny');
    expect(id.length).toBeGreaterThanOrEqual(24);
    const days = (invitation!.expiresAt.toMillis() - invitation!.createdAt.toMillis()) / 86_400_000;
    expect(days).toBe(LIMITS.daysOpen);
  });

  it('marks the name as invited on the show, and changes nothing else', async () => {
    const id = await invite();
    const show = await data('stubs/a1');
    expect(show!.companionLinks).toEqual([{ name: 'Benny', inviteId: id }]);
    expect(show).toMatchObject({ rating: 5, privateNotes: 'Ann\'s private notes', companions: ['Benny', 'My brother'] });
  });

  it('gives the same link when asked again, without using up the daily allowance', async () => {
    const first = await invite();
    const again = await createInvitation(tools, ANN, { stubId: 'a1', name: 'Benny' });
    expect(again).toMatchObject({ inviteId: first, reused: true });
    expect((await data(`usage/${ANN}`))!.counts.invitations).toBe(1);
  });

  it('is refused for someone else\'s show, for a name not on the show, and for junk', async () => {
    await expect(createInvitation(tools, BEN, { stubId: 'a1', name: 'Benny' })).rejects.toMatchObject({ code: 'not-found' });
    await expect(createInvitation(tools, ANN, { stubId: 'a1', name: 'Nobody' })).rejects.toMatchObject({ code: 'failed-precondition' });
    await expect(createInvitation(tools, ANN, { stubId: 'a1/../x', name: 'Benny' })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(createInvitation(tools, ANN, { stubId: 'a1', name: 'x'.repeat(81) })).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(createInvitation(tools, ANN, {})).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('stops at the daily limit', async () => {
    await db.doc(`usage/${ANN}`).set({ day: new Date().toISOString().slice(0, 10), counts: { invitations: LIMITS.perDay } });
    await expect(invite()).rejects.toMatchObject({ code: 'resource-exhausted' });
  });
});

describe('accepting, for someone who does not have the show', () => {
  it('gives them the facts and nothing personal', async () => {
    const id = await invite();
    const result = await acceptInvitation(tools, BEN, { inviteId: id });
    expect(result.created).toBe(true);
    const mine = await data(`stubs/${result.stubId}`);

    expect(mine).toMatchObject({
      userId: BEN, artistName: 'A Band', venueName: 'A Hall', showDate: '2025-03-08', city: 'Richmond', state: 'VA',
      genre: 'Jazz', status: 'attended', visibility: 'private', photos: [], companions: ['Ann Example'],
    });
    expect(mine!.setlist).toEqual(annsShow.setlist);
    for (const key of ['rating', 'vibeRating', 'standoutSong', 'narrative', 'privateNotes', 'links', 'import', 'coveragePhotos', 'videos']) {
      expect(mine, key).not.toHaveProperty(key);
    }
    expect(mine!.highlights).toEqual([]);
    const text = JSON.stringify(mine);
    for (const secret of ['write-up', 'private notes', 'My brother', 'Benny', 'ann.jpg', 'review']) expect(text, secret).not.toContain(secret);
  });

  it('links both shows and makes the group', async () => {
    const id = await invite();
    const { stubId } = await acceptInvitation(tools, BEN, { inviteId: id });
    const mine = await data(`stubs/${stubId}`);
    const theirs = await data('stubs/a1');

    expect(theirs!.companionLinks).toEqual([{ name: 'Benny', uid: BEN, inviteId: id, linkedAt: expect.anything() }]);
    expect(theirs!.companions).toEqual(['Benny', 'My brother']);
    expect(mine!.companionLinks).toEqual([{ name: 'Ann Example', uid: ANN, linkedAt: expect.anything() }]);
    expect(mine!.groupId).toBe(theirs!.groupId);

    const group = await data(`showGroups/${theirs!.groupId}`);
    expect(group).toMatchObject({ members: [ANN, BEN], stubOf: { [ANN]: 'a1', [BEN]: stubId }, createdBy: ANN, artistName: 'A Band' });
    expect(await data(`invitations/${id}`)).toMatchObject({ acceptedBy: BEN });
    // Ann's own record is otherwise as it was.
    expect(theirs).toMatchObject({ rating: 5, privateNotes: 'Ann\'s private notes', visibility: 'private' });
  });

  it('copies the poster into their own folder', async () => {
    const id = await invite();
    const { stubId } = await acceptInvitation(tools, BEN, { inviteId: id });
    const mine = await data(`stubs/${stubId}`);
    expect(mine!.poster.storageRef).toBe(`users/${BEN}/stubs/${stubId}/poster-full.jpg`);
    expect(mine!.poster.thumbRef).toBe(`users/${BEN}/stubs/${stubId}/poster-thumb.jpg`);
    expect(mine!.poster).toMatchObject({ kind: 'show poster', sourceName: 'The venue' });
    expect(mine!.poster.url).toContain(encodeURIComponent(`users/${BEN}/stubs/${stubId}/poster-full.jpg`));
    // Its web address is its own, and it works.
    expect(mine!.poster.url).not.toBe(annsShow.poster.url);
    expect((await fetch(mine!.poster.url)).status).toBe(200);
    expect(await fileExists(mine!.poster.storageRef)).toBe(true);
    expect(await fileExists(mine!.poster.thumbRef)).toBe(true);
    // Ann's files are still hers.
    expect(await fileExists(`users/${ANN}/stubs/a1/poster.jpg`)).toBe(true);
  });

  it('never copies a file from outside the inviter\'s own folder for that show', async () => {
    await put(`users/${CAT}/stubs/c1/private.jpg`);
    await db.doc('stubs/a1').update({ 'poster.storageRef': `users/${CAT}/stubs/c1/private.jpg`, 'poster.thumbRef': `users/${ANN}/stubs/a1/../../../${CAT}/stubs/c1/private.jpg` });
    const id = await invite();
    const { stubId } = await acceptInvitation(tools, BEN, { inviteId: id });
    expect(await data(`stubs/${stubId}`)).not.toHaveProperty('poster');
    const [files] = await bucket.getFiles({ prefix: `users/${BEN}/` });
    expect(files).toHaveLength(0);
  });

  it('gives the same show when the link is used twice by the same person', async () => {
    const id = await invite();
    const first = await acceptInvitation(tools, BEN, { inviteId: id });
    const second = await acceptInvitation(tools, BEN, { inviteId: id });
    expect(second.stubId).toBe(first.stubId);
    expect((await db.collection('stubs').where('userId', '==', BEN).get()).size).toBe(1);
  });

  it('copies only facts: the list of copied fields holds nothing personal', () => {
    const personal = ['rating', 'vibeRating', 'highlights', 'standoutSong', 'narrative', 'photos', 'coveragePhotos', 'videos',
      'links', 'privateNotes', 'companions', 'companionLinks', 'import', 'reactions', 'comments', 'visibility', 'userId', 'displayName'];
    for (const key of personal) expect(COPIED_FACTS, key).not.toContain(key);
  });
});

describe('accepting, for someone who already has the show', () => {
  const bensShow = {
    userId: BEN, artistName: 'A Band', venueName: 'A Hall', showDate: '2025-03-08', status: 'attended', visibility: 'public',
    rating: 3, narrative: { body: 'Ben\'s own write-up' }, companions: ['Annie'], photos: [{ url: 'https://example.test/ben.jpg' }],
  };

  it('links it and overwrites nothing', async () => {
    await db.doc('stubs/b1').set(bensShow);
    const id = await invite();
    const result = await acceptInvitation(tools, BEN, { inviteId: id, existingStubId: 'b1' });
    expect(result).toMatchObject({ stubId: 'b1', created: false });
    const mine = await data('stubs/b1');
    expect(mine).toMatchObject({ ...bensShow, companions: ['Annie', 'Ann Example'] });
    expect(mine!.companionLinks).toEqual([{ name: 'Ann Example', uid: ANN, linkedAt: expect.anything() }]);
    expect(mine).not.toHaveProperty('poster');
    expect(mine).not.toHaveProperty('setlist');
    expect((await db.collection('stubs').where('userId', '==', BEN).get()).size).toBe(1);
  });

  it('refuses a show that is not theirs', async () => {
    await db.doc('stubs/c1').set({ ...bensShow, userId: CAT });
    const id = await invite();
    await expect(acceptInvitation(tools, BEN, { inviteId: id, existingStubId: 'c1' })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(acceptInvitation(tools, BEN, { inviteId: id, existingStubId: 'a1' })).rejects.toMatchObject({ code: 'permission-denied' });
    expect(await data('stubs/c1')).not.toHaveProperty('groupId');
  });
});

describe('invitations that cannot be accepted', () => {
  it('one already used by someone else', async () => {
    const id = await invite();
    await acceptInvitation(tools, BEN, { inviteId: id });
    await expect(acceptInvitation(tools, CAT, { inviteId: id })).rejects.toMatchObject({ code: 'failed-precondition' });
    expect((await db.collection('stubs').where('userId', '==', CAT).get()).size).toBe(0);
  });

  it('your own, a cancelled one, a lapsed one, and one that does not exist', async () => {
    const id = await invite();
    await expect(acceptInvitation(tools, ANN, { inviteId: id })).rejects.toMatchObject({ code: 'failed-precondition' });
    await expect(acceptInvitation({ ...tools, now: () => Date.now() + (LIMITS.daysOpen + 1) * 86_400_000 }, BEN, { inviteId: id }))
      .rejects.toMatchObject({ code: 'deadline-exceeded' });
    await cancelInvitation(tools, ANN, { inviteId: id });
    await expect(acceptInvitation(tools, BEN, { inviteId: id })).rejects.toMatchObject({ code: 'failed-precondition' });
    await expect(acceptInvitation(tools, BEN, { inviteId: 'no-such-invitation' })).rejects.toMatchObject({ code: 'not-found' });
    expect((await db.collection('stubs').where('userId', '==', BEN).get()).size).toBe(0);
  });

  it('one whose show has been deleted', async () => {
    const id = await invite();
    await db.doc('stubs/a1').delete();
    await expect(acceptInvitation(tools, BEN, { inviteId: id })).rejects.toMatchObject({ code: 'not-found' });
  });

  it('one for a show that already has the most people it can', async () => {
    const id = await invite();
    const members = [ANN, ...Array.from({ length: LIMITS.groupSize - 1 }, (_, i) => `p${i}`)];
    await db.doc('showGroups/full').set({ members, stubOf: { [ANN]: 'a1' }, createdBy: ANN });
    await db.doc('stubs/a1').update({ groupId: 'full' });
    await expect(acceptInvitation(tools, BEN, { inviteId: id })).rejects.toMatchObject({ code: 'resource-exhausted' });
  });
});

describe('a third person joins', () => {
  it('through another name on the same show, into the same group', async () => {
    const first = await invite('Benny');
    await acceptInvitation(tools, BEN, { inviteId: first });
    const second = await invite('My brother');
    const { stubId } = await acceptInvitation(tools, CAT, { inviteId: second });
    const theirs = await data('stubs/a1');
    const group = await data(`showGroups/${theirs!.groupId}`);
    expect(group!.members).toEqual([ANN, BEN, CAT]);
    expect(group!.stubOf[CAT]).toBe(stubId);
    expect(theirs!.companionLinks.map((l: { name: string; uid: string }) => [l.name, l.uid])).toEqual([['Benny', BEN], ['My brother', CAT]]);
  });
});

describe('cancelling', () => {
  it('takes the invited mark off the show', async () => {
    const id = await invite();
    await cancelInvitation(tools, ANN, { inviteId: id });
    expect(await data(`invitations/${id}`)).toMatchObject({ cancelled: true });
    expect((await data('stubs/a1'))!.companionLinks).toEqual([]);
    // A fresh invitation can then be made for the same name.
    expect(await invite()).not.toBe(id);
  });

  it('is only for the sender, and not once it is accepted', async () => {
    const id = await invite();
    await expect(cancelInvitation(tools, BEN, { inviteId: id })).rejects.toMatchObject({ code: 'not-found' });
    await acceptInvitation(tools, BEN, { inviteId: id });
    await expect(cancelInvitation(tools, ANN, { inviteId: id })).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});

describe('when a linked person deletes their account', () => {
  it('their link goes from the other person\'s show, and the typed name stays', async () => {
    const id = await invite();
    const { stubId } = await acceptInvitation(tools, BEN, { inviteId: id });
    const groupId = (await data('stubs/a1'))!.groupId;

    const done = await forgetPerson(tools, BEN);
    expect(done).toEqual({ groups: 1, invitations: 1 });
    const theirs = await data('stubs/a1');
    expect(theirs!.companions).toEqual(['Benny', 'My brother']);
    expect(theirs!.companionLinks).toEqual([]);
    expect(theirs).not.toHaveProperty('groupId');
    expect((await db.doc(`showGroups/${groupId}`).get()).exists).toBe(false);
    expect((await db.doc(`invitations/${id}`).get()).exists).toBe(false);
    // Their own show is removed by the rest of account deletion, not here.
    expect((await db.doc(`stubs/${stubId}`).get()).exists).toBe(true);
  });

  it('a group of three carries on as two', async () => {
    await acceptInvitation(tools, BEN, { inviteId: await invite('Benny') });
    await acceptInvitation(tools, CAT, { inviteId: await invite('My brother') });
    const groupId = (await data('stubs/a1'))!.groupId;
    await forgetPerson(tools, BEN);
    const group = await data(`showGroups/${groupId}`);
    expect(group!.members).toEqual([ANN, CAT]);
    expect(group!.stubOf).not.toHaveProperty(BEN);
    const theirs = await data('stubs/a1');
    expect(theirs!.groupId).toBe(groupId);
    expect(theirs!.companionLinks.map((l: { uid: string }) => l.uid)).toEqual([CAT]);
  });
});

describe('one invitation for many shows', () => {
  const clean = (o: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

  beforeEach(async () => {
    await db.doc('stubs/a2').set(clean({ ...annsShow, artistName: 'Second Band', showDate: '2025-04-01', date: '2025-04-01', poster: undefined, companions: ['Benny'] }));
    await db.doc('stubs/a3').set(clean({ ...annsShow, artistName: 'Third Band', showDate: '2025-05-01', date: '2025-05-01', poster: undefined, companions: ['Benny', 'My brother'] }));
  });

  it('covers every show the name is on, holding only the facts of each', async () => {
    const { inviteId, shows } = await createInvitation(tools, ANN, { stubIds: ['a1', 'a2', 'a3'], name: 'Benny' });
    expect(shows).toBe(3);
    const invite = await data(`invitations/${inviteId}`);
    expect(invite!.stubIds).toEqual(['a1', 'a2', 'a3']);
    expect(invite!.shows.map((s: { artistName: string }) => s.artistName)).toEqual(['A Band', 'Second Band', 'Third Band']);
    expect(JSON.stringify(invite)).not.toMatch(/private notes|write-up|My brother/);
    for (const id of ['a1', 'a2', 'a3']) expect((await data(`stubs/${id}`))!.companionLinks).toEqual([{ name: 'Benny', inviteId }]);
    // One invitation against the daily allowance, however many shows.
    expect((await data(`usage/${ANN}`))!.counts.invitations).toBe(1);
  });

  it('leaves out shows where the name is already linked or invited', async () => {
    const single = await invite('Benny'); // a1 only
    const { inviteId, shows } = await createInvitation(tools, ANN, { stubIds: ['a1', 'a2', 'a3'], name: 'Benny' });
    expect(shows).toBe(2);
    expect((await data(`invitations/${inviteId}`))!.stubIds).toEqual(['a2', 'a3']);
    expect((await data('stubs/a1'))!.companionLinks).toEqual([{ name: 'Benny', inviteId: single }]);
    await acceptInvitation(tools, BEN, { inviteId: single });
    await expect(createInvitation(tools, ANN, { stubIds: ['a1'], name: 'Benny' })).rejects.toMatchObject({ code: 'already-exists' });
  });

  it('is refused for more than 100 shows, someone else\'s show, or a show without the name', async () => {
    const many = Array.from({ length: 101 }, (_, i) => `x${i}`);
    await expect(createInvitation(tools, ANN, { stubIds: many, name: 'Benny' })).rejects.toThrow(/at most 100/);
    await db.doc('stubs/b9').set({ ...annsShow, userId: BEN, poster: null });
    await expect(createInvitation(tools, ANN, { stubIds: ['a1', 'b9'], name: 'Benny' })).rejects.toMatchObject({ code: 'not-found' });
    await expect(createInvitation(tools, ANN, { stubIds: ['a1', 'a2'], name: 'My brother' })).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('lets the person take the shows they choose, linking one they already have', async () => {
    const { inviteId } = await createInvitation(tools, ANN, { stubIds: ['a1', 'a2', 'a3'], name: 'Benny' });
    await db.doc('stubs/b2').set({ userId: BEN, artistName: 'Second Band', venueName: 'A Hall', showDate: '2025-04-01', date: '2025-04-01', visibility: 'private', rating: 4, companions: [], photos: [] });
    const result = await acceptInvitation(tools, BEN, { inviteId, choices: [{ stubId: 'a2', existingStubId: 'b2' }, { stubId: 'a3' }] });
    expect(result.added.map((a: { from: string; created: boolean }) => [a.from, a.created])).toEqual([['a2', false], ['a3', true]]);
    expect(result.skipped).toEqual([]);
    expect((await data('stubs/b2'))!.rating).toBe(4);
    expect((await data('stubs/a1'))!.companionLinks).toEqual([{ name: 'Benny', inviteId }]); // not chosen: still invited
    expect((await data('stubs/a3'))!.companionLinks[0]).toMatchObject({ name: 'Benny', uid: BEN });
    expect((await data(`invitations/${inviteId}`))!.taken).toEqual(['a2', 'a3']);

    // The one left can be taken later by the same person, and by nobody else.
    await expect(acceptInvitation(tools, CAT, { inviteId, choices: [{ stubId: 'a1' }] })).rejects.toThrow(/already been used/);
    const later = await acceptInvitation(tools, BEN, { inviteId, choices: [{ stubId: 'a1' }] });
    expect(later.added).toHaveLength(1);
    // Taking the same shows again gives the same shows back.
    const again = await acceptInvitation(tools, BEN, { inviteId, choices: [{ stubId: 'a2', existingStubId: 'b2' }, { stubId: 'a3' }] });
    expect(again.added.map((a: { stubId: string; created: boolean }) => a.created)).toEqual([false, false]);
    expect(again.added[0].stubId).toBe('b2');
  });

  it('refuses a show that is not in the invitation, and takes the rest when one cannot be', async () => {
    const { inviteId } = await createInvitation(tools, ANN, { stubIds: ['a2', 'a3'], name: 'Benny' });
    await expect(acceptInvitation(tools, BEN, { inviteId, choices: [{ stubId: 'a1' }] })).rejects.toThrow(/not part of this invitation/);
    await db.doc('stubs/a3').delete();
    const result = await acceptInvitation(tools, BEN, { inviteId, choices: [{ stubId: 'a2' }, { stubId: 'a3' }] });
    expect(result.added.map((a: { from: string }) => a.from)).toEqual(['a2']);
    expect(result.skipped).toMatchObject([{ stubId: 'a3' }]);
  });
});
