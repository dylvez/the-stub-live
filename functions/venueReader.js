// Reading shows from venues' own websites. Pure: no network, no database, so every piece can
// be tested on small made-up pages (tests/unit/venue-reader.test.ts). The fetching and storing
// live in venueEvents.js.
//
// What a venue page gives us is untrusted text from someone else's site: every field is
// checked, cut to size, and links are kept only when they are http(s).

const TZ = "America/New_York";
const MAX_TEXT = 300;

/** Plain text: entities decoded, tags and extra space removed, cut to `max`. */
function cleanText(value, max = MAX_TEXT) {
  if (value === null || value === undefined) return "";
  return decodeEntities(String(value))
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeChar(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

function safeChar(code) {
  return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
}

/** An http(s) link, made absolute against `base`, or null. */
function safeLink(value, base) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(decodeEntities(value.trim()), base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.toString().slice(0, 500);
  } catch {
    return null;
  }
}

/** Names written in capitals ("BLACK JANIS") in ordinary title case; others left alone. */
function titleCase(text) {
  if (!/[A-Z]/.test(text) || text !== text.toUpperCase() || text.length < 4) return text;
  return text.toLowerCase().replace(/(^|[\s(/"-])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

// ---------- dates in a region's time zone ----------
//
// Every function that turns a venue's wall-clock time into a moment takes the region's time
// zone, an IANA name such as "America/Chicago". It defaults to Richmond's, the first region.

const formatters = new Map();
function partsFormatter(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }));
  }
  return formatters.get(timeZone);
}

/** Whether `timeZone` is a zone this server knows, e.g. "America/New_York". */
function isTimeZone(timeZone) {
  if (typeof timeZone !== "string" || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2}$/.test(timeZone)) return false;
  try {
    partsFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** A moment as the region sees it: { day: "YYYY-MM-DD", time: "HH:mm" }. */
function localParts(date, timeZone = TZ) {
  const p = Object.fromEntries(partsFormatter(timeZone).formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** A wall-clock time in `timeZone` as a Date (handles daylight saving). */
function zonedTime(timeZone, year, month, day, hour = 0, minute = 0) {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute);
  let guess = asUtc;
  for (let i = 0; i < 2; i += 1) {
    const p = localParts(new Date(guess), timeZone);
    const [y, m, d] = p.day.split("-").map(Number);
    const [h, mi] = p.time.split(":").map(Number);
    guess += asUtc - Date.UTC(y, m - 1, d, h, mi);
  }
  return new Date(guess);
}

/** A wall-clock time in Richmond as a Date. */
function richmondTime(year, month, day, hour = 0, minute = 0) {
  return zonedTime(TZ, year, month, day, hour, minute);
}

/**
 * A schema.org date: "2026-12-08T20:00:00-0500", "...+00:00", "...Z", or a bare day. A bare
 * day, or a time with no zone, is read as wall-clock time in `timeZone`. Returns { date, hasTime }.
 */
function parseEventDate(value, timeZone = TZ) {
  if (typeof value !== "string") return null;
  const s = value.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi, , zone] = m;
  if (h === undefined) return { date: zonedTime(timeZone, +y, +mo, +d, 0, 0), hasTime: false };
  if (!zone) return { date: zonedTime(timeZone, +y, +mo, +d, +h, +mi), hasTime: true };
  const iso = `${y}-${mo}-${d}T${h}:${mi}:00${zone === "Z" ? "Z" : zone.replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2")}`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : { date, hasTime: true };
}

// ---------- schema.org Event data in a page ----------

/** Every JSON-LD object in a page, with @graph and arrays flattened. Unreadable blocks are skipped. */
function extractJsonLd(html) {
  const out = [];
  const re = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(re)) {
    let data;
    try {
      data = JSON.parse(match[1].trim());
    } catch {
      try {
        data = JSON.parse(match[1].trim().replace(/[\u0000-\u001f]+/g, " "));
      } catch {
        continue;
      }
    }
    // A queue, so events come out in page order.
    const queue = [data];
    while (queue.length) {
      const item = queue.shift();
      if (Array.isArray(item)) { queue.unshift(...item); continue; }
      if (!item || typeof item !== "object") continue;
      if (item["@type"]) out.push(item);
      if (item["@graph"]) queue.unshift(item["@graph"]);
    }
  }
  return out;
}

function typesOf(item) {
  const t = item["@type"];
  return (Array.isArray(t) ? t : [t]).filter((x) => typeof x === "string");
}

/** Event, MusicEvent, TheaterEvent, ComedyEvent, Festival and the like. */
function isEvent(item) {
  return typesOf(item).some((t) => /Event$|^Festival$/.test(t));
}

const first = (v) => (Array.isArray(v) ? v[0] : v);
const names = (v) => (Array.isArray(v) ? v : v ? [v] : [])
  .map((x) => (typeof x === "string" ? x : x && x.name))
  .map((x) => cleanText(x, 120))
  .filter(Boolean);

/** The useful part of one schema.org Event, before it is matched to a room. */
function fromJsonLd(item, pageUrl, timeZone = TZ) {
  const when = parseEventDate(item.startDate, timeZone);
  if (!when) return null;
  const offers = Array.isArray(item.offers) ? item.offers : item.offers ? [item.offers] : [];
  const prices = offers.flatMap((o) => [o.price, o.lowPrice, o.highPrice]).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  const availability = offers.map((o) => String(o.availability || "")).join(" ");
  const location = first(item.location);
  const image = first(item.image);
  const status = String(item.eventStatus || "");
  return {
    title: cleanText(item.name, 160),
    performers: names(item.performer).filter((n) => !/^(organization|person|performinggroup|musicgroup)$/i.test(n)),
    start: when.date,
    hasTime: when.hasTime,
    pageUrl: safeLink(item.url, pageUrl) || safeLink(pageUrl),
    ticketUrl: safeLink(offers.map((o) => o.url).find(Boolean), pageUrl),
    image: safeLink(typeof image === "string" ? image : image && (image.url || image.contentUrl), pageUrl),
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    soldOut: /SoldOut/i.test(availability),
    status: /Cancelled/i.test(status) ? "cancelled" : /Postponed|Rescheduled/i.test(status) ? "postponed" : "scheduled",
    locationName: cleanText(location && (typeof location === "string" ? location : location.name), 120),
    description: cleanText(item.description, MAX_TEXT),
    genre: "",
  };
}

/** Links in a page whose address (as written, or made absolute) matches `pattern`. */
function extractLinks(html, pageUrl, pattern) {
  const re = new RegExp(pattern, "i");
  const out = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)) {
    const raw = decodeEntities(m[1]);
    const abs = safeLink(raw, pageUrl);
    if (abs && (re.test(raw) || re.test(abs))) out.add(abs.split("#")[0]);
  }
  return [...out];
}

