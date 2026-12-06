// Inviting the people you went to a show with: the three callable functions. What they do is
// in invitationsLogic.js. All three need sign-in; reading an invitation does not, and is done
// straight from the database by its id (see firestore.rules).

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getApps, initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { requireUser, APP_CHECK, noteAppCheck } = require("./shared");
const logic = require("./invitationsLogic");

if (getApps().length === 0) initializeApp();

/** Run one step, passing known refusals through and hiding anything unexpected. */
async function run(name, work) {
  try {
    return await work();
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error(`${name}: failed`, err && err.message);
    throw new HttpsError("internal", "That did not work. Try again in a moment.");
  }
}

const callerName = (request) => (request.auth && request.auth.token && request.auth.token.name) || "";

exports.createInvitation = onCall({ ...APP_CHECK, region: "us-east1", maxInstances: 10 }, async (request) => {
  noteAppCheck(request, "createInvitation");
  const uid = requireUser(request, "invite someone");
  return run("createInvitation", () => logic.createInvitation({ db: getFirestore(), Timestamp }, uid, request.data, callerName(request)));
});

exports.cancelInvitation = onCall({ ...APP_CHECK, region: "us-east1", maxInstances: 10 }, async (request) => {
  noteAppCheck(request, "cancelInvitation");
  const uid = requireUser(request, "cancel an invitation");
  return run("cancelInvitation", () => logic.cancelInvitation({ db: getFirestore() }, uid, request.data));
});

exports.acceptInvitation = onCall({ ...APP_CHECK, region: "us-east1", maxInstances: 10, memory: "512MiB" }, async (request) => {
  noteAppCheck(request, "acceptInvitation");
  const uid = requireUser(request, "add this show");
  return run("acceptInvitation", () => logic.acceptInvitation(
    { db: getFirestore(), bucket: getStorage().bucket(), Timestamp },
    uid, request.data, callerName(request),
  ));
});
