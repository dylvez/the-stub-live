// Inviting the people you went to a show with. Separate from the callable functions so it can
// be tested against the emulators (tests/rules/invitations.test.ts).
// See docs/superpowers/specs/2026-12-06-linked-companions-design.md.
//
// The three steps:
//   createInvitation  the owner of a show makes a link for one of the names under "Who came"
//   cancelInvitation  the owner withdraws a link nobody has used
//   acceptInvitation  the person who opened the link gets the show in their own book, or links
//                     the one they already have, and both shows record each other as linked
//
// What an accepting person is given is the show's facts only: who played, where, when, the
// setlist and the poster. Never the inviter's rating, write-up, photos, notes, links or the
// other names they typed.

const crypto = require("node:crypto");
const path = require("node:path");
const { HttpsError } = require("firebase-functions/v2/https");
const { spend, cleanText } = require("./shared");
const { removeMember, mirrorPage } = require("./sharingLogic");
const { downloadUrl } = require("./storageUrl");

const LIMITS = {
  /** Invitations one person may make in a day. */
  perDay: 30,
  /** People linked on one show. */
  groupSize: 20,
  /** Days before an unused invitation lapses. */
  daysOpen: 30,
  /** Shows one invitation may cover (an invitation for everything one person was at). */
  showsPerInvitation: 100,
  nameLength: 80,
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The facts copied to the accepting person's new show. Nothing personal belongs in this list. */
const COPIED_FACTS = [
  "eventId", "artistIds", "artistName", "venueId", "venueName", "artistImage", "date", "showDate",
  "genre", "city", "state", "country", "geo", "setlist", "status",
];

function fail(code, message) {
  return new HttpsError(code, message);
}

/** A document id from a caller: a plain string that cannot reach another path. */
function cleanId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && !/[/\s]/.test(value) && value !== "." && value !== ".." ? value : "";
}

