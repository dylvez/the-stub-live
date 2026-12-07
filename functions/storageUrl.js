// The web address of a file in the app's storage, in the same shape the app's own uploads get:
// a long address carrying a token, which works for anyone who has it.

/** The address for `filePath` in `bucketName`, with its download `token`. */
function downloadUrl(bucketName, filePath, token) {
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const host = emulator ? `http://${emulator}` : "https://firebasestorage.googleapis.com";
  return `${host}/v0/b/${bucketName}/o/${encodeURIComponent(filePath)}?alt=media&token=${token}`;
}

module.exports = { downloadUrl };
