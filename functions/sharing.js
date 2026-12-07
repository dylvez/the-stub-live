// What the people linked on a show can see of each other's night: the function that keeps
// each person's shared page in step with their show, and the two callable functions for
// leaving a group and removing someone from it. What they do is in sharingLogic.js.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { getApps, initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { requireUser, APP_CHECK, noteAppCheck } = require("./shared");
const logic = require("./sharingLogic");

if (getApps().length === 0) initializeApp();

const tools = () => ({ db: getFirestore(), FieldValue, Timestamp });

/**
 * Runs after every write to a show. The app's first function set off by the database.
 * The database is the multi-region "nam5", and a function triggered by it has to run in
 * us-central1 (the other functions, which the app calls directly, run in us-east1).
 */
exports.mirrorSharedPage = onDocumentWritten(
  { document: "stubs/{stubId}", region: "us-central1", memory: "256MiB", maxInstances: 10, retry: false },
  async (event) => {
    const before = event.data && event.data.before.exists ? event.data.before.data() : undefined;
    const after = event.data && event.data.after.exists ? event.data.after.data() : undefined;
    // Most shows are in no group. Leave at once, before reading anything.
    if (!(before && before.groupId) && !(after && after.groupId)) return;
    try {
      await logic.mirrorPage(tools(), event.params.stubId, before, after);
    } catch (err) {
      console.error("mirrorSharedPage: failed for a show", err && err.message);
    }
  },
);

async function run(name, work) {
  try {
    return await work();
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error(`${name}: failed`, err && err.message);
    throw new HttpsError("internal", "That did not work. Try again in a moment.");
  }
}

exports.leaveGroup = onCall({ ...APP_CHECK, region: "us-east1", maxInstances: 10 }, async (request) => {
  noteAppCheck(request, "leaveGroup");
  const uid = requireUser(request, "leave");
  return run("leaveGroup", () => logic.leaveGroup(tools(), uid, request.data));
});

exports.removeFromGroup = onCall({ ...APP_CHECK, region: "us-east1", maxInstances: 10 }, async (request) => {
  noteAppCheck(request, "removeFromGroup");
  const uid = requireUser(request, "remove someone");
  return run("removeFromGroup", () => logic.removeFromGroup(tools(), uid, request.data));
});