function millisOf(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  const parsed = typeof value === "string" || typeof value === "number" ? new Date(value).getTime() : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

/** "YYYY-MM-DD" for a show, from its canonical day or its older date field. "" when unknown. */
function showDay(stub) {
  if (typeof stub.showDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(stub.showDate)) return stub.showDate;
  const ms = millisOf(stub.date);
  return ms ? new Date(ms).toISOString().slice(0, 10) : "";
}

/** A show as an invited person sees it before signing in. */
function invitedShow(stub) {
  return {
    artistName: cleanText(stub.artistName, 200),
    venueName: cleanText(stub.venueName, 200),
    showDate: showDay(stub),
    going: stub.status === "going",
  };
}

function linksOf(stub) {
  return Array.isArray(stub.companionLinks) ? stub.companionLinks.filter((l) => l && typeof l.name === "string") : [];
}

function namesOf(stub) {
  return Array.isArray(stub.companions) ? stub.companions.filter((n) => typeof n === "string") : [];
}

/** True while an invitation can still be accepted. */
function isOpen(invitation, nowMs) {
  return !!invitation && !invitation.cancelled && !invitation.acceptedBy && millisOf(invitation.expiresAt) > nowMs;
}

async function displayNameOf(read, db, uid, fallback) {
  const profile = await read(db.doc(`profiles/${uid}`));
  const name = cleanText((profile.exists && profile.data().displayName) || fallback || "", LIMITS.nameLength);
  return name || "Someone";
}

/**
 * Make an invitation link for one typed name: on one of the caller's shows, or on many at once
 * (`stubIds`), so a person on fourteen shows gets one link and picks which to add. Asking again
 * for one show whose invitation is still open gives the same link back and does not count
 * against the daily limit. An invitation for many shows covers those where the name is neither
 * linked nor already invited. `tools` is { db, Timestamp, now? }.
 */
async function createInvitation(tools, uid, input, callerName) {
  const { db, Timestamp } = tools;
  const now = tools.now ? tools.now() : Date.now();
  const name = typeof (input && input.name) === "string" ? input.name.trim() : "";
  const asked = Array.isArray(input && input.stubIds) ? input.stubIds : [input && input.stubId];
  const ids = [...new Set(asked.map(cleanId).filter(Boolean))];
  if (ids.length === 0 || !name || name.length > LIMITS.nameLength) throw fail("invalid-argument", "Say which show and which name.");
  if (ids.length > LIMITS.showsPerInvitation) throw fail("invalid-argument", `One invitation can cover at most ${LIMITS.showsPerInvitation} shows.`);

  const firsts = await Promise.all(ids.map((id) => db.doc(`stubs/${id}`).get()));
  for (const snap of firsts) {
    if (!snap.exists || snap.data().userId !== uid) throw fail("not-found", "That show is not yours to invite people to.");
    if (!namesOf(snap.data()).includes(name)) throw fail("failed-precondition", "Add this name to the show first, then invite them.");
  }

  let chosen = ids;
  if (ids.length === 1) {
    const known = linksOf(firsts[0].data()).find((l) => l.name === name);
    if (known && known.uid) throw fail("already-exists", `${name} is already linked to this show.`);
    if (known && known.inviteId) {
      const old = await db.doc(`invitations/${known.inviteId}`).get();
      if (old.exists && isOpen(old.data(), now)) return { inviteId: known.inviteId, reused: true, shows: 1 };
    }
  } else {
    // Many shows: leave out those where the name is linked, or has an invitation still open.
    const openIds = new Set();
    const invited = [...new Set(firsts.map((snap) => (linksOf(snap.data()).find((l) => l.name === name) || {}).inviteId).filter(Boolean))];
    for (const inviteId of invited) {
      const old = await db.doc(`invitations/${inviteId}`).get();
      if (old.exists && isOpen(old.data(), now)) openIds.add(inviteId);
    }
    chosen = firsts.filter((snap) => {
      const link = linksOf(snap.data()).find((l) => l.name === name);
      return !(link && (link.uid || (link.inviteId && openIds.has(link.inviteId))));
    }).map((snap) => snap.id);
    if (chosen.length === 0) throw fail("failed-precondition", `${name} is already linked or invited on every one of these shows.`);
  }

  await spend(db, uid, "invitations", LIMITS.perDay);
  const fromName = await displayNameOf((ref) => ref.get(), db, uid, callerName);
  const inviteId = crypto.randomBytes(18).toString("base64url");

  await db.runTransaction(async (tx) => {
    const snaps = [];
    for (const id of chosen) snaps.push(await tx.get(db.doc(`stubs/${id}`)));
    for (const snap of snaps) {
      if (!snap.exists || snap.data().userId !== uid) throw fail("not-found", "That show is not yours to invite people to.");
    }
    tx.set(db.doc(`invitations/${inviteId}`), {
      fromUid: uid,
      fromName,
      stubIds: chosen,
      shows: snaps.map((snap) => invitedShow(snap.data())),
      createdAt: Timestamp.fromMillis(now),
      expiresAt: Timestamp.fromMillis(now + LIMITS.daysOpen * DAY_MS),
    });
    for (const snap of snaps) {
      const stub = snap.data();
      // D2: the person inviting shares their night with the people on the show, as the dialog
      // says, unless they chose not to there or have already chosen on the show itself.
      const share = typeof stub.shareWithGroup === "boolean" ? {} : { shareWithGroup: !(input && input.share === false) };
      tx.update(snap.ref, { companionLinks: [...linksOf(stub).filter((l) => l.name !== name), { name, inviteId }], ...share });
    }
  });
  return { inviteId, reused: false, shows: chosen.length };
}

/** Withdraw an invitation nobody has used. Only its sender may. `tools` is { db }. */
async function cancelInvitation(tools, uid, input) {
  const { db } = tools;
  const inviteId = cleanId(input && input.inviteId);
  if (!inviteId) throw fail("invalid-argument", "Say which invitation.");
  const inviteRef = db.doc(`invitations/${inviteId}`);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(inviteRef);
    if (!snap.exists || snap.data().fromUid !== uid) throw fail("not-found", "That invitation is not yours.");
    const invite = snap.data();
    if (invite.acceptedBy) throw fail("failed-precondition", "This invitation has already been accepted.");
    const stubIds = Array.isArray(invite.stubIds) ? invite.stubIds : [];
    const stubs = [];
    for (const id of stubIds) stubs.push(await tx.get(db.doc(`stubs/${id}`)));
    tx.update(inviteRef, { cancelled: true });
    for (const stub of stubs) {
      if (!stub.exists || stub.data().userId !== uid) continue;
      tx.update(stub.ref, { companionLinks: linksOf(stub.data()).filter((l) => l.inviteId !== inviteId) });
    }
  });
  return { cancelled: true };
}

