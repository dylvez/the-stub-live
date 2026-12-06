// A photo for an artist that has none, found with Perplexity's image search.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { perplexityKey, askPerplexity } = require("./services");
const { userOf, cleanText, normalize, cacheId, safeUrl, spend, APP_CHECK, noteAppCheck } = require("./shared");
const { DAY_MS, legacyId } = require("./briefingCache");

if (getApps().length === 0) initializeApp();

/** New image searches one person may start in a day. */
const DAILY_SEARCHES = 40;
/** A search that found nothing is not repeated for this long. */
const MISS_MS = 7 * DAY_MS;

/**
 * Pick the best image from Perplexity's images array.
 * Prefers larger images and known reliable CDNs.
 */
function pickBestImage(all) {
  // Pictures hosted by Last.fm are left out: the app no longer uses Last.fm for anything.
  const images = Array.isArray(all) ? all.filter((img) => !/last\.?fm|audioscrobbler/i.test((img && img.image_url) || "")) : [];
  if (images.length === 0) return null;

  // Score each image
  const scored = images.map((img) => {
    let score = 0;
    const url = (img.image_url || "").toLowerCase();
    const w = img.width || 0;
    const h = img.height || 0;

    // Prefer larger images
    score += Math.min(w * h, 2000000) / 10000; // cap at ~2MP

    // Prefer known reliable CDNs
    if (url.includes("upload.wikimedia.org")) score += 50;
    if (url.includes("bcbits.com")) score += 30; // Bandcamp
    if (url.includes("discogs")) score += 30;

    // Penalize tiny images (icons, thumbnails)
    if (w > 0 && w < 150) score -= 50;
    if (h > 0 && h < 150) score -= 50;

    // Penalize social media CDNs (often restricted/ephemeral)
    if (url.includes("instagram") || url.includes("fbcdn")) score -= 30;

    return { ...img, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0];
}

const millis = (value) => (value && typeof value.toMillis === "function" ? value.toMillis() : 0);

/** A cached answer that can be used now: { imageUrl } (possibly null), or undefined. */
function usable(data) {
  if (!data) return undefined;
  if (data.imageUrl) return { imageUrl: safeUrl(data.imageUrl) };
  if (data.searchedAt && Date.now() - millis(data.searchedAt) < MISS_MS) return { imageUrl: null };
  return undefined;
}

exports.searchArtistImage = onCall(
  { ...APP_CHECK, region: "us-east1", secrets: [perplexityKey], timeoutSeconds: 30, memory: "256MiB", maxInstances: 5 },
  async (request) => {
    noteAppCheck(request, "searchArtistImage");
    const data = request.data ?? {};
    const artistName = cleanText(data.artistName, 120);
    if (!normalize(artistName)) throw new HttpsError("invalid-argument", "An artist name is required.");

    const db = getFirestore();
    // Kept under the name it is about, so a caller cannot file one artist's photo under another's id.
    const ref = db.collection("artistImages").doc(cacheId("image", artistName));
    const current = usable((await ref.get()).data());
    if (current) return { ...current, cached: true };
    const oldId = legacyId(data.artistId);
    if (oldId) {
      const old = (await db.collection("artistImages").doc(oldId).get()).data();
      if (old && normalize(old.artistName) === normalize(artistName)) {
        const found = usable(old);
        if (found) return { ...found, cached: true };
      }
    }

    const uid = userOf(request);
    if (!uid) return { imageUrl: null, signInToGenerate: true };
    await spend(db, uid, "image", DAILY_SEARCHES);

    try {
      const reply = await askPerplexity({
        max_tokens: 128,
        temperature: 0.1,
        return_images: true,
        messages: [
          { role: "system", content: "You are a music image researcher. Find photos of the requested music artist." },
          { role: "user", content: `${artistName} artist images press photos band photo` },
        ],
      }, "searchArtistImage");
      const best = pickBestImage((reply.images || []).filter((img) => safeUrl(img && img.image_url)));
      const imageUrl = best ? safeUrl(best.image_url) : null;
      await ref.set({
        imageUrl,
        source: best ? safeUrl(best.origin_url) : null,
        artistName,
        searchedAt: FieldValue.serverTimestamp(),
      });
      return { imageUrl, cached: false };
    } catch (err) {
      console.error("searchArtistImage error:", err.message);
      return { imageUrl: null, cached: false };
    }
  }
);
