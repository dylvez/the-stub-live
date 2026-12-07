// A record of each time the venue reader reads a source, kept so the admin's Health page can
// show whether every venue's site is still being read (docs/superpowers/specs/
// 2026-12-06-region-admin-design.md, phase R1).
//
// Stored under the region:
//   regions/{regionId}                              the region itself
//   regions/{regionId}/sources/{sourceId}           what the source is, and its latest run
//   regions/{regionId}/sources/{sourceId}/runs/{id} one per read, the newest KEEP_RUNS kept
//
// A region whose sources still live in code (venueSources.js) has them mirrored here, marked
// `managedIn: "code"`, so the admin has something to show. A region whose sources are kept in
// the database already has those records; for it, only the run and `lastRun` are written.

/** The one region the code knows, until regions are kept in the database (R2). */
const RICHMOND = {
  id: "richmond-va",
  name: "Richmond",
  state: "VA",
  lat: 37.5407,
  lng: -77.436,
  radiusMiles: 50,
  timeZone: "America/New_York",
  status: "live",
};

/** Runs kept per source. At two reads a day this is about two weeks. */
const KEEP_RUNS = 30;

const MAX_ERROR = 300;

/**
 * The rooms a source lists, as { key, name }, in a steady order. A room that is only the
 * catch-all for shows naming no room, on a source that matches its rooms by name, is marked
 * `fallback`: it is normal for it to have no shows.
 */
function roomsOf(source, rooms) {
  const named = new Set(Object.values(source.rooms || {}));
  const keys = new Set(named);
  if (source.defaultRoom) keys.add(source.defaultRoom);
  return [...keys].sort().map((key) => {
    const room = { key, name: (rooms[key] && rooms[key].name) || key };
    if (named.size > 0 && !named.has(key)) room.fallback = true;
    return room;
  });
}

/**
 * What one read came to, as stored.
 *   outcome: { records, notes } from a read that worked, or { error } from one that did not.
 * A room the source lists but which had no shows is counted as 0, so an empty room shows up.
 */
function runRecord(source, rooms, outcome, now) {
  if (outcome.error) {
    return { readAt: now, ok: false, shows: 0, pages: 0, unrecognised: 0, failed: 0, byRoom: {}, error: String(outcome.error).slice(0, MAX_ERROR) };
  }
  const byRoom = Object.fromEntries(roomsOf(source, rooms).map((room) => [room.key, 0]));
  for (const rec of outcome.records || []) {
    if (rec && rec.venueKey) byRoom[rec.venueKey] = (byRoom[rec.venueKey] || 0) + 1;
  }
  const notes = outcome.notes || {};
  return {
    readAt: now,
    ok: true,
    shows: (outcome.records || []).length,
    pages: notes.pages || 0,
    unrecognised: notes.unrecognised || 0,
    failed: notes.failed || 0,
    byRoom,
  };
}

/** A run's document id: its time, so ids sort oldest to newest. */
const runId = (now) => now.toISOString().replace(/[:.]/g, "-");

/**
 * Store one read's outcome: the region and the source (so they exist), the run, and the
 * source's `lastRun`. Then drop runs beyond the newest KEEP_RUNS.
 *   toTimestamp: turns a Date into the database's own timestamp.
 */
async function recordRun(db, { region = RICHMOND, source, rooms, outcome, now, toTimestamp, keep = KEEP_RUNS, fromCode = true }) {
  const run = runRecord(source, rooms, outcome, now);
  const stored = { ...run, readAt: toTimestamp(run.readAt) };
  const regionRef = db.doc(`regions/${region.id}`);
  const sourceRef = regionRef.collection("sources").doc(source.id);
  const { id, ...regionFields } = region;

  const batch = db.batch();
  if (fromCode) {
    batch.set(regionRef, regionFields, { merge: true });
    batch.set(sourceRef, {
      label: source.label,
      kind: source.kind,
      listUrls: source.listUrls || [],
      rooms: roomsOf(source, rooms),
      managedIn: "code",
      lastRun: stored,
    }, { merge: true });
  } else {
    // The source is the admin's record. If it was removed while it was being read, this
    // fails, and nothing is written for it.
    batch.update(sourceRef, { rooms: roomsOf(source, rooms), lastRun: stored });
  }
  batch.set(sourceRef.collection("runs").doc(runId(now)), stored);
  await batch.commit();

  const old = await sourceRef.collection("runs").orderBy("readAt", "desc").offset(keep).get();
  if (!old.empty) {
    const trim = db.batch();
    for (const doc of old.docs) trim.delete(doc.ref);
    await trim.commit();
  }
  return run;
}

module.exports = { RICHMOND, KEEP_RUNS, roomsOf, runRecord, runId, recordRun };
