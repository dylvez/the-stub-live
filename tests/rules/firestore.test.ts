import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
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

describe('user profiles (unchanged behaviour)', () => {
  it('lets others change only the followers list', async () => {
    await seed(`users/${ALICE}`, { displayName: 'Alice', followers: [] });
    await assertSucceeds(updateDoc(doc(bob, `users/${ALICE}`), { followers: [BOB] }));
    await assertFails(updateDoc(doc(bob, `users/${ALICE}`), { displayName: 'Hacked' }));
    await assertSucceeds(updateDoc(doc(alice, `users/${ALICE}`), { displayName: 'Alice F.' }));
  });
});