/**
 * Copy a show's poster into the accepting person's own storage folder, so their show does not
 * depend on someone else's files. Returns the poster record to store, or null when there is no
 * poster. Only files in the inviter's own folder for that show are ever copied: the path comes
 * from a document its owner can edit, and must not be a way to fetch someone else's photo.
 */
async function copyPoster(tools, poster, from, to) {
  if (!poster || typeof poster.url !== "string" || !poster.url) return null;
  const { storageRef, thumbRef, url, thumbUrl, ...rest } = poster;
  // A poster that lives on the web and was never uploaded is a plain link: keep it as it is.
  if (!storageRef) return { ...rest, url, ...(thumbUrl && !thumbRef ? { thumbUrl } : {}) };

  const allowed = [`users/${from.uid}/stubs/${from.stubId}/`, `stubs/${from.stubId}/`];
  const mine = (p) => typeof p === "string" && !p.includes("..") && allowed.some((prefix) => p.startsWith(prefix));
  if (!mine(storageRef)) return null;

  const copyOne = async (source, label) => {
    const target = `users/${to.uid}/stubs/${to.stubId}/poster-${label}${path.extname(source) || ".jpg"}`;
    const copy = tools.bucket.file(target);
    await tools.bucket.file(source).copy(copy);
    // The copy gets a web address of its own, not the one the original was given.
    const token = crypto.randomUUID();
    await copy.setMetadata({ cacheControl: "private, max-age=31536000", metadata: { firebaseStorageDownloadTokens: token } });
    return { ref: target, url: downloadUrl(tools.bucket.name, target, token) };
  };
  const full = await copyOne(storageRef, "full");
  const copied = { ...rest, url: full.url, storageRef: full.ref };
  if (mine(thumbRef)) {
    const thumb = await copyOne(thumbRef, "thumb");
    copied.thumbUrl = thumb.url;
    copied.thumbRef = thumb.ref;
  }
  return copied;
}

/**
 * Accept one show of an invitation, in one transaction, so a link used twice cannot make two
 * shows. `theirStubId` is null for "the invitation's only show". Returns
 * { stubId, created, poster, from }.
 */
