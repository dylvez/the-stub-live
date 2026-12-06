import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where, type Firestore } from 'firebase/firestore';
import { ALICE, BOB, startEnvironment, stub } from './helpers';

let env: RulesTestEnvironment;
let alice: Firestore;
let bob: Firestore;
let nobody: Firestore;

beforeAll(async () => {
  env = await startEnvironment();
  alice = env.authenticatedContext(ALICE).firestore() as unknown as Firestore;
  bob = env.authenticatedContext(BOB).firestore() as unknown as Firestore;
  nobody = env.unauthenticatedContext().firestore() as unknown as Firestore;
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

/** Write straight to the database, past the rules, to set a test up. */
async function seed(path: string, data: Record<string, unknown>): Promise<void> {
  await env.withSecurityRulesDisabled(async (admin) => {
    await setDoc(doc(admin.firestore() as unknown as Firestore, path), data);
  });
}

const photos = (n: number): { url: string }[] => Array.from({ length: n }, (_, i) => ({ url: `https://example.test/${i}.jpg` }));

describe('stubs: creating', () => {
  it('lets a signed-in user create their own stub', async () => {
    await assertSucceeds(setDoc(doc(alice, 'stubs/s1'), stub(ALICE)));
  });

  it('refuses a stub written in someone else\'s name', async () => {
    await assertFails(setDoc(doc(bob, 'stubs/s1'), stub(ALICE)));
  });

  it('refuses a signed-out visitor', async () => {
    await assertFails(setDoc(doc(nobody, 'stubs/s1'), stub(ALICE)));
  });
});

describe('stubs: reading', () => {
  it('keeps a private stub to its owner', async () => {
    await seed('stubs/s1', stub(ALICE, { privateNotes: 'row 12, seat 4' }));
    await assertSucceeds(getDoc(doc(alice, 'stubs/s1')));
    await assertFails(getDoc(doc(bob, 'stubs/s1')));
    await assertFails(getDoc(doc(nobody, 'stubs/s1')));
  });

  it('treats a friends-only stub as private for now', async () => {
    await seed('stubs/s1', stub(ALICE, { visibility: 'friends' }));
    await assertFails(getDoc(doc(bob, 'stubs/s1')));
  });

  it('shows a public stub to any signed-in user, and not to signed-out visitors', async () => {
    await seed('stubs/s1', stub(ALICE, { visibility: 'public' }));
    await assertSucceeds(getDoc(doc(bob, 'stubs/s1')));
    await assertFails(getDoc(doc(nobody, 'stubs/s1')));
  });
});

describe('stubs: updating and deleting', () => {
  it('lets the owner edit and delete', async () => {
    await seed('stubs/s1', stub(ALICE));
    await assertSucceeds(updateDoc(doc(alice, 'stubs/s1'), { rating: 5 }));
    await assertSucceeds(deleteDoc(doc(alice, 'stubs/s1')));
  });

  it('stops anyone else editing or deleting a private stub', async () => {
    await seed('stubs/s1', stub(ALICE));
    await assertFails(updateDoc(doc(bob, 'stubs/s1'), { rating: 1 }));
    await assertFails(updateDoc(doc(bob, 'stubs/s1'), { reactions: [{ userId: BOB, type: '🔥' }] }));
    await assertFails(deleteDoc(doc(bob, 'stubs/s1')));
  });

  it('lets others react and comment on a public stub, and change nothing else', async () => {
    await seed('stubs/s1', stub(ALICE, { visibility: 'public' }));
    await assertSucceeds(updateDoc(doc(bob, 'stubs/s1'), { reactions: [{ userId: BOB, type: '🔥' }] }));
    await assertSucceeds(updateDoc(doc(bob, 'stubs/s1'), { comments: [{ userId: BOB, body: 'Great night' }] }));
    await assertFails(updateDoc(doc(bob, 'stubs/s1'), { artistName: 'Someone Else' }));
    await assertFails(updateDoc(doc(bob, 'stubs/s1'), { visibility: 'private' }));
    await assertFails(deleteDoc(doc(bob, 'stubs/s1')));
  });

  it('stops an owner handing a stub to another user', async () => {
    await seed('stubs/s1', stub(ALICE));
    await assertFails(updateDoc(doc(alice, 'stubs/s1'), { userId: BOB }));
  });
});

describe('stubs: size limits', () => {
  it('allows 40 pictures from reviews and refuses 41', async () => {
    await assertSucceeds(setDoc(doc(alice, 'stubs/press'), stub(ALICE, { coveragePhotos: photos(40), poster: { url: 'https://example.test/poster.jpg', kind: 'tour poster' } })));
    await assertFails(setDoc(doc(alice, 'stubs/press-over'), stub(ALICE, { coveragePhotos: photos(41) })));
    await assertFails(updateDoc(doc(alice, 'stubs/press'), { coveragePhotos: 'not a list' }));
  });

  it('allows 60 photos and refuses 61', async () => {
    await assertSucceeds(setDoc(doc(alice, 'stubs/ok'), stub(ALICE, { photos: photos(60) })));
    await assertFails(setDoc(doc(alice, 'stubs/over'), stub(ALICE, { photos: photos(61) })));
  });

  it('applies the photo limit to edits too', async () => {
    await seed('stubs/s1', stub(ALICE, { photos: photos(60) }));
    await assertFails(updateDoc(doc(alice, 'stubs/s1'), { photos: photos(61) }));
    await assertSucceeds(updateDoc(doc(alice, 'stubs/s1'), { photos: photos(59) }));
  });

  it('allows 20 links and refuses 21', async () => {
    const links = (n: number): { label: string; url: string }[] => Array.from({ length: n }, (_, i) => ({ label: `Link ${i}`, url: 'https://example.test' }));
    await assertSucceeds(setDoc(doc(alice, 'stubs/ok'), stub(ALICE, { links: links(20) })));
    await assertFails(setDoc(doc(alice, 'stubs/over'), stub(ALICE, { links: links(21) })));
  });

  it('allows 5,000 characters of private notes and refuses 5,001', async () => {
    await assertSucceeds(setDoc(doc(alice, 'stubs/ok'), stub(ALICE, { privateNotes: 'x'.repeat(5000) })));
    await assertFails(setDoc(doc(alice, 'stubs/over'), stub(ALICE, { privateNotes: 'x'.repeat(5001) })));
  });

  it('refuses fields of the wrong kind', async () => {
    await assertFails(setDoc(doc(alice, 'stubs/a'), stub(ALICE, { photos: 'lots' })));
    await assertFails(setDoc(doc(alice, 'stubs/b'), stub(ALICE, { links: { label: 'x' } })));
    await assertFails(setDoc(doc(alice, 'stubs/c'), stub(ALICE, { privateNotes: 42 })));
  });

  it('still accepts an older stub that has none of the new fields', async () => {
    const older = stub(ALICE);
    delete older.photos;
    await assertSucceeds(setDoc(doc(alice, 'stubs/older'), older));
  });
});

describe('playlists and import batches', () => {
  for (const collection of ['playlists', 'imports']) {
    it(`keeps ${collection} to their owner`, async () => {
      const path = `users/${ALICE}/${collection}/p1`;
      const mine = collection === 'playlists' ? { name: 'Mine', description: '', tracks: [] } : { name: 'Mine' };
      await assertSucceeds(setDoc(doc(alice, path), mine));
      await assertSucceeds(getDoc(doc(alice, path)));
      await assertFails(getDoc(doc(bob, path)));
      await assertFails(setDoc(doc(bob, path), { ...mine, name: 'Not mine' }));
      await assertFails(deleteDoc(doc(bob, path)));
      await assertFails(getDoc(doc(nobody, path)));
      await assertSucceeds(deleteDoc(doc(alice, path)));
    });
  }
});

describe('a saved playlist', () => {
  const path = `users/${ALICE}/playlists/p2`;
  const track = { title: 'Them Changes', artist: 'Thundercat', cover: '', showId: 's1', appleId: '' };
  const good = { name: 'Live in 2026', description: 'Songs from 3 shows.', tracks: [track], appleLibraryId: '' };

  it('must have a name, a description and a list of songs, within the limits', async () => {
    await assertSucceeds(setDoc(doc(alice, path), good));
    await assertSucceeds(updateDoc(doc(alice, path), { name: 'Renamed' }));
    await assertFails(setDoc(doc(alice, path), { ...good, name: 'x'.repeat(201) }));
    await assertFails(setDoc(doc(alice, path), { ...good, description: 'x'.repeat(1001) }));
    await assertFails(setDoc(doc(alice, path), { ...good, tracks: 'not a list' }));
    await assertFails(setDoc(doc(alice, path), { ...good, tracks: Array.from({ length: 501 }, () => track) }));
    await assertFails(setDoc(doc(alice, path), { name: 'No songs field', description: '' }));
    await assertFails(updateDoc(doc(alice, path), { name: 7 }));
  });

  it('holds 500 songs', async () => {
    await assertSucceeds(setDoc(doc(alice, path), { ...good, tracks: Array.from({ length: 500 }, () => track) }));
  });
});

describe('the Apple Music lookup count', () => {
  it('cannot be read or changed by anyone, its owner included', async () => {
    await seed(`appleUsage/${ALICE}`, { day: '2026-12-03', lookups: 1499 });
    await assertFails(getDoc(doc(alice, `appleUsage/${ALICE}`)));
    await assertFails(setDoc(doc(alice, `appleUsage/${ALICE}`), { day: '2026-12-03', lookups: 0 }));
    await assertFails(deleteDoc(doc(alice, `appleUsage/${ALICE}`)));
  });
});

describe('the rows of an import', () => {
  it('are kept to their owner', async () => {
    const path = `users/${ALICE}/imports/b1/rows/1`;
    await assertSucceeds(setDoc(doc(alice, path), { artist: 'Cory Wong', status: 'pending' }));
    await assertSucceeds(getDoc(doc(alice, path)));
    await assertFails(getDoc(doc(bob, path)));
    await assertFails(setDoc(doc(bob, path), { artist: 'Changed' }));
    await assertFails(deleteDoc(doc(bob, path)));
    await assertFails(getDoc(doc(nobody, path)));
    await assertSucceeds(deleteDoc(doc(alice, path)));
  });

  it('cannot be reached through a deeper path either', async () => {
    await assertFails(setDoc(doc(alice, `users/${ALICE}/imports/b1/rows/1/extra/x`), { a: 1 }));
  });
});

describe('shared Apple Music matches', () => {
  it('can be read by signed-in users and written by no one', async () => {
    await seed('appleSongs/k1', { id: '123' });
    await assertSucceeds(getDoc(doc(alice, 'appleSongs/k1')));
    await assertFails(getDoc(doc(nobody, 'appleSongs/k1')));
    await assertFails(setDoc(doc(alice, 'appleSongs/k2'), { id: '456' }));
  });
});

describe('a person\'s own record', () => {
  it('is theirs alone to read and write', async () => {
    await seed(`users/${ALICE}`, { displayName: 'Alice', location: { city: 'Richmond', lat: 37.5, lng: -77.4 } });
    await assertSucceeds(getDoc(doc(alice, `users/${ALICE}`)));
    await assertSucceeds(updateDoc(doc(alice, `users/${ALICE}`), { displayName: 'Alice F.' }));
    await assertFails(getDoc(doc(bob, `users/${ALICE}`)));
    await assertFails(getDoc(doc(nobody, `users/${ALICE}`)));
    await assertFails(updateDoc(doc(bob, `users/${ALICE}`), { followers: [BOB] }));
    await assertFails(setDoc(doc(bob, `users/${ALICE}`), { displayName: 'Hacked' }));
  });
});

describe('public profiles', () => {
  const profile = (extra: Record<string, unknown> = {}) => ({ displayName: 'Alice', handle: 'alice1234', avatar: '', bio: '', followers: [], following: [], ...extra });

  it('can be read by anyone signed in, and made and changed by their owner', async () => {
    await assertSucceeds(setDoc(doc(alice, `profiles/${ALICE}`), profile()));
    await assertSucceeds(getDoc(doc(bob, `profiles/${ALICE}`)));
    await assertFails(getDoc(doc(nobody, `profiles/${ALICE}`)));
    await assertSucceeds(updateDoc(doc(alice, `profiles/${ALICE}`), { bio: 'Live music, mostly jazz.' }));
    await assertFails(setDoc(doc(bob, `profiles/${ALICE}`), profile({ displayName: 'Hacked' })));
  });

  it('holds only public fields, within limits', async () => {
    await assertFails(setDoc(doc(alice, `profiles/${ALICE}`), profile({ location: { city: 'Richmond' } })));
    await assertFails(setDoc(doc(alice, `profiles/${ALICE}`), profile({ bio: 'x'.repeat(501) })));
    await assertFails(setDoc(doc(alice, `profiles/${ALICE}`), profile({ followers: 'everyone' })));
  });

  it('lets someone follow and unfollow, as themselves only', async () => {
    await seed(`profiles/${ALICE}`, profile({ followers: [] }));
    await assertFails(updateDoc(doc(bob, `profiles/${ALICE}`), { followers: ['carol'] }));
    await assertFails(updateDoc(doc(bob, `profiles/${ALICE}`), { followers: [BOB, 'carol'] }));
    await assertSucceeds(updateDoc(doc(bob, `profiles/${ALICE}`), { followers: [BOB] }));
    await assertFails(updateDoc(doc(bob, `profiles/${ALICE}`), { followers: [BOB, BOB] }));
    await assertFails(updateDoc(doc(bob, `profiles/${ALICE}`), { followers: [BOB], bio: 'Hacked' }));
    await assertSucceeds(updateDoc(doc(bob, `profiles/${ALICE}`), { followers: [] }));
  });

  it('does not let anyone take someone else off a followers list', async () => {
    await seed(`profiles/${ALICE}`, profile({ followers: ['carol', BOB] }));
    await assertFails(updateDoc(doc(bob, `profiles/${ALICE}`), { followers: [BOB] }));
    await assertSucceeds(updateDoc(doc(bob, `profiles/${ALICE}`), { followers: ['carol'] }));
  });

  it('does not let the owner rewrite their own followers', async () => {
    await seed(`profiles/${ALICE}`, profile({ followers: ['carol'] }));
    await assertFails(updateDoc(doc(alice, `profiles/${ALICE}`), { followers: ['carol', 'dave', 'erin'] }));
    await assertSucceeds(updateDoc(doc(alice, `profiles/${ALICE}`), { following: [BOB] }));
  });
});

describe('caches and counters kept by functions', () => {
  it('cannot be read or written by anyone', async () => {
    for (const path of [`usage/${ALICE}`, 'ticketLinks/k1']) {
      await seed(path, { a: 1 });
      await assertFails(getDoc(doc(alice, path)));
      await assertFails(setDoc(doc(alice, path), { a: 2 }));
    }
  });
});

describe('shows read from venues\' own websites', () => {
  it('lets anyone, signed in or not, read them', async () => {
    await seed('venueEvents/reveler-2026-12-04-black-janis', { headliner: 'Black Janis', sourceId: 'reveler' });
    await assertSucceeds(getDoc(doc(alice, 'venueEvents/reveler-2026-12-04-black-janis')));
    await assertSucceeds(getDoc(doc(nobody, 'venueEvents/reveler-2026-12-04-black-janis')));
  });

  it('lets no one but the reader write them', async () => {
    await seed('venueEvents/v1', { headliner: 'A', sourceId: 'reveler' });
    await assertFails(setDoc(doc(alice, 'venueEvents/v2'), { headliner: 'B' }));
    await assertFails(updateDoc(doc(alice, 'venueEvents/v1'), { headliner: 'B' }));
    await assertFails(deleteDoc(doc(alice, 'venueEvents/v1')));
    await assertFails(setDoc(doc(nobody, 'venueEvents/v2'), { headliner: 'B' }));
  });

  it('keeps the reader\'s act lookups to itself', async () => {
    await seed('actMatches/blackjanis', { name: 'Black Janis', tmId: null });
    await assertFails(getDoc(doc(alice, 'actMatches/blackjanis')));
    await assertFails(setDoc(doc(alice, 'actMatches/x'), { tmId: 'tm-1' }));
  });
});

describe('a group of linked people', () => {
  const group = { artistName: 'Cory Wong', venueName: 'The National', showDate: '2025-03-08', members: [ALICE, BOB], stubOf: { [ALICE]: 's1', [BOB]: 's2' }, createdBy: ALICE };

  it('can be read by its members and by no one else', async () => {
    await seed('showGroups/g1', group);
    await assertSucceeds(getDoc(doc(alice, 'showGroups/g1')));
    await assertSucceeds(getDoc(doc(bob, 'showGroups/g1')));
    await assertFails(getDoc(doc(env.authenticatedContext('carol').firestore() as unknown as Firestore, 'showGroups/g1')));
    await assertFails(getDoc(doc(nobody, 'showGroups/g1')));
  });

  it('can be found by a member asking for their own groups, and not listed otherwise', async () => {
    await seed('showGroups/g1', group);
    await assertSucceeds(getDocs(query(collection(alice, 'showGroups'), where('members', 'array-contains', ALICE))));
    await assertFails(getDocs(collection(alice, 'showGroups')));
    await assertFails(getDocs(query(collection(alice, 'showGroups'), where('members', 'array-contains', BOB))));
  });

  it('cannot be made, changed or removed by anyone, its members included', async () => {
    await seed('showGroups/g1', group);
    await assertFails(setDoc(doc(alice, 'showGroups/g2'), { ...group, members: [ALICE] }));
    await assertFails(updateDoc(doc(alice, 'showGroups/g1'), { members: [ALICE, BOB, 'carol'] }));
    await assertFails(deleteDoc(doc(bob, 'showGroups/g1')));
  });

  it('does not let one member read another member\'s show', async () => {
    await seed('showGroups/g1', group);
    await seed('stubs/s1', stub(ALICE, { groupId: 'g1', companionLinks: [{ name: 'Bob', uid: BOB }] }));
    await assertFails(getDoc(doc(bob, 'stubs/s1')));
    await assertSucceeds(getDoc(doc(alice, 'stubs/s1')));
  });
});

describe('an invitation', () => {
  const invitation = { fromUid: ALICE, fromName: 'Alice', stubIds: ['s1'], shows: [{ artistName: 'Cory Wong', venueName: 'The National', showDate: '2025-03-08', going: false }] };

  it('can be read by anyone who holds its id, signed in or not', async () => {
    await seed('invitations/a-long-random-id', invitation);
    await assertSucceeds(getDoc(doc(nobody, 'invitations/a-long-random-id')));
    await assertSucceeds(getDoc(doc(bob, 'invitations/a-long-random-id')));
  });

  it('cannot be listed or searched, even by its sender', async () => {
    await seed('invitations/a-long-random-id', invitation);
    await assertFails(getDocs(collection(nobody, 'invitations')));
    await assertFails(getDocs(collection(bob, 'invitations')));
    await assertFails(getDocs(query(collection(alice, 'invitations'), where('fromUid', '==', ALICE))));
  });

  it('cannot be written by anyone: the functions make, cancel and accept them', async () => {
    await seed('invitations/a-long-random-id', invitation);
    await assertFails(setDoc(doc(alice, 'invitations/mine'), invitation));
    await assertFails(updateDoc(doc(alice, 'invitations/a-long-random-id'), { cancelled: true }));
    await assertFails(updateDoc(doc(bob, 'invitations/a-long-random-id'), { acceptedBy: BOB }));
    await assertFails(deleteDoc(doc(alice, 'invitations/a-long-random-id')));
  });
});

describe('the invitation fields on a show', () => {
  it('an owner may still save a show that carries them', async () => {
    await seed('stubs/s1', stub(ALICE, { groupId: 'g1', companionLinks: [{ name: 'Bob', uid: BOB }], companions: ['Bob'] }));
    await assertSucceeds(updateDoc(doc(alice, 'stubs/s1'), { companions: ['Bob', 'Carol'], rating: 4 }));
  });
});
