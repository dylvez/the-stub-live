// What the people linked on a show can see of each other's night, and how a person leaves or
// is removed. See docs/superpowers/specs/2026-12-06-linked-companions-design.md, phase L2.
//
// Each person's show stays their own, and nobody else can read it. What they choose to share
// is copied to a page of their own inside the group:
//
//   showGroups/{groupId}/pages/{uid}
//
// The copy holds only the fields in SHARED_FIELDS. It is written here, by the server, from the
// person's show, whenever that show changes (mirrorSharedPage in sharing.js). Nothing in the
// app writes it. So a private note, a saved link or a typed name can never reach another
// person, whatever the app's screens do: they are not in the list, and
// tests/unit/sharing.test.ts fails if one is ever added.
//
// Tests: tests/unit/sharing.test.ts (the list) and tests/rules/sharing.test.ts (the rest,
// against the emulator).

const { HttpsError } = require("firebase-functions/v2/https");
const { cleanText } = require("./shared");

/** Everything a shared page may hold. Nothing else is ever copied from a show. */
const SHARED_FIELDS = ["stubId", "rating", "vibeRating", "highlights", "standoutSong", "writeUp", "photos", "updatedAt"];
/** What is kept of each shared photo. */
const SHARED_PHOTO_FIELDS = ["url", "thumbUrl", "alt", "caption", "width", "height"];
const VIBES = ["energy", "crowd", "sound", "intimacy"];

const MAX = { writeUp: 20000, highlights: 30, photos: 60, text: 300 };

function fail(code, message) {
  return new HttpsError(code, message);
}

function cleanId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && !/[/\s]/.test(value) && value !== "." && value !== ".." ? value : "";
}