async function acceptOne(tools, uid, { inviteId, theirStubId: askedStubId, existingStubId, callerName, now }) {
  const { db, Timestamp } = tools;
  const inviteRef = db.doc(`invitations/${inviteId}`);
  const stamp = Timestamp.fromMillis(now);

  return db.runTransaction(async (tx) => {
    // Every read comes first; a transaction cannot read after it has written.
    const inviteSnap = await tx.get(inviteRef);
    if (!inviteSnap.exists) throw fail("not-found", "This invitation does not exist. Check the link.");
    const invite = inviteSnap.data();
    if (invite.fromUid === uid) throw fail("failed-precondition", "This is your own invitation. Send the link to the person you went with.");
    if (invite.cancelled) throw fail("failed-precondition", "This invitation was cancelled.");
    if (invite.acceptedBy && invite.acceptedBy !== uid) throw fail("failed-precondition", "This invitation has already been used.");

    const stubIds = Array.isArray(invite.stubIds) ? invite.stubIds.map(cleanId).filter(Boolean) : [];
    const theirStubId = askedStubId || stubIds[0] || "";
    if (!stubIds.includes(theirStubId)) throw fail("invalid-argument", "That show is not part of this invitation.");
    const theirRef = db.doc(`stubs/${theirStubId}`);
    const theirSnap = await tx.get(theirRef);
    if (!theirSnap.exists || theirSnap.data().userId !== invite.fromUid) {
      throw fail("not-found", "The show this invitation was for is no longer there.");
    }
    const theirs = theirSnap.data();

    const groupRef = theirs.groupId ? db.doc(`showGroups/${theirs.groupId}`) : db.collection("showGroups").doc();
    const groupSnap = theirs.groupId ? await tx.get(groupRef) : null;
    const group = groupSnap && groupSnap.exists ? groupSnap.data() : null;
    const members = group && Array.isArray(group.members) ? group.members : [invite.fromUid];
    const stubOf = group && group.stubOf && typeof group.stubOf === "object" ? group.stubOf : { [invite.fromUid]: theirStubId };

    // Each show of an invitation can be taken once. Taken again by the same person while they
    // are still on it: the same show back, nothing new. Taken and since left, or removed: the
    // link is used up, so a removed person cannot come back with it. (An invitation accepted
    // before `taken` was kept has had all its shows taken.)
    const taken = Array.isArray(invite.taken) ? invite.taken : invite.acceptedBy ? stubIds : [];
    if (taken.includes(theirStubId)) {
      if (invite.acceptedBy === uid && stubOf[uid]) return { stubId: stubOf[uid], created: false, poster: null, from: null };
      throw fail("failed-precondition", "This invitation has already been used.");
    }
    if (!invite.acceptedBy && millisOf(invite.expiresAt) <= now) throw fail("deadline-exceeded", "This invitation has lapsed. Ask for a new one.");
    if (!members.includes(uid) && members.length >= LIMITS.groupSize) {
      throw fail("resource-exhausted", `This show already has ${LIMITS.groupSize} people linked.`);
    }

    const myStubId = stubOf[uid] || existingStubId;
    const myRef = myStubId ? db.doc(`stubs/${myStubId}`) : db.collection("stubs").doc();
    let mine = null;
    if (myStubId) {
      const mySnap = await tx.get(myRef);
      if (!mySnap.exists || mySnap.data().userId !== uid) throw fail("permission-denied", "That show is not yours.");
      mine = mySnap.data();
      if (mine.groupId && mine.groupId !== groupRef.id) {
        throw fail("failed-precondition", "Your show is already linked with other people. Add this one as a new show instead.");
      }
    }
    const myName = await displayNameOf((ref) => tx.get(ref), db, uid, callerName);
    const theirName = cleanText(invite.fromName, LIMITS.nameLength) || "Someone";

    // Writes.
    tx.set(groupRef, {
      artistName: cleanText(theirs.artistName, 200),
      venueName: cleanText(theirs.venueName, 200),
      showDate: showDay(theirs),
      members: members.includes(uid) ? members : [...members, uid],
      stubOf: { ...stubOf, [uid]: myRef.id },
      createdBy: group ? group.createdBy : invite.fromUid,
      createdAt: group ? group.createdAt : stamp,
    });

    // The inviter's show: the typed name becomes a linked person.
    const theirLinks = linksOf(theirs);
    const typed = theirLinks.find((l) => l.inviteId === inviteId);
    const theirNameForMe = typed ? typed.name : myName;
    const theirNames = namesOf(theirs);
    tx.update(theirRef, {
      groupId: groupRef.id,
      companions: theirNames.includes(theirNameForMe) ? theirNames : [...theirNames, theirNameForMe],
      companionLinks: [
        ...theirLinks.filter((l) => l.inviteId !== inviteId && l.uid !== uid),
        { name: theirNameForMe, uid, inviteId, linkedAt: stamp },
      ],
    });

    // The accepting person's show.
    const backLink = { name: theirName, uid: invite.fromUid, linkedAt: stamp };
    if (mine) {
      const myLinks = linksOf(mine);
      const myNames = namesOf(mine);
      const already = myLinks.some((l) => l.uid === invite.fromUid);
      tx.update(myRef, {
        groupId: groupRef.id,
        ...(already ? {} : {
          companions: myNames.includes(theirName) ? myNames : [...myNames, theirName],
          companionLinks: [...myLinks.filter((l) => l.name !== theirName), backLink],
        }),
      });
    } else {
      const facts = {};
      for (const key of COPIED_FACTS) if (theirs[key] !== undefined) facts[key] = theirs[key];
      tx.set(myRef, {
        ...facts,
        id: myRef.id,
        userId: uid,
        status: theirs.status === "going" ? "going" : "attended",
        visibility: "private",
        companions: [theirName],
        companionLinks: [backLink],
        groupId: groupRef.id,
        photos: [],
        photoCount: 0,
        highlights: [],
        reactions: [],
        comments: [],
        shares: 0,
        createdAt: stamp,
        updatedAt: stamp,
      });
    }

    tx.update(inviteRef, { ...(invite.acceptedBy ? {} : { acceptedBy: uid, acceptedAt: stamp }), taken: [...taken, theirStubId] });
    return {
      stubId: myRef.id,
      created: !mine,
      poster: mine ? null : theirs.poster || null,
      from: { uid: invite.fromUid, stubId: theirStubId },
    };
  });
}

/**
 * Accept an invitation as `uid`. For each show accepted, gives them a show of their own with
 * the facts filled in, or, when they name a show they already have, links that one and changes
 * nothing else in it. Safe to call twice: a show already taken gives the same show back.
 *
 *   One show:   { inviteId, existingStubId? }
 *   Many shows: { inviteId, choices: [{ stubId, existingStubId? }] }, the inviter's show ids
 *               the person chose, each with the person's own show to link, if any.
 *
 * Returns { stubId, created } for the first show, `added` for every show taken, and `skipped`
 * for the shows that could not be (a group already full, say).
 * `tools` is { db, bucket, Timestamp, FieldValue?, now? }.
 */
