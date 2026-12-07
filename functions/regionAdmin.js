// The admin's actions, as functions the app calls. Each is thin: it finds out who is asking,
// hands the work to regionAdminLogic.js, and turns its three kinds of refusal into replies.
// Nothing in the admin changes data any other way (the database rules allow no writes).

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getApps, initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { requireUser, spend, APP_CHECK, noteAppCheck } = require("./shared");
const logic = require("./regionAdminLogic");
const { previewSource } = require("./sourcePreviewLogic");
const pictures = require("./roomPictureLogic");
const fixes = require("./listingFixLogic");
const { ticketmasterKey, base, secretValue } = require("./services");
const { publicHttpsUrl, guardedFetch, testOrigins, AddressRefused } = require("./urlGuard");
const { politeFetcher, placeShows, clearShows } = require("./venueEvents");
const reader = require("./venueReader");

if (getApps().length === 0) initializeApp();

/** "Try it" reads a day, per admin. */
const DAILY_TRIES = 30;

const BASE = { region: "us-east1", memory: "256MiB", maxInstances: 3 };

const deps = () => ({
  now: () => new Date(),
  toTimestamp: (date) => Timestamp.fromDate(date),
  placeShows,
  clearShows,
  allowOrigins: testOrigins(),
});

/** Run one action for the signed-in caller, turning the logic's refusals into the replies the app shows. */
async function run(name, request, work) {
  const uid = requireUser(request, "use the admin");
  try {
    return await work(getFirestore(), uid, request.data ?? {});
  } catch (err) {
    if (err instanceof logic.NotValid) throw new HttpsError("invalid-argument", err.message);
    if (err instanceof logic.Denied) throw new HttpsError("permission-denied", err.message);
    // Someone who is not an admin of this region is told nothing about whether it exists.
    if (err instanceof logic.Missing) throw new HttpsError("not-found", "That could not be found.");
    if (err instanceof HttpsError) throw err;
    console.error(`${name} failed:`, err.message);
    throw new HttpsError("internal", "That did not work. Nothing was changed. Try again in a minute.");
  }
}

exports.saveRegion = onCall({ ...APP_CHECK, ...BASE, timeoutSeconds: 120 }, async (request) => {
  noteAppCheck(request, "saveRegion");
  return run("saveRegion", request, (db, uid, data) => logic.saveRegion(db, uid, data, deps()));
});

exports.saveRoom = onCall({ ...APP_CHECK, ...BASE }, async (request) => {
  noteAppCheck(request, "saveRoom");
  return run("saveRoom", request, (db, uid, data) => logic.saveRoom(db, uid, data, deps()));
});

exports.saveSource = onCall({ ...APP_CHECK, ...BASE }, async (request) => {
  noteAppCheck(request, "saveSource");
  return run("saveSource", request, (db, uid, data) => logic.saveSource(db, uid, data, deps()));
});

exports.setSourceStatus = onCall({ ...APP_CHECK, ...BASE, timeoutSeconds: 120 }, async (request) => {
  noteAppCheck(request, "setSourceStatus");
  return run("setSourceStatus", request, (db, uid, data) => logic.setSourceStatus(db, uid, data, deps()));
});

exports.removeSource = onCall({ ...APP_CHECK, ...BASE, timeoutSeconds: 120 }, async (request) => {
  noteAppCheck(request, "removeSource");
  return run("removeSource", request, (db, uid, data) => logic.removeSource(db, uid, data, deps()));
});

// A room's picture. The file arrives here, in the call itself, already shrunk by the browser.
exports.setRoomPicture = onCall({ ...APP_CHECK, ...BASE, memory: "512MiB", timeoutSeconds: 120 }, async (request) => {
  noteAppCheck(request, "setRoomPicture");
  return run("setRoomPicture", request, (db, uid, data) => pictures.setRoomPicture({ db, bucket: getStorage().bucket() }, uid, data, deps()));
});