const score = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 10 ? value : null);
const webAddress = (value) => (typeof value === "string" && /^https?:\/\//.test(value) && value.length <= 2000 ? value : "");

/** One of a person's own photos as others may see it, or null when it has no description (D5). */
function sharedPhoto(photo) {
  if (!photo || typeof photo !== "object") return null;
  const alt = typeof photo.alt === "string" ? photo.alt.trim().slice(0, 1000) : "";
  const url = webAddress(photo.url);
  if (!alt || !url) return null;
  const out = { url, alt };
  if (webAddress(photo.thumbUrl)) out.thumbUrl = photo.thumbUrl;
  if (typeof photo.caption === "string" && photo.caption.trim()) out.caption = photo.caption.trim().slice(0, 500);
  for (const side of ["width", "height"]) if (typeof photo[side] === "number" && photo[side] > 0) out[side] = photo[side];
  return out;
}

/**
 * The part of a show that its owner shares with the people on it: rating, vibe scores,
 * highlights, standout song, write-up, and their own photos that have a description.
 * Pure. `updatedAt` is added by the caller.
 */
function sharedPage(stubId, stub) {
  const page = { stubId };
  if (score(stub.rating) !== null) page.rating = stub.rating;
  if (stub.vibeRating && typeof stub.vibeRating === "object") {
    const vibes = Object.fromEntries(VIBES.map((key) => [key, score(stub.vibeRating[key])]).filter(([, value]) => value !== null));
    if (Object.keys(vibes).length) page.vibeRating = vibes;
  }
  if (Array.isArray(stub.highlights)) {
    const highlights = stub.highlights.map((h) => cleanText(h, MAX.text)).filter(Boolean).slice(0, MAX.highlights);
    if (highlights.length) page.highlights = highlights;
  }
  const song = cleanText(stub.standoutSong, MAX.text);
  if (song) page.standoutSong = song;
  const body = stub.narrative && typeof stub.narrative.body === "string" ? stub.narrative.body.trim().slice(0, MAX.writeUp) : "";
  if (body) page.writeUp = body;
  if (Array.isArray(stub.photos)) {
    const photos = stub.photos.map(sharedPhoto).filter(Boolean).slice(0, MAX.photos);
    if (photos.length) page.photos = photos;
  }
  return page;
}

/** How many of a show's own photos are held back because they have no description. */
function photosHeldBack(stub) {
  return (Array.isArray(stub.photos) ? stub.photos : []).filter((p) => p && webAddress(p.url) && !(typeof p.alt === "string" && p.alt.trim())).length;
}

const linksOf = (stub) => (Array.isArray(stub.companionLinks) ? stub.companionLinks.filter((l) => l && typeof l.name === "string") : []);

/** Whether the group itself says this show is this person's place in it. A show cannot say so for itself. */
function isPlaceOf(group, uid, stubId) {
  return !!group && Array.isArray(group.members) && group.members.includes(uid) && !!group.stubOf && group.stubOf[uid] === stubId;
}

/**
 * Keep a person's shared page in step with their show. Called for every write to a show:
 * `before` and `after` are the show's data either side of the write (undefined when it did not
 * exist). Returns what was done, for the logs and the tests.
 * `tools` is { db, FieldValue, Timestamp, now? }.
 */
async function mirrorPage(tools, stubId, before, after) {
  const { db } = tools;
  const pageRef = (groupId, uid) => db.doc(`showGroups/${groupId}/pages/${uid}`);

  // The show was deleted: its owner is no longer on that night.
  if (!after) {
    if (!before || !cleanId(before.groupId) || !cleanId(before.userId)) return "nothing";
    const group = await db.doc(`showGroups/${before.groupId}`).get();
    if (!group.exists || !isPlaceOf(group.data(), before.userId, stubId)) return "nothing";
    await removeMember(tools, group, before.userId, { stubGone: true });
    return "left";
  }

  const uid = cleanId(after.userId);
  const groupId = cleanId(after.groupId);
  // The show moved out of a group (it left, or the field was changed by hand): drop the old page.
  if (before && cleanId(before.groupId) && before.groupId !== groupId && uid) {
    const old = await db.doc(`showGroups/${before.groupId}`).get();
    if (old.exists && !isPlaceOf(old.data(), uid, stubId)) await pageRef(before.groupId, uid).delete();
  }
  if (!uid || !groupId) return "nothing";

  const group = await db.doc(`showGroups/${groupId}`).get();
  // A show can name any group in its own `groupId`. Only the group's record, which the app
  // cannot write, decides whether it belongs.
  if (!group.exists || !isPlaceOf(group.data(), uid, stubId)) return "nothing";

  if (after.shareWithGroup !== true) {
    await pageRef(groupId, uid).delete();
    return "hidden";
  }
  const page = sharedPage(stubId, after);
  const same = before && before.shareWithGroup === true && before.groupId === groupId
    && JSON.stringify(sharedPage(stubId, before)) === JSON.stringify(page);
  if (same && (await pageRef(groupId, uid).get()).exists) return "unchanged";
  const now = tools.now ? tools.now() : Date.now();
  await pageRef(groupId, uid).set({ ...page, updatedAt: tools.Timestamp.fromMillis(now) });
  return "shared";
}

/**
 * Take one person out of a group: their page, their place in the group, the link to them on
 * the others' shows, and the links to the others on theirs. Typed names stay everywhere,
 * because whoever typed them typed them. A group left with one person is closed.
 *   group: the group's document snapshot.
 *   stubGone: true when the person's own show has been deleted, so there is nothing of theirs
 *   to tidy.
 */
async function removeMember(tools, group, uid, { stubGone = false } = {}) {
  const { db, FieldValue } = tools;
  const data = group.data();
  const stubOf = { ...(data.stubOf || {}) };
  const theirStubId = stubOf[uid];
  delete stubOf[uid];
  const members = (data.members || []).filter((m) => m !== uid);
  const closing = members.length < 2;

  await group.ref.collection("pages").doc(uid).delete();

  // The others' shows: the link to this person goes.
  for (const [other, stubId] of Object.entries(stubOf)) {
    const ref = db.doc(`stubs/${stubId}`);
    const snap = await ref.get();
    if (!snap.exists) continue;
    const links = linksOf(snap.data());
    const change = {};
    if (links.some((l) => l.uid === uid)) change.companionLinks = links.filter((l) => l.uid !== uid);
    if (closing) {
      change.groupId = FieldValue.delete();
      await group.ref.collection("pages").doc(other).delete();
    }
    if (Object.keys(change).length > 0) await ref.update(change);
  }

  // Their own show: no longer in the group, and no longer linked to anyone in it.
  if (!stubGone && theirStubId) {
    const ref = db.doc(`stubs/${theirStubId}`);
    const snap = await ref.get();
    if (snap.exists && snap.data().userId === uid) {
      const gone = new Set(data.members || []);
      await ref.update({
        groupId: FieldValue.delete(),
        // Sharing is a choice made for these people. It does not carry over to the next group.
        shareWithGroup: FieldValue.delete(),
        companionLinks: linksOf(snap.data()).filter((l) => !l.uid || !gone.has(l.uid)),
      });
    }
  }

  if (closing) await group.ref.delete();
  else await group.ref.update({ members, stubOf });
  return { closed: closing, left: members.length };
}

/** Leave a group you are in. Your show stays in your Showbook. `tools` is { db, FieldValue }. */
async function leaveGroup(tools, uid, input) {
  const groupId = cleanId(input && input.groupId);
  if (!groupId) throw fail("invalid-argument", "Say which show.");
  const group = await tools.db.doc(`showGroups/${groupId}`).get();
  if (!group.exists || !(group.data().members || []).includes(uid)) throw fail("not-found", "You are not linked with anyone on that show.");
  const done = await removeMember(tools, group, uid);
  return { left: true, closed: done.closed };
}

/**
 * Remove someone who accepted an invitation you sent. Only the sender can: the link may have
 * been forwarded to the wrong person. Whether you sent it is read from the invitation itself,
 * which the app cannot write.
 */
async function removeFromGroup(tools, uid, input) {
  const { db } = tools;
  const groupId = cleanId(input && input.groupId);
  const target = cleanId(input && input.uid);
  if (!groupId || !target || target === uid) throw fail("invalid-argument", "Say which show and which person.");
  const group = await db.doc(`showGroups/${groupId}`).get();
  const data = group.exists ? group.data() : null;
  if (!data || !(data.members || []).includes(uid)) throw fail("not-found", "You are not linked with anyone on that show.");
  if (!(data.members || []).includes(target)) throw fail("not-found", "That person is not linked on this show.");
  const myStubId = data.stubOf && data.stubOf[uid];
  const sent = await db.collection("invitations").where("fromUid", "==", uid).where("acceptedBy", "==", target).get();
  const mine = sent.docs.some((doc) => Array.isArray(doc.data().stubIds) && doc.data().stubIds.includes(myStubId));
  if (!mine) throw fail("permission-denied", "Only the person who invited them can remove them.");
  const done = await removeMember(tools, group, target);
  return { removed: true, closed: done.closed };
}

module.exports = {
  SHARED_FIELDS, SHARED_PHOTO_FIELDS, sharedPage, sharedPhoto, photosHeldBack, isPlaceOf,
  mirrorPage, removeMember, leaveGroup, removeFromGroup,
};
