// Fixing one listing from the admin (docs/superpowers/specs/2026-12-06-region-admin-design.md,
// section 2.5, phase R3): hide a show, or mark it sold out or cancelled, when its source does
// not say so.
//
//   eventFixes/{eventId}   keyed by the app's id for the show: vv-… for a show read from a
//                          venue's own website, tm-… for one of Ticketmaster's
//
// The app applies fixes itself, as it shows a list (src/services/api/listingFixes.ts), because
// Ticketmaster's shows are fetched by each visitor's browser and never stored. So a fix is
// public: it holds what the app needs, the reason, and a few facts of the show so the admin
// can list it, and never who made it; that is in the admin log. It lapses a day and a half
// after the show starts.
//
// Ticketmaster's listings are never reworded (decision A6): a fix only hides or flags them.
//
// Tests: tests/unit/listing-fix.test.ts and tests/rules/listing-fix.test.ts.

const { cleanText } = require("./shared");
const admin = require("./regionAdminLogic");
const { NotValid, Missing } = admin;
const { milesBetween } = require("./regionConfigLogic");

const MAX_REASON = 200;
const LAPSE_MS = 36 * 3600 * 1000;

/** The reasons the admin offers for hiding a show. Anything else is typed. */
const HIDE_REASONS = ["A duplicate of another listing", "A private event", "Not a show", "Not in this region"];

/** An event id the admin can fix: a venue site's (vv-) or Ticketmaster's (tm-). */
function eventKind(eventId) {
  if (typeof eventId !== "string" || eventId.length > 200) return null;
  if (/^vv-[a-z0-9][a-z0-9.-]{0,180}$/.test(eventId)) return "venue-site";
  if (/^tm-[A-Za-z0-9_-]{1,64}$/.test(eventId)) return "ticketmaster";
  return null;
}

/** What was asked for, checked. At least one of hidden, sold out, cancelled; a reason to hide. */
function validFix(input) {
  const data = input && typeof input === "object" ? input : {};
  const fix = { hidden: data.hidden === true, soldOut: data.soldOut === true, cancelled: data.cancelled === true };
  if (!fix.hidden && !fix.soldOut && !fix.cancelled) throw new NotValid("Choose what to do: hide the show, or mark it sold out or cancelled.");
  const reason = cleanText(data.reason, MAX_REASON);
  if (fix.hidden && !reason) throw new NotValid("Say why the show is hidden, for example that it is a duplicate.");
  return { ...fix, reason };
}

/** Whether a place is inside a region's circle. */
function inRegion(region, lat, lng) {
  if (![lat, lng].every((n) => typeof n === "number" && Number.isFinite(n))) return false;
  if (![region.lat, region.lng, region.radiusMiles].every((n) => typeof n === "number" && Number.isFinite(n))) return false;
  return milesBetween(region.lat, region.lng, lat, lng) <= region.radiusMiles;
}

/** The facts kept with a fix, from a show the reader stored. */
function showOfStored(data) {
  const start = data.start && typeof data.start.toDate === "function" ? data.start.toDate() : new Date(data.start);
  return { title: cleanText(data.title, 160), venueName: cleanText(data.venueName, 120), start };
}

/** The facts kept with a fix, and where the show is, from Ticketmaster's record of it. */
function showOfTicketmaster(tm) {
  if (!tm || typeof tm !== "object" || typeof tm.name !== "string") return null;
  const venue = tm._embedded && Array.isArray(tm._embedded.venues) ? tm._embedded.venues[0] : null;
  const when = tm.dates && tm.dates.start ? (tm.dates.start.dateTime || (tm.dates.start.localDate ? `${tm.dates.start.localDate}T20:00:00Z` : null)) : null;
  const start = when ? new Date(when) : null;
  if (!venue || !venue.location || !start || Number.isNaN(start.getTime())) return null;
  return {
    show: { title: cleanText(tm.name, 160), venueName: cleanText(venue.name, 120), start },
    lat: Number(venue.location.latitude),
    lng: Number(venue.location.longitude),
  };
}

