// What an admin can change, and the checks on each change (docs/superpowers/specs/
// 2026-12-06-region-admin-design.md, phase R2). Every change here:
//
//   - asks first whether this person is an admin of this region, and what kind;
//   - checks what was sent (regionConfigLogic.js) before storing any of it;
//   - writes a line to the admin log, with the value before.
//
// The handlers in regionAdmin.js are thin: they call these and turn the three errors below
// into replies. Tests: tests/rules/region-admin.test.ts, against the emulator.

const config = require("./regionConfigLogic");
const { NotValid } = config;
const { writeAdminLog } = require("./adminLogLogic");
const { RICHMOND } = require("./regionRunsLogic");

/** This person may not do this. The message is safe to show them. */
class Denied extends Error {
  constructor(message = "You cannot do that.") {
    super(message);
    this.name = "Denied";
  }
}

/** The thing asked about does not exist, or is not theirs to see. */
class Missing extends Error {
  constructor(message = "That could not be found.") {
    super(message);
    this.name = "Missing";
  }
}

const IN_CODE = "This region's venue sites are still kept in the app's code. They can be changed here once they have been moved over.";

/** The caller's role in a region: "owner" or "operator". Throws Missing for anyone else. */
async function roleIn(db, uid, regionId) {
  if (typeof uid !== "string" || !uid) throw new Missing();
  const snap = await db.doc(`admins/${uid}`).get();
  const data = snap.exists ? snap.data() : null;
  if (!data) throw new Missing();
  if (data.role === "owner") return "owner";
  if (data.role === "operator" && Array.isArray(data.regions) && data.regions.includes(regionId)) return "operator";
  throw new Missing();
}

/** Throws unless the caller is the owner: Missing for someone who is no admin at all, Denied for an operator. */
async function requireOwner(db, uid, message) {
  if (typeof uid !== "string" || !uid) throw new Missing();
  const snap = await db.doc(`admins/${uid}`).get();
  const role = snap.exists ? snap.data().role : null;
  if (role === "owner") return;
  if (role === "operator") throw new Denied(message);
  throw new Missing();
}

