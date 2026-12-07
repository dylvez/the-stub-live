// Regions, their rooms and their venue sources, kept in the database so a venue's website can
// be added without changing code (docs/superpowers/specs/2026-12-06-region-admin-design.md,
// phase R2).
//
//   regions/{regionId}                     name, state, centre, radius, time zone, draft or live
//   regions/{regionId}/rooms/{roomKey}     one venue room: name, address, position
//   regions/{regionId}/sources/{sourceId}  one venue website: how to read it, and its status
//
// A region reads its sources from here once `sourcesFrom` is "database". Until Richmond is
// moved over (scripts/move-richmond-sources.cjs, run once on the owner's say), its sources are
// the list in venueSources.js, and that list stays as the fallback if the database cannot be
// read.
//
// This file checks what an admin sends before it is stored, and loads what the reader needs.
// Tests: tests/unit/region-config.test.ts.

const reader = require("./venueReader");
const { publicHttpsUrl, AddressRefused } = require("./urlGuard");
const { ROOMS, SOURCES } = require("./venueSources");
const { RICHMOND } = require("./regionRunsLogic");

/** The readers an admin can choose. "reveler" exists only for the source that was moved from code. */
const GENERAL_KINDS = ["jsonld-pages", "jsonld-list", "squarespace", "event-data"];
/** The kinds that read one page per show, found under an address prefix. */
const PAGE_KINDS = ["jsonld-pages", "event-data"];
const KNOWN_KINDS = [...GENERAL_KINDS, "reveler"];
const STATUSES = ["trial", "live", "paused"];

const MAX_LIST_URLS = 4;
const MAX_ROOM_NAMES = 12;

/** A refusal with words an admin can act on. The functions pass `message` straight back. */
class NotValid extends Error {
  constructor(message) {
    super(message);
    this.name = "NotValid";
  }
}

const text = (value, max) => reader.cleanText(typeof value === "string" ? value : "", max);
const isKey = (value) => typeof value === "string" && /^[a-z0-9][a-z0-9.-]{0,79}$/.test(value);

function number(value, min, max, what) {
  const n = typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new NotValid(`${what} must be a number from ${min} to ${max}.`);
  return n;
}

/** A region as stored, from what the owner typed. */
function validRegion(input) {
  const data = input && typeof input === "object" ? input : {};
  const name = text(data.name, 60);
  if (!name) throw new NotValid("Give the region a name, for example Norfolk.");
  const state = text(data.state, 10).toUpperCase();
  if (!/^[A-Z]{2}$/.test(state)) throw new NotValid("Give the state as two letters, for example VA.");
  if (!reader.isTimeZone(data.timeZone)) throw new NotValid("Give the time zone by its name, for example America/New_York.");
  if (data.status !== "draft" && data.status !== "live") throw new NotValid("A region is either draft or live.");
  return {
    name,
    state,
    lat: number(data.lat, -90, 90, "Latitude"),
    lng: number(data.lng, -180, 180, "Longitude"),
    radiusMiles: number(data.radiusMiles, 1, 150, "The radius in miles"),
    timeZone: data.timeZone,
    status: data.status,
  };
}

/** A new region's id: "norfolk-va". */
function regionIdFor(region) {
  return `${reader.slug(region.name)}-${region.state.toLowerCase()}`;
}

/** A room as stored, from what an admin typed. */
function validRoom(input) {
  const data = input && typeof input === "object" ? input : {};
  const name = text(data.name, 120);
  if (!name) throw new NotValid("Give the room's name, as the venue writes it.");
  const city = text(data.city, 80);
  if (!city) throw new NotValid("Give the room's city.");
  const state = text(data.state, 10).toUpperCase();
  if (!/^[A-Z]{2}$/.test(state)) throw new NotValid("Give the state as two letters, for example VA.");
  return {
    name,
    address: text(data.address, 200),
    city,
    state,
    lat: number(data.lat, -90, 90, "Latitude"),
    lng: number(data.lng, -180, 180, "Longitude"),
  };
}

/** Miles between two points on the map. */
function milesBetween(lat1, lng1, lat2, lng2) {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
}

