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
  return {
    city: cleanText(place.city, 60),
    state: cleanText(place.state, 40),
    lat: valid ? lat : DEFAULT_PLACE.lat,
    lng: valid ? lng : DEFAULT_PLACE.lng,
  };
}

module.exports = { MAX_MESSAGES, MAX_CHARS, cleanConversation, cleanPlace };