/**
 * Where a venue's show pages live, as an admin gives it: the start of their address, e.g.
 * "https://venue.com/event/". Returns { origin, path } or null. It must be https and name a
 * folder below the site's front page, so that it cannot match the whole site or another host.
 */
function parseLinkPrefix(prefix, { allowOrigins = [] } = {}) {
  if (typeof prefix !== "string" || prefix.length > 300) return null;
  let url;
  try {
    url = new URL(prefix.trim());
  } catch {
    return null;
  }
  // allowOrigins: a stand-in venue site on the local emulator, which is plain http.
  const standIn = allowOrigins.includes(url.origin);
  if ((url.protocol !== "https:" && !standIn) || url.username || url.password || url.search || url.hash) return null;
  if (url.pathname.length < 2) return null;
  return { origin: url.origin, path: url.pathname };
}

/**
 * Links in a page that sit under `prefix`: same site, address beginning with the prefix's
 * path and going on past it. A plain comparison, never a pattern. "www." is ignored on both
 * sides. Query strings and fragments are dropped, so one show page is counted once.
 */
function extractLinksByPrefix(html, pageUrl, prefix, { allowOrigins = [] } = {}) {
  const want = parseLinkPrefix(prefix, { allowOrigins });
  if (!want) return [];
  const standIn = allowOrigins.includes(want.origin);
  const host = (origin) => origin.replace(/^https:\/\/www\./, "https://");
  const out = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)) {
    const abs = safeLink(decodeEntities(m[1]), pageUrl);
    if (!abs) continue;
    const url = new URL(abs);
    if ((url.protocol !== "https:" && !standIn) || host(url.origin) !== host(want.origin)) continue;
    if (!url.pathname.startsWith(want.path) || url.pathname.length <= want.path.length) continue;
    out.add(`${url.origin}${url.pathname}`);
  }
  return [...out];
}

