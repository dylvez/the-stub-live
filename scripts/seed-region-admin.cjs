// Fills the LOCAL EMULATORS with made-up admin data, to try the admin screens by hand:
// three test accounts (an owner, an operator of both regions, a visitor with no role), and two
// regions. Richmond is as the live site has it before its sources are moved: kept in code,
// with reads in every state the Health page can show. Norfolk keeps its sources in the
// database, so they can be added, tried, made live, paused and removed; its one source reads
// the stand-in venue site (npm run fake:services).
//
//   npm run emulators            (in one terminal)
//   node scripts/seed-region-admin.cjs
//   npm run dev:emu              then open http://localhost:5199/admin
//
// It only ever talks to the emulators: the hosts are set here, and "demo-" projects cannot
// reach real Firebase services. The accounts exist only in the Auth emulator.

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8686";
process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";

const { initializeApp } = require("../functions/node_modules/firebase-admin/lib/app/index.js");
const { getFirestore, Timestamp } = require("../functions/node_modules/firebase-admin/lib/firestore/index.js");
const { getAuth } = require("../functions/node_modules/firebase-admin/lib/auth/index.js");
const { recordRun, RICHMOND } = require("../functions/regionRunsLogic.js");
const { ROOMS, SOURCES } = require("../functions/venueSources.js");
const admin = require("../functions/regionAdminLogic.js");

const STAND_IN = "http://127.0.0.1:8787";

const ACCOUNTS = [
  { uid: "seed-owner", email: "owner@example.test", displayName: "Test Owner", admin: { role: "owner", regions: [] } },
  { uid: "seed-operator", email: "operator@example.test", displayName: "Test Operator", admin: { role: "operator", regions: ["richmond-va", "norfolk-va"] } },
  { uid: "seed-visitor", email: "visitor@example.test", displayName: "Test Visitor", admin: null },
];
// Emulator-only. Not a real password for anything.
const PASSWORD = "emulator-only-123";

const HOUR = 3600 * 1000;
const source = (id) => SOURCES.find((s) => s.id === id);
const shows = (counts) => Object.entries(counts).flatMap(([venueKey, n]) => Array.from({ length: n }, () => ({ venueKey })));

async function main() {
  const app = initializeApp({ projectId: "demo-stub-live" });
  const db = getFirestore(app);
  const auth = getAuth(app);
  // Loaded after the app exists: this file starts a default app of its own if there is none.
  const { placeShows, clearShows } = require("../functions/venueEvents.js");
  const now = Date.now();
  const toTimestamp = (d) => Timestamp.fromDate(d);
  const read = (id, hoursAgo, outcome) => recordRun(db, { source: source(id), rooms: ROOMS, outcome, now: new Date(now - hoursAgo * HOUR), toTimestamp });
  const ok = (counts, notes = {}) => ({ records: shows(counts), notes: { pages: 20, unrecognised: 0, failed: 0, ...notes } });

  for (const account of ACCOUNTS) {
    await auth.deleteUser(account.uid).catch(() => undefined);
    await auth.createUser({ uid: account.uid, email: account.email, password: PASSWORD, displayName: account.displayName, emailVerified: true });
    if (account.admin) await db.doc(`admins/${account.uid}`).set(account.admin);
  }

  // One room far below its usual count, as The Camel was.
  for (const h of [62, 50, 38, 26, 14]) await read("broadberry", h, ok({ broadberry: 21, richmondmusichall: 15, camel: 9 }));
  await read("broadberry", 2, ok({ broadberry: 21, richmondmusichall: 15, camel: 1 }));
  // Working.
  for (const h of [38, 26, 14, 2]) await read("ember", h, ok({ ember: 13 }));
  // The last read failed; the earlier shows are kept.
  for (const h of [38, 26, 14]) await read("canalclub", h, ok({ canalclub: 22 }));
  await read("canalclub", 2, { error: "503 for https://thecanalclub.com/" });
  // Read, but pages were not recognised.
  await read("gallery5", 14, ok({ gallery5: 11 }));
  await read("gallery5", 2, ok({ gallery5: 4 }, { unrecognised: 7 }));
  // Not read for days.
  await read("reveler", 80, ok({ reveler: 32 }));

  // A second region whose sources are kept in the database. Everything in it is made through
  // the same functions the admin screens call, so the log has lines to show.
  const { id: _richmondId, ...richmondFields } = RICHMOND;
  await db.doc("regions/norfolk-va").set({ ...richmondFields, name: "Norfolk", lat: 36.8508, lng: -76.2859, radiusMiles: 40, status: "live", sourcesFrom: "database" });
  const deps = { now: () => new Date(), toTimestamp, placeShows, clearShows, allowOrigins: [STAND_IN] };
  const { roomKey: hall } = await admin.saveRoom(db, "seed-owner", { regionId: "norfolk-va", room: { name: "The Stand-In Hall", address: "1 Made-Up St", city: "Norfolk", state: "VA", lat: 36.8497, lng: -76.2893 } }, deps);
  const { roomKey: back } = await admin.saveRoom(db, "seed-owner", { regionId: "norfolk-va", room: { name: "The Back Room", address: "1 Made-Up St (rear)", city: "Norfolk", state: "VA", lat: 36.8498, lng: -76.2895 } }, deps);
  await admin.saveSource(db, "seed-operator", {
    regionId: "norfolk-va",
    source: { kind: "jsonld-list", listUrls: [`${STAND_IN}/venue-list/`], roomMap: { "the stand-in hall": hall, "the back room": back }, defaultRoom: hall },
  }, deps);

  // One show in the app for The Stand-In Hall, so a picture set for that room can be seen on
  // the home page and on the room's own page (/venue/vv-venue-<its key>).
  const soon = new Date(now + 5 * 24 * HOUR);
  await db.doc(`venueEvents/${hall}-seeded-show`).set({
    regionId: "norfolk-va", sourceId: "seeded", sourceLabel: "127.0.0.1", venueKey: hall, venueName: "The Stand-In Hall",
    address: "1 Made-Up St", city: "Norfolk", state: "VA", lat: 36.8497, lng: -76.2893, tmVenueId: null,
    title: "The Made-Up Band", subtitle: "", headliner: "The Made-Up Band", support: [], actKeys: ["madeupband"], tmAttractionIds: [],
    start: toTimestamp(soon), day: soon.toISOString().slice(0, 10), time: "20:00", setTimes: [], pageUrl: `${STAND_IN}/venue-list/`,
    ticketUrl: `${STAND_IN}/venue-list/`, image: null, priceMin: null, priceMax: null, soldOut: false, status: "scheduled", genre: "", description: "",
    venueImage: null, venueImageCredit: null, readAt: toTimestamp(new Date(now)),
  });

  console.log("Seeded the emulators. Sign in on the emulator build with one of:");
  for (const account of ACCOUNTS) console.log(`  ${account.email}  (${account.admin ? account.admin.role : "no role"})`);
  console.log("The password is in this script.");
  console.log("Norfolk's source reads the stand-in venue site. To read it: node scripts/read-venues-emu.cjs");
  await app.delete();
}

main().catch((err) => { console.error(err); process.exit(1); });
