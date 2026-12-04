// "Delete my account": the signed-in person deletes themselves and everything they put in the
// app. Permanent. The caller must send { confirm: "DELETE" } and must have signed in within the
// last ten minutes, so a phone left signed in cannot be used to do it.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getApps, initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { getAuth } = require("firebase-admin/auth");
const { requireUser, APP_CHECK, noteAppCheck } = require("./shared");
const { deleteAccountData, signedInRecently } = require("./deleteAccountLogic");

if (getApps().length === 0) initializeApp();

exports.deleteMyAccount = onCall(
  { ...APP_CHECK, region: "us-east1", maxInstances: 5, timeoutSeconds: 300, memory: "512MiB" },
  async (request) => {
    noteAppCheck(request, "deleteMyAccount");
    const uid = requireUser(request, "delete your account");
    if (!request.data || request.data.confirm !== "DELETE") {
      throw new HttpsError("invalid-argument", "Type DELETE to confirm.");
    }
    if (!signedInRecently(request.auth.token, Math.floor(Date.now() / 1000))) {
      throw new HttpsError("failed-precondition", "Sign in again, then delete.", { reason: "recent-login" });
    }
    try {
      const done = await deleteAccountData(
        { db: getFirestore(), bucket: getStorage().bucket(), auth: getAuth(), FieldValue },
        uid,
      );
      console.log("deleteMyAccount: done", JSON.stringify(done));
      return { deleted: true };
    } catch (err) {
      console.error("deleteMyAccount: stopped part-way", err && err.message);
      throw new HttpsError("internal", "Deleting stopped part-way. Try again; what is already gone stays gone.");
    }
  },
);
