// The record of what admins change (adminLog/{id}). Every admin action that changes data
// writes one line here, from the function that makes the change, so nothing in the admin
// changes data without a trace. R1 has no such actions yet; this is here for R2 to use.

const MAX_TEXT = 200;
const MAX_VALUE_BYTES = 4000;

/** A value small enough to store beside a log line, or a note that it was too large. */
function loggable(value) {
  if (value === undefined) return null;
  const text = JSON.stringify(value);
  return text.length <= MAX_VALUE_BYTES ? value : { tooLargeToLog: true, bytes: text.length };
}

/** One line for the log. Throws if it does not say who, where and what. */
function logEntry({ by, regionId, action, target, before, after }, now) {
  for (const [name, value] of Object.entries({ by, regionId, action, target })) {
    if (typeof value !== "string" || !value.trim()) throw new Error(`An admin log line needs "${name}".`);
  }
  return {
    by,
    regionId,
    action: action.slice(0, MAX_TEXT),
    target: target.slice(0, MAX_TEXT),
    before: loggable(before),
    after: loggable(after),
    at: now,
  };
}

/** Write one line. toTimestamp turns a Date into the database's own timestamp. */
async function writeAdminLog(db, entry, { now = new Date(), toTimestamp }) {
  const line = logEntry(entry, now);
  const ref = db.collection("adminLog").doc();
  await ref.set({ ...line, at: toTimestamp(line.at) });
  return ref.id;
}

module.exports = { logEntry, writeAdminLog };