// ---------- Squarespace calendars ----------

/** A Squarespace calendar's ?format=json: its "upcoming" list. */
function fromSquarespace(json, pageUrl) {
  const list = json && Array.isArray(json.upcoming) ? json.upcoming : [];
  return list.map((e) => {
    const start = Number(e.startDate);
    if (!Number.isFinite(start)) return null;
    const page = safeLink(e.fullUrl, pageUrl);
    return {
      title: cleanText(e.title, 160),
      performers: [],
      start: new Date(start),
      hasTime: true,
      pageUrl: page,
      ticketUrl: page,
      image: safeLink(e.assetUrl, pageUrl),
      priceMin: null,
      priceMax: null,
      soldOut: false,
      status: "scheduled",
      locationName: cleanText(e.location && e.location.addressTitle, 120),
      description: cleanText(e.excerpt, MAX_TEXT),
      genre: "",
    };
  }).filter(Boolean);
}

// ---------- Reveler's show pages (no Event data; read by labelled elements) ----------

/**
 * The text of the first element whose class list has a class starting with `prefix`. Each
 * opening tag is looked at on its own, so labelled elements nested inside others are found;
 * the text runs to the next closing tag of the same name (fine for the leaf elements used here).
 */
function textByClass(html, prefix, { skip } = {}) {
  const open = /<([a-z0-9]+)\b[^>]*\bclass\s*=\s*"([^"]*)"[^>]*>/gi;
  for (const m of html.matchAll(open)) {
    const classes = m[2].split(/\s+/);
    if (!classes.some((c) => c.startsWith(prefix))) continue;
    if (skip && classes.some((c) => skip.test(c))) continue;
    const from = m.index + m[0].length;
    const close = html.toLowerCase().indexOf(`</${m[1].toLowerCase()}>`, from);
    const text = cleanText(html.slice(from, close === -1 ? from + 400 : close), 200);
    if (text) return text;
  }
  return "";
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "DECEMBER 4, 2026" and "7:30PM" as a time in `timeZone`. */
function revelerWhen(dateText, timeText, timeZone = TZ) {
  const d = /([a-z]+)\s+(\d{1,2}),?\s+(\d{4})/i.exec(dateText || "");
  if (!d) return null;
  const month = MONTHS.indexOf(d[1].toLowerCase()) + 1;
  if (month < 1) return null;
  const t = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(timeText || "");
  if (!t) return { date: zonedTime(timeZone, +d[3], month, +d[2], 0, 0), hasTime: false };
  let hour = Number(t[1]) % 12;
  if (/pm/i.test(t[3])) hour += 12;
  return { date: zonedTime(timeZone, +d[3], month, +d[2], hour, Number(t[2] || 0)), hasTime: true };
}

