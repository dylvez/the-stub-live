// The artist briefing on an artist's page: who they are and what they are like live.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { perplexityKey, askPerplexity } = require("./services");
const { userOf, cleanText, cleanLabels, cleanProse, normalize, cacheId, safeUrl, parseJsonReply, APP_CHECK, noteAppCheck } = require("./shared");
const { cachedOrGenerate, legacyId } = require("./briefingCache");

if (getApps().length === 0) initializeApp();

/** New briefings (artist, event and venue together) one person may start in a day. */
const DAILY_BRIEFINGS = 40;

const SYSTEM_PROMPT = `You are a music journalist writing concise briefings for concert-goers.
Given information about an artist, produce a JSON object (no markdown, no code fences) with these fields:
- summary: 2-3 sentence overview of who they are and what makes them compelling live
- soundDescription: 1-2 sentences describing their sonic palette and genre influences
- liveReputation: 1-2 sentences about their reputation as a live act
- forFansOf: array of 3-5 similar artist names (strings only)
- websiteUrl: the artist's official website URL (e.g. their .com domain, NOT social media links like instagram/twitter/facebook/youtube). If you cannot find one, use null.
- imageUrl: a direct URL to a high-quality photo of the artist (must be a real working image URL ending in .jpg, .jpeg, .png, or .webp, or from a known image CDN). If you cannot find one, use null.

Respond with raw JSON only. No explanation, no markdown fences.`;

/** The prompt, from short checked fields only. Free text from the caller is never used. */
function buildUserPrompt({ name, genres, tags, listenerCount }) {
  const lines = [`Artist: ${name}`];
  if (genres.length > 0) lines.push(`Genres: ${genres.join(", ")}`);
  if (tags.length > 0) lines.push(`Tags: ${tags.join(", ")}`);
  if (listenerCount !== null) lines.push(`Last.fm monthly listeners: ${listenerCount.toLocaleString("en-US")}`);
  lines.push("\nWrite a concert-goer briefing as described in the system prompt.");
  return lines.join("\n");
}

exports.generateArtistBriefing = onCall(
  { ...APP_CHECK, region: "us-east1", secrets: [perplexityKey], timeoutSeconds: 60, memory: "256MiB", maxInstances: 5 },
  async (request) => {
    noteAppCheck(request, "generateArtistBriefing");
    const data = request.data ?? {};
    const name = cleanText(data.name, 120);
    if (!name || !normalize(name)) throw new HttpsError("invalid-argument", "An artist name is required.");
    const genres = cleanLabels(data.genres, 5, 30);
    const tags = cleanLabels(data.tags, 8, 30);
    const listeners = Number(data.listenerCount);
    const listenerCount = Number.isFinite(listeners) && listeners >= 0 ? Math.round(listeners) : null;
    const oldId = legacyId(data.artistId);

    try {
      return await cachedOrGenerate({
        db: getFirestore(),
        collection: "briefings",
        // The briefing is about the name, so the name decides where it is kept. A caller cannot
        // file a briefing about one artist under another's id.
        id: cacheId("artist", name),
        legacy: oldId ? { id: oldId, matches: (d) => normalize(d.artistName) === normalize(name) } : null,
        uid: userOf(request),
        kind: "briefing",
        limit: DAILY_BRIEFINGS,
        record: { artistName: name },
        generate: async () => {
          const reply = await askPerplexity({
            max_tokens: 512,
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              { role: "user", content: buildUserPrompt({ name, genres, tags, listenerCount }) },
            ],
          }, "generateArtistBriefing");
          const parsed = parseJsonReply(reply.choices?.[0]?.message?.content);
          return {
            summary: cleanProse(parsed.summary, 800),
            soundDescription: cleanProse(parsed.soundDescription, 500),
            liveReputation: cleanProse(parsed.liveReputation, 500),
            forFansOf: cleanLabels(parsed.forFansOf, 5, 60),
            websiteUrl: safeUrl(parsed.websiteUrl),
            imageUrl: safeUrl(parsed.imageUrl),
          };
        },
      });
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      console.error("generateArtistBriefing error:", err.message);
      throw new HttpsError("unavailable", "The briefing could not be written just now.");
    }
  }
);
