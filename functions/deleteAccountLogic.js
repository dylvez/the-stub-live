// Deleting a person and everything they put in the app. Separate from the function itself so
// it can be tested against the emulators (tests/rules/account.test.ts).
//
// What goes, in this order (the sign-in account last, so a failure part-way can be retried):
//   - their shows (stubs where userId is theirs) and every photo stored for them, under
//     users/{uid}/ and the older stubs/{stubId}/ folders
//   - users/{uid} and everything under it (playlists, import batches)
//   - profiles/{uid}, and their name in anyone else's followers or following list
//   - usage/{uid}, appleUsage/{uid}, their venue notes
//   - their reactions and comments on other people's public shows
//   - their place in any group of linked people, the invitations they sent or used, and their
//     id on other people's shows (the name the other person typed for them stays)
//   - the sign-in account
// Shared caches (briefings, ticket links, Apple song matches) hold nothing personal and stay.

const { forgetPerson } = require("./invitationsLogic");

const BATCH = 400;

async function deleteDocs(db, refs) {
  for (let i = 0; i < refs.length; i += BATCH) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + BATCH)) batch.delete(ref);
    await batch.commit();
  }
}

/**
 * Remove everything belonging to `uid`. `tools` is { db, bucket, auth, FieldValue }: the admin
 * Firestore, the Storage bucket, admin Auth, and Firestore's FieldValue. Returns what it did.
 */
async function deleteAccountData(tools, uid) {
  const { db, bucket, auth, FieldValue } = tools;
  if (typeof uid !== "string" || uid.length === 0) throw new Error("No account to delete.");
  const done = { shows: 0, photoFolders: 0, venueNotes: 0, followLinks: 0, othersShowsCleaned: 0, groups: 0, invitations: 0, signIn: false };

  // Linked people first, while the groups still say which of other people's shows name them.
  const forgotten = await forgetPerson({ db, FieldValue }, uid);
  done.groups = forgotten.groups;
  done.invitations = forgotten.invitations;

  // Shows, and the photo folders that belong to them.
  const shows = await db.collection("stubs").where("userId", "==", uid).get();
  const showIds = shows.docs.map((d) => d.id);
  await bucket.deleteFiles({ prefix: `users/${uid}/` });
  done.photoFolders += 1;
  for (const id of showIds) {
    await bucket.deleteFiles({ prefix: `stubs/${id}/` });
    done.photoFolders += 1;
  }
  await deleteDocs(db, shows.docs.map((d) => d.ref));
  done.shows = showIds.length;

  // Private records, with their subcollections.
  await db.recursiveDelete(db.doc(`users/${uid}`));

  // Public profile, and their place in anyone else's lists.
  for (const field of ["followers", "following"]) {
    const linked = await db.collection("profiles").where(field, "array-contains", uid).get();
    for (const doc of linked.docs) {
      if (doc.id === uid) continue;
      await doc.ref.update({ [field]: FieldValue.arrayRemove(uid) });
      done.followLinks += 1;
    }
  }
  await deleteDocs(db, [db.doc(`profiles/${uid}`), db.doc(`usage/${uid}`), db.doc(`appleUsage/${uid}`)]);

  const notes = await db.collection("venueNotes").where("userId", "==", uid).get();
  await deleteDocs(db, notes.docs.map((d) => d.ref));
  done.venueNotes = notes.size;

  // Reactions and comments left on other people's public shows.
  const publicShows = await db.collection("stubs").where("visibility", "==", "public").get();
  for (const doc of publicShows.docs) {
    const data = doc.data();
    const reactions = Array.isArray(data.reactions) ? data.reactions : [];
    const comments = Array.isArray(data.comments) ? data.comments : [];
    const keptReactions = reactions.filter((r) => !r || r.userId !== uid);
    const keptComments = comments.filter((c) => !c || c.userId !== uid);
    if (keptReactions.length !== reactions.length || keptComments.length !== comments.length) {
      await doc.ref.update({ reactions: keptReactions, comments: keptComments });
      done.othersShowsCleaned += 1;
    }
  }

  // Last: the sign-in account. Already gone is fine.
  try {
    await auth.deleteUser(uid);
  } catch (err) {
    if (!err || err.code !== "auth/user-not-found") throw err;
  }
  done.signIn = true;
  return done;
}

/** True when the person signed in within `maxAgeSeconds` (Firebase's auth_time is in seconds). */
function signedInRecently(token, nowSeconds, maxAgeSeconds = 600) {
  const authTime = token && Number(token.auth_time);
  return Number.isFinite(authTime) && nowSeconds - authTime <= maxAgeSeconds;
}

module.exports = { deleteAccountData, signedInRecently };