/** One Reveler show page. `image` comes from its calendar tile. Null if the layout is not recognised. */
function fromRevelerPage(html, pageUrl, image = null, timeZone = TZ) {
  const title = textByClass(html, "headliner");
  const dateText = textByClass(html, "full-date");
  if (!title || !dateText) return null;
  // Each set is a button "7:30PM / BUY TICKETS"; Webflow keeps hidden variants marked invisible.
  const sets = [];
  for (const m of html.matchAll(/<a\b[^>]*class\s*=\s*"([^"]*\bset-\d[^"]*)"[^>]*href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>|<a\b[^>]*href\s*=\s*"([^"]+)"[^>]*class\s*=\s*"([^"]*\bset-\d[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const classes = m[1] || m[5];
    const href = m[2] || m[4];
    const text = cleanText(m[3] || m[6], 80);
    if (/w-condition-invisible/.test(classes)) continue;
    const link = safeLink(href, pageUrl);
    if (link && !sets.some((s) => s.link === link)) sets.push({ text, link, soldOut: /sold-out/.test(classes) });
  }
  const when = revelerWhen(dateText, sets[0] && sets[0].text, timeZone);
  if (!when) return null;
  const price = /\$\s*(\d+(?:\.\d{2})?)/.exec(textByClass(html, "note-5") || "");
  const support = textByClass(html, "support");
  const message = textByClass(html, "custom-message");
  return {
    title: titleCase(title),
    performers: [],
    subtitle: titleCase(support),
    start: when.date,
    hasTime: when.hasTime,
    pageUrl: safeLink(pageUrl),
    ticketUrl: sets[0] ? sets[0].link : safeLink(pageUrl),
    setTimes: sets.map((s) => (/(\d{1,2}(?::\d{2})?\s*[ap]m)/i.exec(s.text) || [])[1]).filter(Boolean),
    image,
    priceMin: price ? Number(price[1]) : null,
    priceMax: price ? Number(price[1]) : null,
    soldOut: /sold\s*out/i.test(message) || (sets.length > 0 && sets.every((s) => s.soldOut)),
    status: "scheduled",
    locationName: "Reveler",
    description: cleanText(textByClass(html, "event-headline"), MAX_TEXT),
    genre: titleCase(textByClass(html, "genre-label")),
  };
}

/** Reveler's calendar: show links, each with its tile's picture. */
function revelerCalendar(html, pageUrl) {
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*"(\/event\/[^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const link = safeLink(m[1], pageUrl);
    const img = /<img\b[^>]*\bsrc\s*=\s*"([^"]+)"/i.exec(m[2]);
    if (link && !out.some((x) => x.link === link)) out.push({ link, image: img ? safeLink(img[1], pageUrl) : null });
  }
  return out;
}

// ---------- show pages with an #event-data block (The Camel's Webflow template) ----------
//
// Each show page carries <div id="event-data" data-name=… data-start="Dec 08, 2026" …>, from
// which the page's own script builds schema.org data in the browser. That script writes 19:00
// Central for every show whatever its real time, so its output is not used. The date and the
// rest come from the block; the time from the page's visible "Show:" (else "Doors:") line.

