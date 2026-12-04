// Pieces every function uses: who is asking, how much they have used today, and cleaning what
// the caller sends before it goes into a prompt, a cache key or a URL. No network here.
// Tests: tests/unit/functions-shared.test.ts.

const crypto = require("node:crypto");
const { HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");

/**
 * App Check, which lets only the real app call these functions.
 *   "monitor": calls are checked and those without a valid App Check token are logged, not refused.
 *   "enforce": they are refused. Never under the emulator, which cannot make real tokens.
 */
const APP_CHECK_MODE = "monitor";

/** Options every callable function takes, so App Check is switched on or off in one place. */
const APP_CHECK = { enforceAppCheck: APP_CHECK_MODE === "enforce" && process.env.FUNCTIONS_EMULATOR !== "true" };

/** Log a call that came without a valid App Check token, so monitoring shows who would be refused. */
function noteAppCheck(request, name) {
  if (request && request.app) return;
  logger.warn(`app check: ${name} called without a valid App Check token`, { mode: APP_CHECK_MODE, signedIn: Boolean(request && request.auth) });
}

/** The signed-in user's id, or an error saying sign-in is needed. */
function requireUser(request, what = "do that") {
  const uid = request && request.auth && request.auth.uid;
  if (!uid) throw new HttpsError("unauthenticated", `Sign in to ${what}.`);
  return uid;
}

/** The signed-in user's id, or null for a guest. */
function userOf(request) {
  return (request && request.auth && request.auth.uid) || null;
}

/** Today in UTC, "YYYY-MM-DD". */
function today(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/**
 * What a person has used today after spending `count` more of `kind`, or null when that would
 * go over `limit`. Pure: the caller reads and writes the record.
 */
function nextUsage(record, kind, count, limit, day) {
  const counts = record && record.day === day && record.counts && typeof record.counts === "object" ? record.counts : {};
  const used = Number(counts[kind]) || 0;
  if (used + count > limit) return null;
  return { day, counts: { ...counts, [kind]: used + count } };
}

/**
 * Count `count` uses of `kind` against the person's daily allowance, in `usage/{uid}`, which no
 * client can read or write. Throws when the allowance is used up.
 */
async function spend(db, uid, kind, limit, count = 1) {
  if (count <= 0) return;
  const ref = db.collection("usage").doc(uid);
  const day = today();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const next = nextUsage(snap.exists ? snap.data() : null, kind, count, limit, day);
    if (!next) throw new HttpsError("resource-exhausted", "That is the limit for today. Try again tomorrow.");
    tx.set(ref, next);
  });
}

/**
 * Text from a caller, made safe to put in a prompt: control characters and line breaks become
 * spaces, runs of spaces become one, and it is cut to `max` characters. Not a string gives "".
 */
function cleanText(value, max) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

/** A short label such as a genre or tag: letters, digits, spaces and a little punctuation. */
function cleanLabel(value, max) {
  return cleanText(value, max).replace(/[^\p{L}\p{N} &'.\-/+]/gu, "").trim();
}

/** Up to `maxItems` labels from a caller's list, without empties or repeats. */
function cleanLabels(value, maxItems, maxLength) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const label = cleanLabel(item, maxLength);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** "YYYY-MM-DD" when the value is a real calendar day, else "". */
function isoDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

/** A name reduced for matching: accents and punctuation dropped, any script kept. */
function normalize(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/** A Firestore document id for a cache entry, made from the things that decide its content. */
function cacheId(...parts) {
  return crypto.createHash("sha256").update(parts.map(normalize).join("|")).digest("hex").slice(0, 40);
}

/**
 * A web address that is safe to show as a link or picture: https (or http), a real host name,
 * no spaces, no user name or password, not an IP address, at most 500 characters. Else null.
 */
function safeUrl(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 500 || /\s/.test(text)) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname;
  if (!host.includes(".") || /^[\d.]+$/.test(host) || host.startsWith("[") || host === "localhost") return null;
  return url.toString();
}

module.exports = {
  APP_CHECK, APP_CHECK_MODE, noteAppCheck,
  requireUser, userOf, today, nextUsage, spend, cleanText, cleanLabel, cleanLabels, isoDay, normalize, cacheId, safeUrl,
};

/**
 * The JSON object in a model's reply, with any code fences around it removed. Throws when there
 * is none.
 */
function parseJsonReply(content) {
  let text = String(content || "").trim();
  if (text.includes("```")) text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The reply held no JSON object.");
  return JSON.parse(text.slice(start, end + 1));
}

/** A sentence or two from a model, kept as text: footnote marks like [1] removed, cut to `max`. */
function cleanProse(value, max) {
  return cleanText(typeof value === "string" ? value.replace(/\s*\[\d+\]/g, "") : "", max);
}

/** A list of short strings from a model, cut to `maxItems` of `maxLength` each. */
function cleanProseList(value, maxItems, maxLength) {
  return Array.isArray(value) ? value.map((v) => cleanProse(v, maxLength)).filter(Boolean).slice(0, maxItems) : [];
}

module.exports.parseJsonReply = parseJsonReply;
module.exports.cleanProse = cleanProse;
module.exports.cleanProseList = cleanProseList;
