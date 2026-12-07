// Reading local venues' own websites twice a day, and keeping their shows in Firestore
// (venueEvents/{id}). The parsing is in venueReader.js. Which sites to read comes from the
// database, region by region (regionConfigLogic.js), with Richmond's original list in
// venueSources.js as the fallback.
//
// A source that is live in a live region has its shows in venueEvents, which the app reads.
// Any other source that is read (on trial, or in a draft region) has them in trialEvents,
// which only that region's admins can read.
//
// Manners: names itself in every request, honours robots.txt, waits between requests to the
// same site, reads at most MAX_PAGES pages per site and MAX_BYTES per page. A site that fails
// keeps the shows read last time; only a successful read replaces them.

const { onSchedule } = require("firebase-functions/v2/scheduler");
const { getApps, initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { ticketmasterKey, base, secretValue } = require("./services");
const reader = require("./venueReader");
const { recordRun } = require("./regionRunsLogic");
const { loadConfig, isPublic } = require("./regionConfigLogic");
const { guardedFetch, testOrigins, AddressRefused } = require("./urlGuard");

if (getApps().length === 0) initializeApp();

const AGENT = "TheStubLive-VenueReader/1.0 (+https://the-stub-live.web.app)";
const PAUSE_MS = 1500;
const MAX_PAGES = 80;
const MAX_BYTES = 2_000_000;
const ACT_LOOKUPS_PER_RUN = 30;
const RECHECK_MISSES_DAYS = 14;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Whether a request failed because the connection itself failed (reset, refused, a name that
 * briefly would not resolve), as opposed to an address the guard refused or a time-out. Node
 * reports all of these as "fetch failed", with the reason tucked inside.
 */
function isDroppedConnection(err) {
  return !!err && !(err instanceof AddressRefused) && err.name === "TypeError" && /fetch failed/i.test(String(err.message));
}

/** A failed request in words that say why: "fetch failed (ECONNRESET)". */
function failureWords(err) {
  const cause = err && err.cause;
  const why = cause && (cause.code || cause.message);
  return why ? `${err.message} (${String(why).slice(0, 80)})` : String((err && err.message) || "failed");
}

/**
 * A fetcher that paces requests per site and asks robots.txt first. A dropped connection is
 * tried once more.
 */
function politeFetcher(fetchImpl = fetch, { pauseMs = PAUSE_MS } = {}) {
  const lastAt = new Map();
  const robots = new Map();

  /** One request, paced. Throws on a refused address, a dropped connection, or a time-out. */
  async function request(url) {
    const origin = new URL(url).origin;
    const wait = (lastAt.get(origin) || 0) + pauseMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastAt.set(origin, Date.now());
    return fetchImpl(url, {
      headers: { "User-Agent": AGENT, Accept: "text/html,application/json;q=0.9,*/*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
  }

  async function raw(url) {
    let res;
    try {
      res = await request(url);
    } catch (first) {
      if (!isDroppedConnection(first)) throw first;
      // A connection that drops is usually back a moment later. One more try, after the usual
      // pause, and no more: a site that is down should not be knocked on repeatedly.
      try {
        res = await request(url);
      } catch (second) {
        throw new Error(`${failureWords(second)} for ${url}`);
      }
    }
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error(`too large: ${url}`);
    return text;
  }

  async function allowed(url) {
    const { origin, pathname, search } = new URL(url);
    if (!robots.has(origin)) {
      let txt = "";
      try { txt = await raw(`${origin}/robots.txt`); } catch { txt = ""; }
      robots.set(origin, txt);
    }
    return reader.robotsAllows(robots.get(origin), pathname + search);
  }

  return {
    async get(url) {
      if (!(await allowed(url))) throw new Error(`robots.txt disallows ${url}`);
      return raw(url);
    },
  };
}

/**
 * Every show one source lists, as records. Throws if its listing page cannot be read.
 *   where: { region, rooms, allowOrigins } - the region the source belongs to (its id and time
 *   zone), that region's rooms by key, and any stand-in site allowed on the local emulator.
 */
async function readSource(source, get, now, log = console, where = {}) {
  const { region = {}, rooms = {}, allowOrigins = [] } = where;
  const timeZone = region.timeZone;
  const raws = [];
  const notes = { pages: 0, unrecognised: 0, failed: 0 };

  if (source.kind === "squarespace") {
    for (const url of source.listUrls) {
      const json = JSON.parse(await get(url));
      raws.push(...reader.fromSquarespace(json, url));
      notes.pages += 1;
    }
  } else if (source.kind === "jsonld-list") {
    for (const url of source.listUrls) {
      const html = await get(url);
      notes.pages += 1;
      raws.push(...reader.extractJsonLd(html).filter(reader.isEvent).map((x) => reader.fromJsonLd(x, url, timeZone)).filter(Boolean));
    }
  } else if (source.kind === "jsonld-pages" || source.kind === "reveler" || source.kind === "event-data") {
    const links = new Map();
    for (const url of source.listUrls) {
      const html = await get(url);
      notes.pages += 1;
      if (source.kind === "reveler") {
        for (const tile of reader.revelerCalendar(html, url)) links.set(tile.link, tile.image);
      } else if (source.linkPattern) {
        // A pattern: only on the sources moved over from the code's own list.
        for (const link of reader.extractLinks(html, url, source.linkPattern)) links.set(link, null);
      } else {
        for (const link of reader.extractLinksByPrefix(html, url, source.linkPrefix, { allowOrigins })) {
          // A listing that also links to past shows names their day in the address: skip those
          // rather than spend a read on each.
          if (source.kind === "event-data" && reader.pastByAddress(link, now, timeZone)) continue;
          links.set(link, null);
        }
      }
    }
    for (const [link, image] of [...links].slice(0, MAX_PAGES)) {
      try {
        const html = await get(link);
        notes.pages += 1;
        if (source.kind === "reveler") {
          const raw = reader.fromRevelerPage(html, link, image, timeZone);
          if (raw) raws.push(raw); else notes.unrecognised += 1;
        } else if (source.kind === "event-data") {
          const raw = reader.fromEventDataPage(html, link, timeZone);
          if (raw) raws.push(raw); else notes.unrecognised += 1;
        } else {
          const found = reader.extractJsonLd(html).filter(reader.isEvent).map((x) => reader.fromJsonLd(x, link, timeZone)).filter(Boolean);
          if (found.length) raws.push(...found); else notes.unrecognised += 1;
        }
      } catch (err) {
        notes.failed += 1;
        log.warn(`venue reader: ${source.id}: ${err.message}`);
      }
    }
  }

  const records = new Map();
  for (const raw of raws) {
    const room = reader.roomFor(raw, source, rooms);
    const rec = room && reader.toRecord(raw, room, source, now, { timeZone, regionId: region.id });
    if (rec && !records.has(rec.id)) records.set(rec.id, rec);
  }
  if (notes.unrecognised > 0) {
    log.warn(`venue reader: ${source.id}: ${notes.unrecognised} pages not recognised; the site's layout may have changed`);
  }
  return { records: [...records.values()], notes };
}

/** Ticketmaster's id for each headliner, from a stored answer or one lookup by exact name. */
async function linkActs(db, records, { key, fetchImpl = fetch, limit = ACT_LOOKUPS_PER_RUN, now = new Date() }) {
  const wanted = new Map();
  for (const rec of records) {
    const k = reader.actKey(rec.headliner);
    if (k) wanted.set(k, rec.headliner);
  }
  const answers = new Map();
  let lookups = 0;
  for (const [k, name] of wanted) {
    const ref = db.doc(`actMatches/${k.slice(0, 120)}`);
    const snap = await ref.get();
    const stored = snap.exists ? snap.data() : null;
    const stale = stored && !stored.tmId && now.getTime() - stored.checkedAt.toMillis() > RECHECK_MISSES_DAYS * 86400000;
    if (stored && !stale) { answers.set(k, stored.tmId || null); continue; }
    if (!key || lookups >= limit) continue;
    lookups += 1;
    let tmId = null;
    try {
      const url = new URL(`${base("TICKETMASTER_API_BASE")}/discovery/v2/attractions.json`);
      url.searchParams.set("apikey", key);
      url.searchParams.set("keyword", name);
      url.searchParams.set("size", "10");
      const res = await fetchImpl(url.toString(), { signal: AbortSignal.timeout(10000) });
      if (res.ok) {
        const data = await res.json();
        const hit = (data?._embedded?.attractions ?? []).find((a) => reader.actKey(a.name) === k);
        tmId = hit ? `tm-${hit.id}` : null;
      }
    } catch {
      continue; // try again next run
    }
    answers.set(k, tmId);
    await ref.set({ name: name.slice(0, 160), tmId, checkedAt: Timestamp.fromDate(now) });
    await sleep(250);
  }
  for (const rec of records) {
    const tmId = answers.get(reader.actKey(rec.headliner));
    rec.tmAttractionIds = tmId ? [tmId] : [];
  }
  return { lookups };
}

const PUBLIC_SHOWS = "venueEvents";
const TRIAL_SHOWS = "trialEvents";

/** Delete every show of a source from one collection. Returns how many. */
async function clearShows(db, collection, sourceId) {
  const existing = await db.collection(collection).where("sourceId", "==", sourceId).get();
  for (let i = 0; i < existing.docs.length; i += 200) {
    const batch = db.batch();
    for (const doc of existing.docs.slice(i, i + 200)) batch.delete(doc.ref);
    await batch.commit();
  }
  return existing.size;
}

/**
 * Replace one source's stored shows with `records`; clear shows that are over. They go to the
 * app's own collection when `isLive`, otherwise to the admins-only one, and any left in the
 * other collection are cleared, so a source's shows are only ever in one place.
 */
async function store(db, sourceId, records, now, { isLive = true } = {}) {
  const collection = isLive ? PUBLIC_SHOWS : TRIAL_SHOWS;
  const readAt = Timestamp.fromDate(now);
  const writes = records.map((rec) => ({ ref: db.doc(`${collection}/${rec.id}`), data: { ...rec, start: Timestamp.fromDate(rec.start), readAt } }));
  const existing = await db.collection(collection).where("sourceId", "==", sourceId).get();
  const keep = new Set(records.map((r) => r.id));
  const stale = existing.docs.filter((d) => !keep.has(d.id)).map((d) => d.ref);
  for (let i = 0; i < Math.max(writes.length, stale.length); i += 200) {
    const batch = db.batch();
    for (const w of writes.slice(i, i + 200)) batch.set(w.ref, w.data);
    for (const ref of stale.slice(i, i + 200)) batch.delete(ref);
    await batch.commit();
  }
  await clearShows(db, isLive ? TRIAL_SHOWS : PUBLIC_SHOWS, sourceId);
  return { written: writes.length, removed: stale.length };
}

/**
 * Move a source's stored shows to where its status says they belong, at once, without
 * waiting for the next read: into the app when it goes live, out of it when it stops being.
 */
async function placeShows(db, sourceId, isLive) {
  const from = isLive ? TRIAL_SHOWS : PUBLIC_SHOWS;
  const to = isLive ? PUBLIC_SHOWS : TRIAL_SHOWS;
  const existing = await db.collection(from).where("sourceId", "==", sourceId).get();
  for (let i = 0; i < existing.docs.length; i += 200) {
    const batch = db.batch();
    for (const doc of existing.docs.slice(i, i + 200)) {
      batch.set(db.doc(`${to}/${doc.id}`), doc.data());
      batch.delete(doc.ref);
    }
    await batch.commit();
  }
  return existing.size;
}

/**
 * Read every source of every region and store what was found. Returns a summary per source.
 * Each read's outcome is also kept for the admin's Health page (regionRunsLogic.js). Keeping
 * that record is never allowed to stop the reading itself.
 *   config: what to read, as loadConfig() gives it. Loaded from the database when not given.
 *   lookup: how host names are resolved for the address guard (tests pass their own).
 */
async function refreshVenueEvents({ db, fetchImpl = fetch, tmKey = "", now = new Date(), config = null, pauseMs = PAUSE_MS, log = console, keepRuns = true, lookup, allowOrigins = testOrigins() }) {
  const guarded = guardedFetch(fetchImpl, { lookup, allowOrigins });
  const { get } = politeFetcher(guarded, { pauseMs });
  const entries = config || await loadConfig(db, log);
  const summary = {};
  for (const { region, rooms, sources, fromCode } of entries) {
    const remember = async (source, outcome) => {
      if (!keepRuns) return;
      try {
        await recordRun(db, { region, source, rooms, outcome, now, toTimestamp: (d) => Timestamp.fromDate(d), fromCode });
      } catch (err) {
        log.warn(`venue reader: ${source.id}: the run was not recorded: ${err.message}`);
      }
    };
    for (const source of sources) {
      try {
        const { records, notes } = await readSource(source, get, now, log, { region, rooms, allowOrigins });
        await linkActs(db, records, { key: tmKey, fetchImpl, now });
        const saved = await store(db, source.id, records, now, { isLive: isPublic(region, source) });
        summary[source.id] = { shows: records.length, linkedActs: records.filter((r) => r.tmAttractionIds.length).length, ...notes, ...saved };
        await remember(source, { records, notes });
      } catch (err) {
        summary[source.id] = { error: err.message };
        log.error(`venue reader: ${source.id} not read, keeping last read: ${err.message}`);
        await remember(source, { error: err.message });
      }
    }
  }
  log.log("venue reader:", JSON.stringify(summary));
  return summary;
}

exports.refreshVenueEvents = onSchedule(
  { schedule: "every 12 hours", region: "us-east1", timeoutSeconds: 540, memory: "512MiB", maxInstances: 1, secrets: [ticketmasterKey] },
  async () => {
    await refreshVenueEvents({ db: getFirestore(), tmKey: secretValue(ticketmasterKey) });
  },
);

module.exports.refreshVenueEventsNow = refreshVenueEvents;
module.exports.politeFetcher = politeFetcher;
module.exports.isDroppedConnection = isDroppedConnection;
module.exports.failureWords = failureWords;
module.exports.readSource = readSource;
module.exports.placeShows = placeShows;
module.exports.clearShows = clearShows;
module.exports.AGENT = AGENT;
module.exports.PUBLIC_SHOWS = PUBLIC_SHOWS;
module.exports.TRIAL_SHOWS = TRIAL_SHOWS;
