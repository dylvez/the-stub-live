// The cache behind every AI briefing. Anyone, signed in or not, gets a briefing already made.
// Making a new one costs money, so it needs a signed-in person within their daily allowance.

const { FieldValue } = require("firebase-admin/firestore");
const { spend } = require("./shared");

const DAY_MS = 24 * 60 * 60 * 1000;
/** A briefing being written by another call is waited for, unless that call is this old. */
const LOCK_MS = 5 * 60 * 1000;

const millis = (value) => (value && typeof value.toMillis === "function" ? value.toMillis() : 0);

/** What a cache document holds that can be used now. */
async function readFresh(ref, maxAgeMs, matches) {
  const snap = await ref.get();
  if (!snap.exists) return {};
  const data = snap.data();
  if (matches && !matches(data)) return {};
  if (data.generating && Date.now() - millis(data.generatingAt) < LOCK_MS) return { generating: true };
  if (data.briefing && Date.now() - millis(data.generatedAt) < maxAgeMs) return { briefing: data.briefing };
  return {};
}

/**
 * A briefing from the cache, or a new one from `generate()`.
 *
 *   id       the cache document, made from what decides the briefing's content
 *   legacy   an older cache document to use if it is still fresh: { id, matches(data) }
 *   uid      the caller, or null for a guest
 *   kind     what the daily allowance counts, e.g. "briefing"
 *   record   fields stored beside the briefing, e.g. the name it is about
 */
async function cachedOrGenerate({ db, collection, id, legacy, uid, kind, limit, maxAgeMs = 30 * DAY_MS, generate, record = {} }) {
  const ref = db.collection(collection).doc(id);
  const current = await readFresh(ref, maxAgeMs);
  if (current.briefing) return { briefing: current.briefing, cached: true };
  if (current.generating) return { status: "generating" };
  if (legacy && legacy.id && legacy.id !== id) {
    const old = await readFresh(db.collection(collection).doc(legacy.id), maxAgeMs, legacy.matches);
    if (old.briefing) return { briefing: old.briefing, cached: true };
  }
  if (!uid) return { briefing: null, signInToGenerate: true };

  await spend(db, uid, kind, limit);
  await ref.set({ generating: true, generatingAt: FieldValue.serverTimestamp() }, { merge: true });
  try {
    const briefing = await generate();
    await ref.set({ ...record, briefing, generatedAt: FieldValue.serverTimestamp(), generating: false, generatingAt: null });
    return { briefing, cached: false };
  } catch (err) {
    await ref.set({ generating: false, generatingAt: null }, { merge: true }).catch(() => {});
    throw err;
  }
}

/** A document id from an older version, only when it is a plain id Firestore can use. */
function legacyId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value) ? value : "";
}

module.exports = { DAY_MS, cachedOrGenerate, legacyId };