const MONTH_ABBR = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec 08, 2026" or "December 8, 2026" as { year, month, day }, or null. */
function monthDayYear(text) {
  const m = /([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/i.exec(text || "");
  if (!m) return null;
  const month = MONTH_ABBR.indexOf(m[1].toLowerCase()) + 1;
  const day = Number(m[2]);
  if (month < 1 || day < 1 || day > 31) return null;
  return { year: Number(m[3]), month, day };
}

/** The first clock time ("7:30 pm", "8PM") within the text after `label`, as { hour, minute }, or null. */
function timeAfter(html, label) {
  const at = html.search(new RegExp(`>\\s*${label}\\s*<`, "i"));
  if (at < 0) return null;
  const near = cleanText(html.slice(at, at + 400), 200);
  const t = /(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\b/i.exec(near.replace(new RegExp(`^.*?${label}`, "i"), ""));
  if (!t) return null;
  const hour = (Number(t[1]) % 12) + (/p/i.test(t[3]) ? 12 : 0);
  const minute = Number(t[2] || 0);
  return hour < 24 && minute < 60 ? { hour, minute } : null;
}

/** The data-* attributes of the element with id="event-data", decoded, or null. */
function eventDataBlock(html) {
  const tag = /<[a-z]+\b[^>]*\bid\s*=\s*["']event-data["'][^>]*>/i.exec(html);
  if (!tag) return null;
  const data = {};
  for (const m of tag[0].matchAll(/\bdata-([a-z0-9-]+)\s*=\s*"([^"]*)"/gi)) data[m[1].toLowerCase()] = decodeEntities(m[2]);
  return data;
}

/** One show page with an #event-data block. Null if the page is not one, or has no name or date. */
function fromEventDataPage(html, pageUrl, timeZone = TZ) {
  const data = eventDataBlock(html);
  if (!data) return null;
  const title = cleanText(data.name, 160);
  const day = monthDayYear(data.start);
  if (!title || !day) return null;
  const clock = timeAfter(html, "Show:") || timeAfter(html, "Doors:");
  const start = zonedTime(timeZone, day.year, day.month, day.day, clock ? clock.hour : 0, clock ? clock.minute : 0);
  const price = /(\d+(?:\.\d{1,2})?)/.exec(String(data.price || "").replace(/,/g, ""));
  const amount = price ? Number(price[1]) : null;
  const page = safeLink(data.id, pageUrl) || safeLink(pageUrl);
  return {
    title,
    performers: [],
    start,
    hasTime: !!clock,
    pageUrl: page,
    ticketUrl: safeLink(data["ticket-url"], pageUrl) || page,
    image: safeLink(data.image, pageUrl),
    priceMin: amount && amount > 0 ? amount : null,
    priceMax: amount && amount > 0 ? amount : null,
    soldOut: /sold\s*out/i.test(title),
    status: /\bcancel+ed\b/i.test(title) ? "cancelled" : /\bpostponed\b/i.test(title) ? "postponed" : "scheduled",
    locationName: cleanText(data.venue, 120),
    description: cleanText(data.description, MAX_TEXT),
    genre: "",
  };
}

/**
 * Whether a show page's address says the show is over: The Camel's end "-08-dec". The year is
 * not in it, so only a day between two days and three months behind today is taken as past.
 * Anything else is read: a show skipped by mistake would be lost, while a past show read by
 * mistake costs one request and is then dropped. An address with no date is always read.
 */
function pastByAddress(url, now, timeZone = TZ) {
  const m = /-(\d{1,2})-([a-z]{3})\/?$/i.exec(String(url).split(/[?#]/)[0]);
  if (!m) return false;
  const month = MONTH_ABBR.indexOf(m[2].toLowerCase()) + 1;
  if (month < 1) return false;
  const today = localParts(now, timeZone).day.split("-").map(Number);
  const then = Date.UTC(today[0], month - 1, Number(m[1]));
  const days = (Date.UTC(today[0], today[1] - 1, today[2]) - then) / 86400000;
  return days > 2 && days <= 92;
}

// ---------- robots.txt ----------

/** Whether robots.txt lets `agent` fetch `path`. Longest matching rule wins; Allow wins ties. */
function robotsAllows(robotsTxt, path, agent = "thestublive") {
  if (typeof robotsTxt !== "string" || !robotsTxt.trim()) return true;
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === "user-agent") {
      if (!lastWasAgent) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (current && (field === "allow" || field === "disallow")) {
      current.rules.push({ allow: field === "allow", path: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.toLowerCase().includes(a)));
  const applies = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  let best = null;
  for (const rule of applies.flatMap((g) => g.rules)) {
    if (!rule.path) continue;
    const pattern = new RegExp("^" + rule.path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    if (!pattern.test(path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return !best || best.allow;
}

// ---------- from a raw show to the stored record ----------

/** "Quarters w/ The Criticals and Roughshod" → headliner "Quarters", support ["The Criticals and Roughshod"]. */
function splitActs(title) {
  let text = title.replace(/^.{0,60}\bpresents?\s*:\s*/i, "").trim();
  const parts = text.split(/\s+(?:w\/|with|feat\.?|featuring|special guests?:?)\s+|\s+\+\s+|\s*,\s+/i).map((p) => p.trim()).filter(Boolean);
  // "w/ TBA support", "+ special guests": placeholders, not acts.
  const placeholder = (p) => /^(?:tba|tbd|tbc|more)\b|^(?:special\s+)?guests?$|^support$/i.test(p);
  return { headliner: parts[0] || text, support: parts.slice(1).filter((p) => !placeholder(p)).slice(0, 5) };
}

const slug = (s) => String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "show";

/** Fold a name for matching: accents and case dropped, "the" and punctuation ignored. */
function actKey(name) {
  return String(name || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
}

/**
 * The record stored for one show, or null when it fails a check: no title, no date, already
 * over, or more than 400 days out. `where` says which region it belongs to and that region's
 * time zone, which decides the show's day and clock time.
 */
function toRecord(raw, room, source, now, where = {}) {
  const timeZone = where.timeZone || TZ;
  if (!raw || !raw.title || !(raw.start instanceof Date) || Number.isNaN(raw.start.getTime())) return null;
  const startMs = raw.start.getTime();
  if (startMs < now.getTime() - 6 * 3600 * 1000) return null;
  if (startMs > now.getTime() + 400 * 86400 * 1000) return null;
  const acts = raw.performers && raw.performers.length
    ? { headliner: raw.performers[0], support: raw.performers.slice(1, 6) }
    : splitActs(raw.title);
  const local = localParts(raw.start, timeZone);
  return {
    id: `${room.key}-${local.day}-${slug(acts.headliner)}`,
    regionId: where.regionId || null,
    sourceId: source.id,
    sourceLabel: source.label,
    venueKey: room.key,
    venueName: room.name,
    address: room.address,
    city: room.city,
    state: room.state,
    lat: room.lat,
    lng: room.lng,
    tmVenueId: room.tmVenueId || null,
    // The room's own picture, when the region's admins have set one, with its credit.
    venueImage: (room.image && room.image.url) || null,
    venueImageCredit: (room.image && room.image.credit) || null,
    venueImageSource: (room.image && room.image.sourceUrl) || null,
    title: raw.title,
    subtitle: raw.subtitle || "",
    headliner: acts.headliner,
    support: acts.support,
    actKeys: [acts.headliner, ...acts.support].map(actKey).filter(Boolean),
    start: raw.start,
    day: local.day,
    time: raw.hasTime ? local.time : null,
    setTimes: raw.setTimes || [],
    pageUrl: raw.pageUrl || null,
    ticketUrl: raw.ticketUrl || raw.pageUrl || null,
    image: raw.image || null,
    priceMin: raw.priceMin,
    priceMax: raw.priceMax,
    soldOut: Boolean(raw.soldOut),
    status: raw.status || "scheduled",
    genre: raw.genre || "",
    description: raw.description || "",
  };
}

/** Which room a show from `source` belongs to, by the location name its page gives. */
function roomFor(raw, source, rooms) {
  const name = String(raw.locationName || "").toLowerCase().trim();
  const key = (source.rooms && (source.rooms[name] || Object.entries(source.rooms).find(([n]) => name && name.includes(n))?.[1])) || source.defaultRoom;
  return key ? rooms[key] || null : null;
}

module.exports = {
  cleanText, safeLink, titleCase, localParts, zonedTime, isTimeZone, richmondTime, parseEventDate,
  extractJsonLd, isEvent, fromJsonLd, extractLinks, parseLinkPrefix, extractLinksByPrefix, fromSquarespace,
  fromRevelerPage, revelerCalendar, fromEventDataPage, eventDataBlock, monthDayYear, pastByAddress,
  robotsAllows, splitActs, actKey, slug, toRecord, roomFor,
};
