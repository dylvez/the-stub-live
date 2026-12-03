// Apple Music: the parts that need no network and no Firebase, so they can be tested.
// Used by appleMusic.js. Tests: tests/unit/apple-music.test.ts.

const crypto = require("node:crypto");

const MAX_TRACKS = 50;
/** A song that was not found is looked up again after this long. */
const MISS_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOKEN_LIFE_SECONDS = 12 * 60 * 60;

/** A name reduced to letters and digits, so small differences in typing do not matter. */
function norm(text) {
  return String(text || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "") // accents
    .toLowerCase()
    .replace(/\s*[([].*?[)\]]/g, "") // "(Live)", "[feat. X]"
    .replace(/^the\s+/, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function base64url(input) {
  return Buffer.from(input).toString("base64url");
}

/** The private key as PEM text, whether it was stored with real line breaks or with "\n". */
function readPrivateKey(raw) {
  const text = String(raw || "").trim().replace(/\\n/g, "\n");
  return text.includes("BEGIN") ? text : "";
}

/**
 * A MusicKit developer token: an ES256 JWT signed with the MusicKit key, good for 12 hours.
 * `now` is in seconds.
 */
function mintToken({ teamId, keyId, privateKey, now }) {
  const pem = readPrivateKey(privateKey);
  if (!teamId || !keyId || !pem) throw new Error("Apple Music is not set up.");
  const exp = now + TOKEN_LIFE_SECONDS;
  const head = base64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const body = base64url(JSON.stringify({ iss: teamId, iat: now, exp }));
  const signature = crypto.sign("sha256", Buffer.from(`${head}.${body}`), { key: pem, dsaEncoding: "ieee-p1363" });
  return { token: `${head}.${body}.${base64url(signature)}`, exp };
}

/** One track from a request, trimmed to safe lengths. Returns null when it has no title. */
function cleanTrack(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const title = text(raw.title, 300);
  if (!title) return null;
  return { title, artist: text(raw.artist, 200), cover: text(raw.cover, 200) };
}

/** Where a song's match is cached: one entry per storefront, artist, title and original artist. */
function cacheKey(storefront, track) {
  return `${storefront}|${norm(track.artist)}|${norm(track.title)}|${norm(track.cover)}`;
}

/** A Firestore document id for a cache key: short, and safe whatever the song is called. */
function cacheId(key) {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 40);
}

/** True when a cached answer can still be used. Found songs keep; misses are retried after a month. */
function cacheIsFresh(entry, nowMs) {
  if (!entry) return false;
  if (entry.song) return true;
  return nowMs - (entry.at || 0) < MISS_TTL_MS;
}

const NOT_THE_RECORDING = /\blive\b|remix|karaoke|instrumental|tribute|in the style of/;

/** How well a catalog song fits the artist (`who`) and title (`title`), both already normalised. */
function score(song, who, title) {
  const a = (song && song.attributes) || {};
  const artist = norm(a.artistName);
  const name = norm(a.name);
  let points = artist === who ? 10 : who && artist && (artist.includes(who) || who.includes(artist)) ? 5 : 0;
  points += name === title ? 8 : name.startsWith(title) || name.includes(title) ? 3 : 0;
  // On a tie, the studio recording beats a live album, a remix or a karaoke version.
  const extra = `${a.name || ""} ${a.albumName || ""}`.toLowerCase();
  if (name === title && !NOT_THE_RECORDING.test(extra)) points += 1;
  return points;
}

/** The best song in a page of search results, with its score. The first of equals wins. */
function best(pool, who, title) {
  let top = null;
  let topScore = -1;
  for (const song of pool || []) {
    const points = score(song, who, title);
    if (points > topScore) {
      top = song;
      topScore = points;
    }
  }
  return { song: top, score: topScore };
}

/** The title matches and the artist matches at least partly. */
const GOOD_ENOUGH = 13;

/** What the app keeps about a catalog song. */
function toSong(song) {
  const a = song.attributes || {};
  const art = (a.artwork && a.artwork.url) || "";
  return {
    appleId: String(song.id || ""),
    name: a.name || "",
    artist: a.artistName || "",
    album: a.albumName || "",
    art: art ? art.replace("{w}", "120").replace("{h}", "120") : "",
    preview: (a.previews && a.previews[0] && a.previews[0].url) || "",
    ms: a.durationInMillis || 0,
    year: String(a.releaseDate || "").slice(0, 4),
    url: a.url || "",
  };
}

/**
 * The best catalog song for a setlist entry: the performer's own recording if there is one,
 * else, for a cover, the original artist's. `search(term)` returns a page of catalog songs.
 * Returns null when nothing fits well enough.
 */
async function matchOne(track, search) {
  const title = norm(track.title);
  if (!title) return null;
  const people = [track.artist].concat(track.cover ? [track.cover] : []);
  for (const person of people) {
    const who = norm(person);
    for (const term of [`${track.title} ${person}`.trim(), track.title]) {
      const found = best(await search(term), who, title);
      if (found.song && found.score >= GOOD_ENOUGH) return toSong(found.song);
    }
  }
  return null;
}

/** Run `work` over `items`, a few at a time, keeping the order of the answers. */
async function mapLimit(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

module.exports = {
  MAX_TRACKS, MISS_TTL_MS, TOKEN_LIFE_SECONDS, GOOD_ENOUGH,
  norm, mintToken, readPrivateKey, cleanTrack, cacheKey, cacheId, cacheIsFresh, score, best, toSong, matchOne, mapLimit,
};