/**
 * Refuses a room placed outside its region. The app finds a region's shows by the region's
 * circle, so a room outside it would never be shown; and a mistyped position is the usual cause.
 */
function assertInRegion(room, region) {
  if (![region.lat, region.lng, region.radiusMiles].every((n) => typeof n === "number" && Number.isFinite(n))) return;
  const miles = milesBetween(region.lat, region.lng, room.lat, room.lng);
  if (miles > region.radiusMiles) {
    throw new NotValid(`That position is ${Math.round(miles)} miles from the centre of ${region.name || "the region"}, outside its ${region.radiusMiles} miles. Check the latitude and longitude.`);
  }
}

/** A new room's key. It becomes part of every show's id, so it names the region too. */
function roomKeyFor(regionId, room) {
  return `${reader.slug(room.name)}-${regionId}`.slice(0, 80);
}

/** One address the reader may be sent to, as text, or a NotValid saying why not. */
function address(value, allowOrigins) {
  try {
    return publicHttpsUrl(value, { allowOrigins }).toString();
  } catch (err) {
    if (err instanceof AddressRefused) throw new NotValid(err.message);
    throw err;
  }
}

/**
 * A source as stored, from what an admin sent.
 *   roomKeys: the keys of the region's rooms, so a source can only name rooms that exist.
 * It never takes a pattern: show pages are picked out by the start of their address (A4).
 */
function validSource(input, { roomKeys, allowOrigins = [] }) {
  const data = input && typeof input === "object" ? input : {};
  if (!GENERAL_KINDS.includes(data.kind)) throw new NotValid("Try the address first, so the reader can tell what kind of page it is.");
  const given = Array.isArray(data.listUrls) ? data.listUrls : [];
  if (given.length < 1 || given.length > MAX_LIST_URLS) throw new NotValid(`Give between 1 and ${MAX_LIST_URLS} calendar addresses.`);
  let listUrls = [...new Set(given.map((url) => address(url, allowOrigins)))];
  if (data.kind === "squarespace") {
    listUrls = listUrls.map((value) => {
      const url = new URL(value);
      url.searchParams.set("format", "json");
      return url.toString();
    });
  }

  let linkPrefix = null;
  if (PAGE_KINDS.includes(data.kind)) {
    const prefix = typeof data.linkPrefix === "string" ? data.linkPrefix.trim() : "";
    if (!reader.parseLinkPrefix(prefix, { allowOrigins })) {
      throw new NotValid("Say where the show pages are: the start of their address, for example https://venue.com/event/");
    }
    address(prefix, allowOrigins);
    linkPrefix = prefix;
  }

  const roomMap = {};
  const pairs = data.roomMap && typeof data.roomMap === "object" && !Array.isArray(data.roomMap) ? Object.entries(data.roomMap) : [];
  if (pairs.length > MAX_ROOM_NAMES) throw new NotValid(`A source can name at most ${MAX_ROOM_NAMES} rooms.`);
  for (const [siteName, roomKey] of pairs) {
    const name = text(siteName, 120).toLowerCase();
    if (!name) continue;
    if (!roomKeys.includes(roomKey)) throw new NotValid(`"${text(siteName, 60)}" is matched to a room that does not exist.`);
    roomMap[name] = roomKey;
  }
  const defaultRoom = data.defaultRoom ? data.defaultRoom : null;
  if (defaultRoom && !roomKeys.includes(defaultRoom)) throw new NotValid("The room for shows that name no room does not exist.");
  if (!defaultRoom && Object.keys(roomMap).length === 0) throw new NotValid("Choose the room this site's shows happen in.");

  return {
    label: new URL(listUrls[0]).hostname.replace(/^www\./, ""),
    kind: data.kind,
    listUrls,
    linkPrefix,
    roomMap,
    defaultRoom,
  };
}

/** A new source's id. It names the region, so two regions can never share one. */
function sourceIdFor(regionId, label) {
  return `${regionId}.${reader.slug(label)}`.slice(0, 80);
}

/**
 * A stored source in the shape the reader uses, or null with a reason when it cannot be read
 * safely (a record changed by hand, say). The reader skips such a source and says so.
 */