async function acceptInvitation(tools, uid, input, callerName) {
  const { db } = tools;
  const now = tools.now ? tools.now() : Date.now();
  const inviteId = cleanId(input && input.inviteId);
  if (!inviteId) throw fail("invalid-argument", "Say which invitation.");

  let choices;
  if (Array.isArray(input && input.choices)) {
    const seen = new Set();
    choices = input.choices
      .map((c) => ({ stubId: cleanId(c && c.stubId), existingStubId: cleanId(c && c.existingStubId) }))
      .filter((c) => c.stubId && !seen.has(c.stubId) && seen.add(c.stubId));
    if (choices.length === 0) throw fail("invalid-argument", "Choose at least one show to add.");
    if (choices.length > LIMITS.showsPerInvitation) throw fail("invalid-argument", "That is more shows than one invitation covers.");
  } else {
    choices = [{ stubId: "", existingStubId: cleanId(input && input.existingStubId) }];
  }

  // With one show the person is told why it failed. With many, the others still go ahead, and
  // only when none could be taken is the first reason given.
  const results = [];
  const skipped = [];
  let firstError = null;
  for (const choice of choices) {
    try {
      results.push(await acceptOne(tools, uid, { inviteId, theirStubId: choice.stubId, existingStubId: choice.existingStubId, callerName, now }));
    } catch (err) {
      if (choices.length === 1) throw err;
      firstError = firstError || err;
      skipped.push({ stubId: choice.stubId, why: err instanceof HttpsError ? err.message : "That did not work." });
    }
  }
  if (results.length === 0) throw firstError || fail("internal", "That did not work.");

  // The poster is a file, so it is copied after the records are safely written. If the copy
  // fails the new show simply has no poster; its owner can add one.
  for (const outcome of results) {
    if (!outcome.created || !outcome.poster) continue;
    try {
      const poster = await copyPoster(tools, outcome.poster, outcome.from, { uid, stubId: outcome.stubId });
      if (poster) await db.doc(`stubs/${outcome.stubId}`).update({ poster });
    } catch (err) {
      console.warn("acceptInvitation: the poster was not copied", err && err.message);
    }
  }
  // What the inviter shares is copied now, before this returns, so it is there when the
  // accepting person first opens their show. (The function that follows every write to a show
  // would copy it a moment later; a moment later is too late for a first look.)
  for (const outcome of results) {
    if (!outcome.from) continue;
    try {
      const theirs = await db.doc(`stubs/${outcome.from.stubId}`).get();
      if (theirs.exists) await mirrorPage(tools, outcome.from.stubId, undefined, theirs.data());
    } catch (err) {
      console.warn("acceptInvitation: the inviter's shared page was not copied yet", err && err.message);
    }
  }
  return {
    stubId: results[0].stubId,
    created: results[0].created,
    added: results.map((r) => ({ stubId: r.stubId, created: r.created, from: r.from ? r.from.stubId : null })),
    skipped,
  };
}

/**
 * Take a person out of everything the invitations made, when their account is deleted: the
 * groups they were in, the invitations they sent or used, and their id on other people's shows.
 * The name another person typed for them stays, because that person typed it.
 * `tools` is { db, FieldValue }. Returns how many groups and invitations were touched.
 */
async function forgetPerson(tools, uid) {
  const { db } = tools;
  const done = { groups: 0, invitations: 0 };

  const groups = await db.collection("showGroups").where("members", "array-contains", uid).get();
  for (const doc of groups.docs) {
    // Their page, their place, and the links to them on other people's shows. Their own shows
    // are deleted with the rest of the account, so there is nothing of theirs to tidy here.
    await removeMember(tools, doc, uid, { stubGone: true });
    done.groups += 1;
  }

  for (const field of ["fromUid", "acceptedBy"]) {
    const invitations = await db.collection("invitations").where(field, "==", uid).get();
    for (const doc of invitations.docs) {
      await doc.ref.delete();
      done.invitations += 1;
    }
  }
  return done;
}

module.exports = {
  LIMITS, COPIED_FACTS, createInvitation, cancelInvitation, acceptInvitation, forgetPerson,
  copyPoster, invitedShow, isOpen, showDay,
};