/**
 * The show an event id names, and whether it is in the region. Throws Missing when the show
 * cannot be found, NotValid when it is somewhere else.
 *   lookUpTicketmaster(tmId): Ticketmaster's record of one show, or null.
 */
async function showInRegion(db, region, eventId, lookUpTicketmaster) {
  const kind = eventKind(eventId);
  if (!kind) throw new NotValid("Only shows read from venues' websites, and Ticketmaster's, can be fixed here.");
  if (kind === "venue-site") {
    const snap = await db.doc(`venueEvents/${eventId.slice(3)}`).get();
    if (!snap.exists) throw new Missing("That show is not listed. It may be over, or no longer on the venue's website.");
    const data = snap.data();
    if (data.regionId && data.regionId !== region.id) throw new NotValid("That show belongs to another region.");
    if (!data.regionId && !inRegion(region, data.lat, data.lng)) throw new NotValid("That show belongs to another region.");
    return showOfStored(data);
  }
  let found = null;
  try {
    found = showOfTicketmaster(await lookUpTicketmaster(eventId.slice(3)));
  } catch {
    throw new NotValid("Ticketmaster did not answer. Try again in a minute.");
  }
  if (!found) throw new Missing("Ticketmaster has no such show.");
  if (!inRegion(region, found.lat, found.lng)) throw new NotValid(`That show is not in ${region.name || "this region"}.`);
  return found.show;
}

const loggable = (fix) => (fix ? { hidden: !!fix.hidden, soldOut: !!fix.soldOut, cancelled: !!fix.cancelled, reason: fix.reason || "" } : null);

/**
 * Hide a show, or mark it sold out or cancelled, or change a fix already made. Any admin of the
 * region may (decision A6). `deps` is { now, toTimestamp, lookUpTicketmaster }.
 */
async function setListingFix(db, uid, { regionId, eventId, fix }, deps) {
  await admin.roleIn(db, uid, regionId);
  const regionSnap = await db.doc(`regions/${regionId}`).get();
  if (!regionSnap.exists) throw new Missing();
  const region = { ...regionSnap.data(), id: regionId };
  const valid = validFix(fix);
  const show = await showInRegion(db, region, eventId, deps.lookUpTicketmaster);
  const ref = db.doc(`eventFixes/${eventId}`);
  const before = await ref.get();
  const now = deps.now();
  const record = {
    regionId,
    hidden: valid.hidden,
    soldOut: valid.soldOut,
    cancelled: valid.cancelled,
    reason: valid.reason,
    show: { title: show.title, venueName: show.venueName, start: deps.toTimestamp(show.start) },
    at: deps.toTimestamp(now),
    until: deps.toTimestamp(new Date(Math.max(show.start.getTime(), now.getTime()) + LAPSE_MS)),
  };
  await ref.set(record);
  const action = valid.hidden ? "show hidden" : valid.cancelled ? "show marked cancelled" : "show marked sold out";
  await admin.logger(db, deps, uid, regionId)(before.exists ? "listing fix changed" : action, eventId, before.exists ? loggable(before.data()) : null, loggable(record));
  return { eventId, until: record.until };
}

/** Undo a fix: the show is listed as its source has it again. */
async function removeListingFix(db, uid, { regionId, eventId }, deps) {
  await admin.roleIn(db, uid, regionId);
  if (!eventKind(eventId)) throw new Missing();
  const ref = db.doc(`eventFixes/${eventId}`);
  const snap = await ref.get();
  if (!snap.exists) return { removed: false };
  if (snap.data().regionId !== regionId) throw new Missing();
  await ref.delete();
  await admin.logger(db, deps, uid, regionId)("listing fix undone", eventId, loggable(snap.data()), null);
  return { removed: true };
}

module.exports = { HIDE_REASONS, LAPSE_MS, eventKind, validFix, inRegion, showOfTicketmaster, showInRegion, setListingFix, removeListingFix };