function readableSource(id, data, rooms) {
  if (!data || !KNOWN_KINDS.includes(data.kind)) return { source: null, why: "its kind is not one the reader knows" };
  const listUrls = Array.isArray(data.listUrls) ? data.listUrls.filter((u) => typeof u === "string") : [];
  if (!listUrls.length) return { source: null, why: "it has no calendar address" };
  const roomMap = data.roomMap && typeof data.roomMap === "object" ? data.roomMap : {};
  const known = Object.fromEntries(Object.entries(roomMap).filter(([, key]) => rooms[key]));
  const defaultRoom = data.defaultRoom && rooms[data.defaultRoom] ? data.defaultRoom : undefined;
  if (!defaultRoom && !Object.keys(known).length) return { source: null, why: "none of its rooms exist" };
  const source = {
    id,
    label: typeof data.label === "string" && data.label ? data.label : id,
    kind: data.kind,
    listUrls,
    rooms: known,
    defaultRoom,
    status: STATUSES.includes(data.status) ? data.status : "trial",
  };
  // The database never supplies a pattern: only the start of an address (A4). The patterns in
  // venueSources.js are used only when Richmond is read from the code.
  if (typeof data.linkPrefix === "string" && data.linkPrefix) source.linkPrefix = data.linkPrefix;
  if (PAGE_KINDS.includes(data.kind) && !source.linkPrefix) return { source: null, why: "it does not say where its show pages are" };
  return { source, why: "" };
}

/** Richmond as the code knows it: what the reader uses until, and unless, the database says otherwise. */
function codeConfig() {
  return [{ region: RICHMOND, rooms: ROOMS, sources: SOURCES.map((s) => ({ ...s, status: "live" })), fromCode: true }];
}

/**
 * What the reader should read: one entry per region, with its rooms and its sources.
 * Paused sources are left out. If the database cannot be read, or Richmond has not been moved
 * over, Richmond comes from the code.
 */
async function loadConfig(db, log = console) {
  let regions;
  try {
    regions = await db.collection("regions").get();
  } catch (err) {
    log.error(`venue reader: regions could not be loaded, using the list in code: ${err.message}`);
    return codeConfig();
  }
  const out = [];
  let richmondInDatabase = false;
  for (const doc of regions.docs) {
    const data = doc.data();
    if (data.sourcesFrom !== "database") continue;
    if (!reader.isTimeZone(data.timeZone)) {
      log.error(`venue reader: region ${doc.id} has no usable time zone and was skipped`);
      continue;
    }
    try {
      const [roomDocs, sourceDocs] = await Promise.all([doc.ref.collection("rooms").get(), doc.ref.collection("sources").get()]);
      const rooms = Object.fromEntries(roomDocs.docs.map((r) => [r.id, { tmVenueId: null, ...r.data(), key: r.id }]));
      const sources = [];
      for (const s of sourceDocs.docs) {
        if (s.data().status === "paused") continue;
        const { source, why } = readableSource(s.id, s.data(), rooms);
        if (source) sources.push(source); else log.error(`venue reader: ${doc.id}/${s.id} was skipped: ${why}`);
      }
      const { sourcesFrom: _from, ...fields } = data;
      out.push({ region: { ...fields, id: doc.id, status: data.status === "live" ? "live" : "draft" }, rooms, sources, fromCode: false });
      if (doc.id === RICHMOND.id) richmondInDatabase = true;
    } catch (err) {
      log.error(`venue reader: region ${doc.id} could not be loaded: ${err.message}`);
    }
  }
  return richmondInDatabase ? out : [...codeConfig(), ...out];
}

/** Whether a source's shows are in the app (venueEvents), or held for admins only (trialEvents). */
function isPublic(region, source) {
  return region.status === "live" && source.status === "live";
}

module.exports = {
  GENERAL_KINDS, PAGE_KINDS, KNOWN_KINDS, STATUSES, NotValid,
  validRegion, regionIdFor, validRoom, roomKeyFor, milesBetween, assertInRegion, validSource, sourceIdFor,
  readableSource, codeConfig, loadConfig, isPublic,
};
