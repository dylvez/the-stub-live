// The Roadie: checking what a caller sends before any of it reaches the model.
// Tests: tests/unit/functions-shared.test.ts.

const { cleanText } = require("./shared");

/** The most recent messages kept from a conversation. */
const MAX_MESSAGES = 20;
/** The longest a single message may be. */
const MAX_CHARS = 2000;

/** Where to look when the caller gives no usable place. To be replaced in Phase D. */
const DEFAULT_PLACE = { city: "", state: "", lat: 37.5407, lng: -77.436 };

/** A message's words: line breaks kept, other control characters dropped, cut to the limit. */
function messageText(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ").trim().slice(0, MAX_CHARS).trim();
}

/**
 * The conversation as the model may see it, or null when there is no question to answer.
 * Only "user" and "assistant" turns are kept: a caller cannot add system instructions. Turns
 * alternate, starting and ending with the user, as the model requires; two turns in a row from
 * the same side are joined.
 */
function cleanConversation(messages) {
  if (!Array.isArray(messages)) return null;
  const turns = [];
  for (const m of messages.slice(-MAX_MESSAGES * 2)) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
    const content = messageText(m.content);
    if (!content) continue;
    const last = turns[turns.length - 1];
    if (last && last.role === m.role) {
      last.content = `${last.content}\n\n${content}`.slice(0, MAX_CHARS);
    } else {
      turns.push({ role: m.role, content });
    }
  }
  while (turns.length > 0 && turns[0].role !== "user") turns.shift();
  if (turns.length === 0 || turns[turns.length - 1].role !== "user") return null;
  const kept = turns.slice(-MAX_MESSAGES);
  return kept[0].role === "user" ? kept : kept.slice(1);
}

/** The caller's place, checked: short names, and a real latitude and longitude, else the default. */
function cleanPlace(location) {
  const place = location && typeof location === "object" ? location : {};
  const lat = Number(place.lat);
  const lng = Number(place.lng);
  const valid = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  // How far the person said they would go (the location picker's radius), 10 to 200 miles.
  const miles = Math.round(Number(place.radiusMiles));
  return {
    city: cleanText(place.city, 60),
    state: cleanText(place.state, 40),
    lat: valid ? lat : DEFAULT_PLACE.lat,
    lng: valid ? lng : DEFAULT_PLACE.lng,
    radius: Number.isFinite(miles) ? Math.min(200, Math.max(10, miles)) : 50,
  };
}

const { cleanLabel, isoDay } = require("./shared");

/** A list of { name, count } from the caller, checked: short names, whole counts, a few items. */
function cleanCounts(value, maxItems) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    const name = cleanLabel(item && item.name, 80);
    const count = Math.round(Number(item && item.count));
    if (!name || !Number.isFinite(count) || count < 1 || count > 10000) continue;
    out.push({ name, count });
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * The caller's concert history, when they chose to share it: counts and names, checked and cut
 * down. Null when there is nothing usable. Anything else the caller sends is dropped.
 */
function cleanHistory(history) {
  if (!history || typeof history !== "object") return null;
  const shows = Math.round(Number(history.shows));
  const going = [];
  for (const g of Array.isArray(history.going) ? history.going : []) {
    const artist = cleanLabel(g && g.artist, 80);
    const venue = cleanLabel(g && g.venue, 80);
    const date = isoDay(g && g.date);
    if (artist && date) going.push({ artist, venue, date });
    if (going.length >= 10) break;
  }
  const clean = {
    shows: Number.isFinite(shows) && shows > 0 && shows < 100000 ? shows : 0,
    artists: cleanCounts(history.artists, 15),
    genres: cleanCounts(history.genres, 8),
    venues: cleanCounts(history.venues, 8),
    going,
  };
  return clean.shows || clean.artists.length || clean.going.length ? clean : null;
}

/** The history as a block of the system prompt. */
function historyForPrompt(history) {
  if (!history) return "";
  const list = (items) => items.map((i) => `${i.name} (${i.count})`).join(", ");
  const lines = ["THE USER'S CONCERT HISTORY (from their Showbook; they chose to share it):"];
  if (history.shows) lines.push(`- Shows attended: ${history.shows}`);
  if (history.artists.length) lines.push(`- Acts seen most: ${list(history.artists)}`);
  if (history.genres.length) lines.push(`- Genres: ${list(history.genres)}`);
  if (history.venues.length) lines.push(`- Venues: ${list(history.venues)}`);
  if (history.going.length) lines.push(`- Already going to: ${history.going.map((g) => `${g.artist} at ${g.venue || "?"} on ${g.date}`).join("; ")}`);
  lines.push("Use this to make recommendations personal and to avoid suggesting shows they already have. Do not read it back to them.");
  return lines.join("\n");
}

/**
 * The model's reply, ready for the page: footnote markers such as " [5]" or "[1][4]" dropped
 * (their sources are not shown), control characters removed, paragraphs kept, at most 4000
 * characters. The page still treats the text as untrusted.
 */
function cleanReply(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\s*(?:\[\d{1,2}(?:,\s*\d{1,2})*\])+/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 4000)
    .trim();
}

module.exports = { MAX_MESSAGES, MAX_CHARS, cleanConversation, cleanPlace, cleanHistory, historyForPrompt, cleanReply };
