// Moves Richmond's venue sites from the list in the code to the database, so they can be
// changed in the admin. Run once, on the owner's say (region admin spec, decision A10).
//
//   node scripts/move-richmond-sources.cjs --emulator                    what would change, locally
//   node scripts/move-richmond-sources.cjs --emulator --write            do it, locally
//   node scripts/move-richmond-sources.cjs --project the-stub-live          what would change, live
//   node scripts/move-richmond-sources.cjs --project the-stub-live --write  do it, live
//   node scripts/move-richmond-sources.cjs --project the-stub-live --back --write   undo it
//
// Without --write nothing is changed. It writes: Richmond's seven rooms; its five sources (the
// records the reader already keeps, now holding how to read each site, marked live); the
// region's id on Richmond's stored shows; and last, the switch that makes the reader use the
// database for Richmond. --back turns that switch off again: the reader goes back to the list
// in code at its next run, and the rooms and sources stay where they are, unused.
//
// The list in code is not removed. It stays as the fallback until a full day of reads from
// the database matches what the code gave.

const { parseArgs } = require("node:util");

const { values: args } = parseArgs({
  options: { emulator: { type: "boolean" }, project: { type: "string" }, write: { type: "boolean" }, back: { type: "boolean" } },
});
// Exactly one of the two, and the project by name: never whatever project this machine
// happens to have as its default.
if (Boolean(args.emulator) === Boolean(args.project)) {
  console.error("Say where: --emulator, or --project <id>. Not both, and not neither.");
  process.exit(1);
}
if (args.project && args.project !== "the-stub-live") {
  console.error(`This script is for the project "the-stub-live", not "${args.project}".`);
  process.exit(1);
}
if (args.emulator) process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8686";

const { initializeApp, applicationDefault } = require("../functions/node_modules/firebase-admin/lib/app/index.js");
const { getFirestore, FieldValue } = require("../functions/node_modules/firebase-admin/lib/firestore/index.js");
const { richmondMove } = require("../functions/richmondMoveLogic.js");

async function main() {
  const app = args.emulator ? initializeApp({ projectId: "demo-stub-live" }) : initializeApp({ credential: applicationDefault(), projectId: args.project });
  const db = getFirestore(app);
  const plan = richmondMove();
  const regionRef = db.doc(`regions/${plan.regionId}`);
  const where = args.emulator ? "the local emulator" : `the live project ${args.project}`;
  const before = (await regionRef.get()).data() || null;
  console.log(`${args.write ? "Changing" : "Dry run on"} ${where}. Richmond's sources are now read from: ${before && before.sourcesFrom === "database" ? "the database" : "the code"}.`);

  if (args.back) {
    console.log("Back: the reader would use the list in code again from its next run.");
    if (args.write) {
      await regionRef.update({ sourcesFrom: FieldValue.delete() });
      for (const id of Object.keys(plan.sources)) await regionRef.collection("sources").doc(id).update({ managedIn: "code" });
      console.log("Done.");
    }
    await app.delete();
    return;
  }

  const shows = await db.collection("venueEvents").get();
  const ids = new Set(Object.keys(plan.sources));
  const unstamped = shows.docs.filter((d) => ids.has(d.data().sourceId) && d.data().regionId !== plan.regionId);
  console.log(`Rooms to write: ${Object.keys(plan.rooms).join(", ")}`);
  for (const [id, source] of Object.entries(plan.sources)) {
    console.log(`Source ${id}: ${source.kind}, ${source.listUrls.length} calendar page(s)${source.linkPrefix ? `, show pages under ${source.linkPrefix}` : ""}`);
  }
  console.log(`Stored shows to mark as Richmond's: ${unstamped.length} of ${shows.size}`);

  if (!args.write) {
    console.log("Nothing was changed. Add --write to do it.");
    await app.delete();
    return;
  }

  for (const [key, room] of Object.entries(plan.rooms)) await regionRef.collection("rooms").doc(key).set(room);
  for (const [id, source] of Object.entries(plan.sources)) await regionRef.collection("sources").doc(id).set(source, { merge: true });
  for (let i = 0; i < unstamped.length; i += 200) {
    const batch = db.batch();
    for (const doc of unstamped.slice(i, i + 200)) batch.update(doc.ref, { regionId: plan.regionId });
    await batch.commit();
  }
  // Last, so the reader never sees the switch before the records it points at.
  await regionRef.set(plan.region, { merge: true });
  console.log("Done. The reader uses the database for Richmond from its next run. Compare the Health page after two reads.");
  await app.delete();
}

main().catch((err) => { console.error(err.message); process.exit(1); });
