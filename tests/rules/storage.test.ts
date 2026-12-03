import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, type Firestore } from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes, type FirebaseStorage } from 'firebase/storage';
import { ALICE, BOB, startEnvironment, stub } from './helpers';

let env: RulesTestEnvironment;
let alice: FirebaseStorage;
let bob: FirebaseStorage;
let nobody: FirebaseStorage;

const JPEG = { contentType: 'image/jpeg' };
const bytes = (n = 16): Uint8Array => new Uint8Array(n);

const NEW_PATH = `users/${ALICE}/stubs/s1/photo.jpg`;
const OLD_PATH = 'stubs/s1/photo.jpg';

beforeAll(async () => {
  env = await startEnvironment();
  alice = env.authenticatedContext(ALICE).storage() as unknown as FirebaseStorage;
  bob = env.authenticatedContext(BOB).storage() as unknown as FirebaseStorage;
  nobody = env.unauthenticatedContext().storage() as unknown as FirebaseStorage;
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
});

/** Put a file and, optionally, a stub document in place, past the rules. */
async function seed(path: string, stubData?: Record<string, unknown>): Promise<void> {
  await env.withSecurityRulesDisabled(async (admin) => {
    await uploadBytes(ref(admin.storage() as unknown as FirebaseStorage, path), bytes(), JPEG);
    if (stubData) {
      await setDoc(doc(admin.firestore() as unknown as Firestore, 'stubs/s1'), stubData);
    }
  });
}

describe('stub photos: uploading', () => {
  it('lets the owner upload to their own folder, before the stub is saved', async () => {
    await assertSucceeds(uploadBytes(ref(alice, NEW_PATH), bytes(), JPEG));
    await assertSucceeds(uploadBytes(ref(alice, `users/${ALICE}/stubs/s1/b.png`), bytes(), { contentType: 'image/png' }));
    await assertSucceeds(uploadBytes(ref(alice, `users/${ALICE}/stubs/s1/c.webp`), bytes(), { contentType: 'image/webp' }));
  });

  it('refuses a second user writing into another user\'s folder', async () => {
    await assertFails(uploadBytes(ref(bob, NEW_PATH), bytes(), JPEG));
  });

  it('refuses a second user overwriting an existing photo', async () => {
    await seed(NEW_PATH, stub(ALICE, { visibility: 'public' }));
    await assertFails(uploadBytes(ref(bob, NEW_PATH), bytes(), JPEG));
  });

  it('refuses signed-out visitors', async () => {
    await assertFails(uploadBytes(ref(nobody, NEW_PATH), bytes(), JPEG));
  });

  it('refuses files that are not JPEG, PNG or WebP', async () => {
    await assertFails(uploadBytes(ref(alice, `users/${ALICE}/stubs/s1/notes.txt`), bytes(), { contentType: 'text/plain' }));
    await assertFails(uploadBytes(ref(alice, `users/${ALICE}/stubs/s1/page.html`), bytes(), { contentType: 'text/html' }));
    await assertFails(uploadBytes(ref(alice, `users/${ALICE}/stubs/s1/a.gif`), bytes(), { contentType: 'image/gif' }));
  });

  it('refuses files over 10 MB', async () => {
    await assertFails(uploadBytes(ref(alice, NEW_PATH), bytes(10 * 1024 * 1024 + 1), JPEG));
  });
});

describe('stub photos: reading', () => {
  it('lets the owner read their photo whether or not the stub exists yet', async () => {
    await seed(NEW_PATH);
    await assertSucceeds(getBytes(ref(alice, NEW_PATH)));
  });

  it('keeps a private stub\'s photos from a second user and from signed-out visitors', async () => {
    await seed(NEW_PATH, stub(ALICE, { visibility: 'private' }));
    await assertSucceeds(getBytes(ref(alice, NEW_PATH)));
    await assertFails(getBytes(ref(bob, NEW_PATH)));
    await assertFails(getBytes(ref(nobody, NEW_PATH)));
  });

  it('keeps a friends-only stub\'s photos private for now', async () => {
    await seed(NEW_PATH, stub(ALICE, { visibility: 'friends' }));
    await assertFails(getBytes(ref(bob, NEW_PATH)));
  });

  it('keeps photos private when there is no stub document', async () => {
    await seed(NEW_PATH);
    await assertFails(getBytes(ref(bob, NEW_PATH)));
    await assertFails(getBytes(ref(nobody, NEW_PATH)));
  });

  it('opens a public stub\'s photos to everyone', async () => {
    await seed(NEW_PATH, stub(ALICE, { visibility: 'public' }));
    await assertSucceeds(getBytes(ref(bob, NEW_PATH)));
    await assertSucceeds(getBytes(ref(nobody, NEW_PATH)));
  });

  it('does not open photos because someone else made a public stub with the same id', async () => {
    // The file is in Alice's folder, but stubs/s1 belongs to Bob and is public.
    await seed(NEW_PATH, stub(BOB, { visibility: 'public' }));
    await assertFails(getBytes(ref(bob, NEW_PATH)));
    await assertFails(getBytes(ref(nobody, NEW_PATH)));
  });
});

describe('stub photos: deleting', () => {
  it('lets only the owner delete', async () => {
    await seed(NEW_PATH, stub(ALICE, { visibility: 'public' }));
    await assertFails(deleteObject(ref(bob, NEW_PATH)));
    await assertFails(deleteObject(ref(nobody, NEW_PATH)));
    await assertSucceeds(deleteObject(ref(alice, NEW_PATH)));
  });
});

describe('photos uploaded before the path change (stubs/{stubId}/...)', () => {
  it('takes no new uploads, even from the stub\'s owner', async () => {
    await seed(OLD_PATH, stub(ALICE));
    await assertFails(uploadBytes(ref(alice, 'stubs/s1/new.jpg'), bytes(), JPEG));
    await assertFails(uploadBytes(ref(alice, OLD_PATH), bytes(), JPEG));
    await assertFails(uploadBytes(ref(bob, 'stubs/s1/new.jpg'), bytes(), JPEG));
  });

  it('keeps a private stub\'s old photos to its owner', async () => {
    await seed(OLD_PATH, stub(ALICE, { visibility: 'private' }));
    await assertSucceeds(getBytes(ref(alice, OLD_PATH)));
    await assertFails(getBytes(ref(bob, OLD_PATH)));
    await assertFails(getBytes(ref(nobody, OLD_PATH)));
  });

  it('opens a public stub\'s old photos to everyone', async () => {
    await seed(OLD_PATH, stub(ALICE, { visibility: 'public' }));
    await assertSucceeds(getBytes(ref(bob, OLD_PATH)));
    await assertSucceeds(getBytes(ref(nobody, OLD_PATH)));
  });

  it('lets only the stub\'s owner delete an old photo', async () => {
    await seed(OLD_PATH, stub(ALICE, { visibility: 'public' }));
    await assertFails(deleteObject(ref(bob, OLD_PATH)));
    await assertSucceeds(deleteObject(ref(alice, OLD_PATH)));
  });

  it('leaves orphaned old photos (no stub document) unreadable', async () => {
    await seed(OLD_PATH);
    await assertFails(getBytes(ref(alice, OLD_PATH)));
    await assertFails(getBytes(ref(nobody, OLD_PATH)));
  });
});

describe('anything outside the stub photo folders', () => {
  it('is closed', async () => {
    await assertFails(uploadBytes(ref(alice, `users/${ALICE}/avatar.jpg`), bytes(), JPEG));
    await assertFails(uploadBytes(ref(alice, 'misc/file.jpg'), bytes(), JPEG));
  });
});