exports.removeRoomPicture = onCall({ ...APP_CHECK, ...BASE, timeoutSeconds: 120 }, async (request) => {
  noteAppCheck(request, "removeRoomPicture");
  return run("removeRoomPicture", request, (db, uid, data) => pictures.removeRoomPicture({ db, bucket: getStorage().bucket() }, uid, data, deps()));
});

/** Ticketmaster's record of one show, or null when it has none. Throws when it does not answer. */
async function lookUpTicketmaster(tmId) {
  const key = secretValue(ticketmasterKey);
  if (!key) throw new Error("TICKETMASTER_API_KEY is not set");
  const url = new URL(`${base("TICKETMASTER_API_BASE")}/discovery/v2/events/${encodeURIComponent(tmId)}.json`);
  url.searchParams.set("apikey", key);
  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Ticketmaster answered ${res.status}`);
  return res.json();
}

// Fixing one listing: hide a show, or mark it sold out or cancelled.
exports.setListingFix = onCall({ ...APP_CHECK, ...BASE, secrets: [ticketmasterKey] }, async (request) => {
  noteAppCheck(request, "setListingFix");
  return run("setListingFix", request, (db, uid, data) => fixes.setListingFix(db, uid, data, { ...deps(), lookUpTicketmaster }));
});

exports.removeListingFix = onCall({ ...APP_CHECK, ...BASE }, async (request) => {
  noteAppCheck(request, "removeListingFix");
  return run("removeListingFix", request, (db, uid, data) => fixes.removeListingFix(db, uid, data, deps()));
});

/** Why a page could not be read, in words for the admin. Never the site's own error text. */
function readProblem(err) {
  if (err instanceof AddressRefused) return err.message;
  const message = String((err && err.message) || "");
  if (/robots\.txt disallows/.test(message)) return "The site's robots.txt does not allow that page to be read, so the reader will not read it.";
  const status = /^(\d{3}) for /.exec(message);
  if (status) return `The site answered with an error (${status[1]}). Check the address.`;
  if (/too large/.test(message)) return "That page is too large to read.";
  if (/timeout|aborted/i.test(message)) return "The site took too long to answer.";
  return "The page could not be read. Check the address and try again.";
}

/**
 * "Try it": read one address once and say what the reader made of it. Saves nothing.
 * Replies { problem } when the page could not be read, otherwise what was found.
 */
exports.previewSource = onCall({ ...APP_CHECK, ...BASE, timeoutSeconds: 90 }, async (request) => {
  noteAppCheck(request, "previewSource");
  return run("previewSource", request, tryAddress);
});

async function tryAddress(db, uid, data) {
  const region = await logic.regionForPreview(db, uid, data.regionId);
  const allowOrigins = testOrigins();
  let url;
  let linkPrefix = "";
  try {
    url = publicHttpsUrl(data.url, { allowOrigins }).toString();
    if (typeof data.linkPrefix === "string" && data.linkPrefix.trim()) {
      linkPrefix = data.linkPrefix.trim();
      if (!reader.parseLinkPrefix(linkPrefix, { allowOrigins })) {
        return { problem: "The start of a show page's address should look like https://venue.com/event/ with a folder name and a slash at the end." };
      }
      publicHttpsUrl(linkPrefix, { allowOrigins });
    }
  } catch (err) {
    if (err instanceof AddressRefused) return { problem: err.message };
    throw err;
  }
  await spend(db, uid, "sourceTries", DAILY_TRIES);
  const { get } = politeFetcher(guardedFetch(fetch, { allowOrigins }));
  try {
    return await previewSource({ url, linkPrefix, get, timeZone: reader.isTimeZone(region.timeZone) ? region.timeZone : undefined, allowOrigins });
  } catch (err) {
    console.warn("previewSource: not read:", String(err && err.message).slice(0, 200));
    return { problem: readProblem(err) };
  }
}

exports.readProblem = readProblem;