/** A region the admin screens can change: it exists and keeps its sources in the database. */
async function editableRegion(db, regionId) {
  if (typeof regionId !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(regionId)) throw new Missing();
  const ref = db.doc(`regions/${regionId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new Missing();
  if (snap.data().sourcesFrom !== "database") throw new NotValid(IN_CODE);
  return { ref, data: snap.data(), region: { ...snap.data(), id: regionId } };
}

function logger(db, deps, by, regionId) {
  return (action, target, before, after) => writeAdminLog(db, { by, regionId, action, target, before, after }, { now: deps.now(), toTimestamp: deps.toTimestamp });
}

/**
 * Add a region, or change one. The owner only.
 *   deps: { now, toTimestamp, placeShows } - placeShows moves a source's shows in or out of the
 *   app, which is needed when a region goes live or back to draft.
 */
async function saveRegion(db, uid, { regionId = "", region }, deps) {
  await requireOwner(db, uid, "Only the owner can add or change a region.");
  const valid = config.validRegion(region);
  if (!regionId) {
    const id = config.regionIdFor(valid);
    const ref = db.doc(`regions/${id}`);
    if (id === RICHMOND.id || (await ref.get()).exists) throw new NotValid("There is already a region with that name and state.");
    await ref.set({ ...valid, sourcesFrom: "database" });
    await logger(db, deps, uid, id)("region added", id, null, valid);
    return { regionId: id };
  }
  const { ref, data } = await editableRegion(db, regionId);
  const before = Object.fromEntries(Object.keys(valid).map((key) => [key, data[key] ?? null]));
  await ref.update(valid);
  if (before.status !== valid.status) {
    const sources = await ref.collection("sources").get();
    for (const source of sources.docs) {
      await deps.placeShows(db, source.id, config.isPublic(valid, { status: source.data().status }));
    }
  }
  await logger(db, deps, uid, regionId)("region changed", regionId, before, valid);
  return { regionId };
}

/** Add a room to a region, or correct one. */
async function saveRoom(db, uid, { regionId, roomKey = "", room }, deps) {
  await roleIn(db, uid, regionId);
  const { ref, region } = await editableRegion(db, regionId);
  const valid = config.validRoom(room);
  config.assertInRegion(valid, region);
  const log = logger(db, deps, uid, regionId);
  if (!roomKey) {
    let key = config.roomKeyFor(regionId, valid);
    for (let n = 2; (await ref.collection("rooms").doc(key).get()).exists; n += 1) {
      if (n > 9) throw new NotValid("There are already rooms with that name. Give this one a different name.");
      key = `${config.roomKeyFor(regionId, valid).slice(0, 77)}-${n}`;
    }
    await ref.collection("rooms").doc(key).set({ ...valid, tmVenueId: null });
    await log("room added", key, null, valid);
    return { roomKey: key };
  }
  const roomRef = ref.collection("rooms").doc(String(roomKey));
  const snap = await roomRef.get();
  if (!snap.exists) throw new Missing();
  const before = Object.fromEntries(Object.keys(valid).map((key) => [key, snap.data()[key] ?? null]));
  await roomRef.update(valid);
  await log("room changed", roomKey, before, valid);
  return { roomKey };
}

const CONFIG_FIELDS = ["label", "kind", "listUrls", "linkPrefix", "roomMap", "defaultRoom"];

/**
 * Add a source on trial, or change one.
 * An operator cannot change a source that is live: it was approved as it stands (A3).
 */
async function saveSource(db, uid, { regionId, sourceId = "", source }, deps) {
  const role = await roleIn(db, uid, regionId);
  const { ref } = await editableRegion(db, regionId);
  const rooms = await ref.collection("rooms").get();
  const valid = config.validSource(source, { roomKeys: rooms.docs.map((r) => r.id), allowOrigins: deps.allowOrigins || [] });
  const log = logger(db, deps, uid, regionId);
  if (!sourceId) {
    let id = config.sourceIdFor(regionId, valid.label);
    for (let n = 2; (await ref.collection("sources").doc(id).get()).exists; n += 1) {
      if (n > 9) throw new NotValid("This site has already been added to this region.");
      id = `${config.sourceIdFor(regionId, valid.label).slice(0, 77)}-${n}`;
    }
    await ref.collection("sources").doc(id).set({ ...valid, status: "trial", managedIn: "database", rooms: [], addedBy: uid, addedAt: deps.toTimestamp(deps.now()) });
    await log("source added on trial", id, null, valid);
    return { sourceId: id, status: "trial" };
  }
  const sourceRef = ref.collection("sources").doc(String(sourceId));
  const snap = await sourceRef.get();
  if (!snap.exists) throw new Missing();
  const stored = snap.data();
  if (!config.GENERAL_KINDS.includes(stored.kind)) throw new NotValid("This site has a reader written specially for it, so it cannot be changed here.");
  if (stored.status === "live" && role !== "owner") throw new Denied("This source is live, so only the owner can change it. You can pause it.");
  const before = Object.fromEntries(CONFIG_FIELDS.map((key) => [key, stored[key] ?? null]));
  await sourceRef.update(valid);
  await log("source changed", sourceId, before, valid);
  return { sourceId, status: stored.status };
}

/**
 * Put a source on trial, make it live, or pause it. Only the owner makes one live (A3).
 * Its stored shows move at once: into the app when it becomes live in a live region, out of
 * it otherwise.
 */
async function setSourceStatus(db, uid, { regionId, sourceId, status }, deps) {
  const role = await roleIn(db, uid, regionId);
  const { ref, region } = await editableRegion(db, regionId);
  if (!config.STATUSES.includes(status)) throw new NotValid("A source is on trial, live or paused.");
  if (status === "live" && role !== "owner") throw new Denied("Only the owner can make a source live.");
  const sourceRef = ref.collection("sources").doc(String(sourceId));
  const snap = await sourceRef.get();
  if (!snap.exists) throw new Missing();
  const before = snap.data().status || "trial";
  if (before === status) return { status, moved: 0 };
  await sourceRef.update({ status });
  const moved = await deps.placeShows(db, sourceId, config.isPublic(region, { status }));
  await logger(db, deps, uid, regionId)(`source ${status === "live" ? "made live" : status === "paused" ? "paused" : "put on trial"}`, sourceId, { status: before }, { status });
  return { status, moved };
}

/** Remove a source, its record of reads, and its shows. */
async function removeSource(db, uid, { regionId, sourceId }, deps) {
  const role = await roleIn(db, uid, regionId);
  const { ref } = await editableRegion(db, regionId);
  const sourceRef = ref.collection("sources").doc(String(sourceId));
  const snap = await sourceRef.get();
  if (!snap.exists) throw new Missing();
  const stored = snap.data();
  if (stored.status === "live" && role !== "owner") throw new Denied("This source is live, so only the owner can remove it. You can pause it.");
  const runs = await sourceRef.collection("runs").get();
  for (let i = 0; i < runs.docs.length; i += 200) {
    const batch = db.batch();
    for (const run of runs.docs.slice(i, i + 200)) batch.delete(run.ref);
    await batch.commit();
  }
  await sourceRef.delete();
  const shows = (await deps.clearShows(db, "venueEvents", sourceId)) + (await deps.clearShows(db, "trialEvents", sourceId));
  const before = Object.fromEntries([...CONFIG_FIELDS, "status"].map((key) => [key, stored[key] ?? null]));
  await logger(db, deps, uid, regionId)("source removed", sourceId, before, null);
  return { removed: true, shows };
}

/**
 * The region and time zone for a "Try it", after checking the caller may try one there.
 * A region still kept in code can be tried against too: trying saves nothing.
 */
async function regionForPreview(db, uid, regionId) {
  await roleIn(db, uid, regionId);
  const snap = await db.doc(`regions/${regionId}`).get();
  if (!snap.exists) throw new Missing();
  return { ...snap.data(), id: regionId };
}

module.exports = { Denied, Missing, NotValid, IN_CODE, roleIn, requireOwner, editableRegion, logger, saveRegion, saveRoom, saveSource, setSourceStatus, removeSource, regionForPreview };
