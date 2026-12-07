// Runs the venue reader once against the LOCAL EMULATORS, for trying the admin by hand: after
// adding a source in the emulator build, run this, then look at "See its shows" and Health.
//
//   npm run fake:services     (the stand-in venue site, port 8787)
//   npm run emulators
//   node scripts/read-venues-emu.cjs
//
// It can only reach the stand-in site: any other address is refused before it is fetched, and
// Richmond's real sites (the list in code) are never read here.

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8686";

const STAND_IN = "http://127.0.0.1:8787";
const { initializeApp } = require("../functions/node_modules/firebase-admin/lib/app/index.js");
const { getFirestore } = require("../functions/node_modules/firebase-admin/lib/firestore/index.js");
const { loadConfig } = require("../functions/regionConfigLogic.js");

async function main() {
  const app = initializeApp({ projectId: "demo-stub-live" });
  const db = getFirestore(app);
  const { refreshVenueEventsNow } = require("../functions/venueEvents.js");
  const config = (await loadConfig(db)).filter((entry) => !entry.fromCode);
  const fetchImpl = async (url, init) => {
    if (!String(url).startsWith(`${STAND_IN}/`)) throw new Error(`not the stand-in site: ${url}`);
    return fetch(url, init);
  };
  const summary = await refreshVenueEventsNow({ db, fetchImpl, config, pauseMs: 100, allowOrigins: [STAND_IN] });
  console.log(Object.keys(summary).length ? "Read." : "There was nothing to read: no region in the emulator keeps sources in the database.");
  await app.delete();
}

main().catch((err) => { console.error(err.message); process.exit(1); });
