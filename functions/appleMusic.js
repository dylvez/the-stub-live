// Apple Music for playlists: two callables, both for signed-in users only.
//
//   appleDeveloperToken  hands the page a short-lived MusicKit token, so the person can sign in
//                        to Apple Music in Apple's own window and create a playlist themself.
//   appleMatch           finds setlist songs in Apple's catalog. Each answer is cached in
//                        appleSongs/{id}, so a song is looked up once for everyone.
//
// Setup (once, by the project owner):
//   firebase functions:secrets:set APPLE_MUSIC_PRIVATE_KEY --data-file AuthKey_XXXXXXXXXX.p8
//   and two lines in functions/.env.<project id>:
//     APPLE_TEAM_ID=XXXXXXXXXX
//     APPLE_KEY_ID=XXXXXXXXXX
// The two functions are only loaded (functions/index.js) when APPLE_TEAM_ID is set, so they join
// a deploy once that file exists.
// The private key never leaves the server. The token it signs is meant for the browser, and
// the two ids can be read from any token, so they are settings, not secrets.
// Until all three are in place both functions answer "Apple Music is not set up".

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const logic = require("./appleMusicLogic");
const { APP_CHECK, noteAppCheck } = require("./shared");

if (!getApps().length) {
  initializeApp();
}

const applePrivateKey = defineSecret("APPLE_MUSIC_PRIVATE_KEY");
const appleTeamId = defineString("APPLE_TEAM_ID", { default: "", description: "Apple Developer Team ID (10 characters)" });
const appleKeyId = defineString("APPLE_KEY_ID", { default: "", description: "MusicKit key ID (10 characters)" });

const REGION = "us-east1";
const API = "https://api.music.apple.com/v1";
/** Songs one person may have looked up fresh (not from the cache) in a day. */
const DAILY_LOOKUPS = 1500;
const NOT_SET_UP = "Apple Music is not set up for this app yet.";

/** Apple's API, or a stand-in when running on the local emulator. Never changed in production. */
function apiBase() {
  if (process.env.FUNCTIONS_EMULATOR === "true" && process.env.APPLE_MUSIC_API_BASE) {
    return process.env.APPLE_MUSIC_API_BASE;
  }
  return API;
}

let cached = { token: "", exp: 0 };

/** The current developer token, made fresh when the old one has under an hour left. */
function developerToken() {
  const now = Math.floor(Date.now() / 1000);
  if (cached.token && cached.exp - now > 3600) return cached;
  let privateKey = "";
  try {
    privateKey = applePrivateKey.value();
  } catch {
    privateKey = "";
  }
  try {
    cached = logic.mintToken({ teamId: appleTeamId.value().trim(), keyId: appleKeyId.value().trim(), privateKey, now });
  } catch {
    throw new HttpsError("failed-precondition", NOT_SET_UP);
  }
  return cached;
}

function requireUser(request) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError("unauthenticated", "Sign in to use Apple Music.");
  }
  return request.auth.uid;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One page of catalog songs for a search term. Waits and retries when Apple is busy. */
async function searchCatalog(storefront, term) {
  const url = new URL(`${apiBase()}/catalog/${storefront}/search`);
  url.searchParams.set("term", term.slice(0, 200));
  url.searchParams.set("types", "songs");
  url.searchParams.set("limit", "25");
  for (let attempt = 0; attempt < 4; attempt++) {
    let response;
    try {
      response = await fetch(url, { headers: { Authorization: `Bearer ${developerToken().token}` }, signal: AbortSignal.timeout(15000) });
    } catch {
      await sleep(500 * (attempt + 1));
      continue;
    }
    if (response.status === 429 || response.status >= 500) {
      const wait = Math.min(Number(response.headers.get("Retry-After")) || 1, 5);
      await sleep(wait * 1000 * (attempt + 1));
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      cached = { token: "", exp: 0 };
      console.error("Apple Music refused the developer token", response.status);
      throw new HttpsError("failed-precondition", "Apple Music turned down this app's key.");
    }
    if (!response.ok) {
      console.error("Apple Music search failed", response.status);
      throw new HttpsError("unavailable", "Apple Music search is not working right now.");
    }
    const body = await response.json();
    return (body && body.results && body.results.songs && body.results.songs.data) || [];
  }
  throw new HttpsError("unavailable", "Apple Music is not answering right now. Try again in a minute.");
}

/** Count fresh lookups against the person's daily allowance. Throws when it would go over. */
async function spendLookups(db, uid, count) {
  if (count === 0) return;
  const ref = db.collection("appleUsage").doc(uid);
  const day = new Date().toISOString().slice(0, 10);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const used = snap.exists && snap.get("day") === day ? snap.get("lookups") || 0 : 0;
    if (used + count > DAILY_LOOKUPS) {
      throw new HttpsError("resource-exhausted", "That is a lot of songs for one day. Try again tomorrow.");
    }
    tx.set(ref, { day, lookups: used + count });
  });
}

exports.appleDeveloperToken = onCall({ ...APP_CHECK, region: REGION, secrets: [applePrivateKey] }, (request) => {
  noteAppCheck(request, "appleDeveloperToken");
  requireUser(request);
  const { token, exp } = developerToken();
  return { token, expiresAt: exp * 1000 };
});

exports.appleMatch = onCall({ ...APP_CHECK, region: REGION, secrets: [applePrivateKey], timeoutSeconds: 120 }, async (request) => {
  noteAppCheck(request, "appleMatch");
  const uid = requireUser(request);
  const data = request.data || {};
  if (!Array.isArray(data.tracks) || data.tracks.length === 0) {
    throw new HttpsError("invalid-argument", "Send a list of songs to look up.");
  }
  if (data.tracks.length > logic.MAX_TRACKS) {
    throw new HttpsError("invalid-argument", `Send at most ${logic.MAX_TRACKS} songs at a time.`);
  }
  const storefront = typeof data.storefront === "string" && /^[a-z]{2}$/.test(data.storefront) ? data.storefront : "us";
  const tracks = data.tracks.map(logic.cleanTrack);

  // Fail early, before anything is counted, if the app has no key.
  developerToken();

  const db = getFirestore();
  const now = Date.now();
  const refs = tracks.map((track) => (track ? db.collection("appleSongs").doc(logic.cacheId(logic.cacheKey(storefront, track))) : null));
  const wanted = refs.filter(Boolean);
  const snaps = wanted.length > 0 ? await db.getAll(...wanted) : [];
  const cache = new Map(snaps.map((snap) => [snap.id, snap.exists ? snap.data() : null]));

  // The same song may be in the list more than once: look each one up a single time.
  const todo = new Map();
  tracks.forEach((track, i) => {
    if (track && !logic.cacheIsFresh(cache.get(refs[i].id), now) && !todo.has(refs[i].id)) todo.set(refs[i].id, { track, ref: refs[i] });
  });
  await spendLookups(db, uid, todo.size);

  const fresh = await logic.mapLimit(Array.from(todo.values()), 3, async ({ track, ref }) => {
    const song = await logic.matchOne(track, (term) => searchCatalog(storefront, term));
    return { ref, entry: { song, at: now, key: logic.cacheKey(storefront, track) } };
  });
  if (fresh.length > 0) {
    const batch = db.batch();
    for (const { ref, entry } of fresh) {
      batch.set(ref, entry);
      cache.set(ref.id, entry);
    }
    await batch.commit();
  }

  return {
    matches: tracks.map((track, i) => {
      const entry = track ? cache.get(refs[i].id) : null;
      return (entry && entry.song) || null;
    }),
  };
});
