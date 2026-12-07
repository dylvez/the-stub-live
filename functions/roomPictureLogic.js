// A picture for a room: the venue's own image on its cards and its page, in place of one of
// the app's generic prints. Set by a region's admins, from the admin.
//
//   regions/{regionId}/rooms/{roomKey}.image = { url, storageRef, credit, sourceUrl, setAt }
//
// Room records are for admins only, so the picture's address and credit are also copied onto
// each of the room's stored shows (`venueImage`, `venueImageCredit`, `venueImageSource`),
// where the app reads them. The reader copies them again on every read (venueReader.js, toRecord).
//
// The file comes through this function, never straight from the browser to storage, so the
// same checks as every other admin change apply: who is asking, what was sent, and a line in
// the log. Tests: tests/unit/room-picture.test.ts and tests/rules/room-picture.test.ts.

const crypto = require("node:crypto");
const { cleanText, safeUrl } = require("./shared");
const admin = require("./regionAdminLogic");
const { NotValid, Missing } = admin;
const { downloadUrl } = require("./storageUrl");

/** The largest picture taken, after the browser has shrunk it. */
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_CREDIT = 120;

/** What kind of picture these bytes are, by their first bytes: never by what the sender says. */
function sniffImage(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { contentType: "image/jpeg", ext: "jpg" };
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { contentType: "image/png", ext: "png" };
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return { contentType: "image/webp", ext: "webp" };
  return null;
}

/**
 * The picture and its details as sent, checked. Returns { bytes, contentType, ext, credit,
 * sourceUrl }. The credit is required: a venue's picture is always someone's.
 */
function validPicture(input) {
  const data = input && typeof input === "object" ? input : {};
  const credit = cleanText(data.credit, MAX_CREDIT);
  if (!credit) throw new NotValid("Say whose picture it is: who took it, or who gave it to you.");
  let sourceUrl = null;
  if (typeof data.sourceUrl === "string" && data.sourceUrl.trim()) {
    sourceUrl = safeUrl(data.sourceUrl);
    if (!sourceUrl) throw new NotValid("The address where the picture came from is not a web address. Leave it empty if there is none.");
  }
  if (typeof data.data !== "string" || !data.data) throw new NotValid("Choose a picture first.");
  // Base64 grows a file by a third. Refuse before decoding anything far too large.
  if (data.data.length > MAX_BYTES * 1.4) throw new NotValid("That picture is too large. Choose a smaller one.");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data.data)) throw new NotValid("That file could not be read as a picture.");
  const bytes = Buffer.from(data.data, "base64");
  if (bytes.length > MAX_BYTES) throw new NotValid("That picture is too large. Choose a smaller one.");
  const kind = sniffImage(bytes);
  if (!kind) throw new NotValid("That file is not a JPEG, PNG or WebP picture.");
  return { bytes, ...kind, credit, sourceUrl };
}

/** Copy a room's picture (or its absence) onto every stored show of that room, in the app and on trial. */
async function stampShows(db, regionId, roomKey, image) {
  let stamped = 0;
  for (const collection of ["venueEvents", "trialEvents"]) {
    const shows = await db.collection(collection).where("venueKey", "==", roomKey).get();
    const mine = shows.docs.filter((doc) => !doc.data().regionId || doc.data().regionId === regionId);
    for (let i = 0; i < mine.length; i += 200) {
      const batch = db.batch();
      for (const doc of mine.slice(i, i + 200)) {
        batch.update(doc.ref, {
          venueImage: image ? image.url : null,
          venueImageCredit: image ? image.credit : null,
          venueImageSource: (image && image.sourceUrl) || null,
        });
      }
      await batch.commit();
    }
    stamped += mine.length;
  }
  return stamped;
}

async function deleteFile(bucket, storageRef, regionId, roomKey) {
  // Only ever a file this code put there, under this room's own folder.
  if (typeof storageRef !== "string" || !storageRef.startsWith(`regions/${regionId}/rooms/${roomKey}/`)) return;
  try {
    await bucket.file(storageRef).delete();
  } catch {
    // Already gone, or storage is unreachable: the record is what matters.
  }
}

async function roomOf(db, uid, regionId, roomKey) {
  await admin.roleIn(db, uid, regionId);
  const { ref } = await admin.editableRegion(db, regionId);
  if (typeof roomKey !== "string" || !/^[a-z0-9][a-z0-9.-]{0,79}$/.test(roomKey)) throw new Missing();
  const roomRef = ref.collection("rooms").doc(roomKey);
  const snap = await roomRef.get();
  if (!snap.exists) throw new Missing();
  return { roomRef, room: snap.data() };
}

const loggable = (image) => (image ? { credit: image.credit, sourceUrl: image.sourceUrl || null, file: image.storageRef } : null);

/**
 * Set a room's picture, replacing any it has. `tools` is { db, bucket }; `deps` is
 * { now, toTimestamp }, as for the other admin actions.
 */
async function setRoomPicture(tools, uid, { regionId, roomKey, picture }, deps) {
  const { db, bucket } = tools;
  const { roomRef, room } = await roomOf(db, uid, regionId, roomKey);
  const valid = validPicture(picture);
  const now = deps.now();
  const storageRef = `regions/${regionId}/rooms/${roomKey}/picture-${now.getTime()}.${valid.ext}`;
  const token = crypto.randomUUID();
  await bucket.file(storageRef).save(valid.bytes, {
    resumable: false,
    contentType: valid.contentType,
    metadata: { cacheControl: "public, max-age=31536000, immutable", metadata: { firebaseStorageDownloadTokens: token } },
  });
  const image = { url: downloadUrl(bucket.name, storageRef, token), storageRef, credit: valid.credit, sourceUrl: valid.sourceUrl, setAt: deps.toTimestamp(now) };
  await roomRef.update({ image });
  const shows = await stampShows(db, regionId, roomKey, image);
  if (room.image) await deleteFile(bucket, room.image.storageRef, regionId, roomKey);
  await admin.logger(db, deps, uid, regionId)(room.image ? "room picture changed" : "room picture set", roomKey, loggable(room.image), loggable(image));
  return { url: image.url, shows };
}

/** Take a room's picture away. Its cards go back to one of the app's prints. */
async function removeRoomPicture(tools, uid, { regionId, roomKey }, deps) {
  const { db, bucket } = tools;
  const { roomRef, room } = await roomOf(db, uid, regionId, roomKey);
  if (!room.image) return { removed: false, shows: 0 };
  await roomRef.update({ image: null });
  const shows = await stampShows(db, regionId, roomKey, null);
  await deleteFile(bucket, room.image.storageRef, regionId, roomKey);
  await admin.logger(db, deps, uid, regionId)("room picture removed", roomKey, loggable(room.image), null);
  return { removed: true, shows };
}

module.exports = { MAX_BYTES, sniffImage, validPicture, stampShows, setRoomPicture, removeRoomPicture };
