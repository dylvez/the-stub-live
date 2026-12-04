// The venue briefing on a venue's page: what it is like and how to go.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { perplexityKey, askPerplexity } = require("./services");
const { userOf, cleanText, cleanLabel, cleanProse, cleanProseList, normalize, cacheId, parseJsonReply, APP_CHECK, noteAppCheck } = require("./shared");
const { cachedOrGenerate } = require("./briefingCache");

if (getApps().length === 0) initializeApp();

/** Shared with the artist and event briefings: new briefings one person may start in a day. */
const DAILY_BRIEFINGS = 40;

const SYSTEM_PROMPT = `You are a knowledgeable live music venue guide. Given information about a music venue, produce a JSON object (no markdown, no code fences) with these fields:
- overview: A 2-3 sentence overview of the venue, its history, and what makes it special for live music. Be specific and informative.
- atmosphere: A 1-2 sentence description of the vibe and atmosphere concert-goers can expect.
- tips: An array of 2-3 short practical tips for attending shows at this venue (parking, best spots, food/drink, etc.)

Respond with raw JSON only. No explanation, no markdown fences.`;

/** The prompt, from short checked fields only. Free text from the caller is never used. */
function buildUserPrompt({ venueName, venueCity, venueState, venueType }) {
  const lines = [`Venue: ${venueName}`];
  lines.push(`City: ${venueCity}${venueState ? `, ${venueState}` : ""}`);
  if (venueType) lines.push(`Type: ${venueType}`);
  lines.push("\nWrite a venue briefing as described in the system prompt.");
  return lines.join("\n");
}

/** The key this briefing had before, when it can still be found under it. */
function oldKey(venueName, venueCity) {
  const ascii = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const v = ascii(venueName);
  const c = ascii(venueCity);
  return v && c ? `${v}_${c}`.slice(0, 300) : "";
}

exports.generateVenueBriefing = onCall(
  { ...APP_CHECK, region: "us-east1", secrets: [perplexityKey], timeoutSeconds: 60, memory: "256MiB", maxInstances: 5 },
  async (request) => {
    noteAppCheck(request, "generateVenueBriefing");
    const data = request.data ?? {};
    const venueName = cleanText(data.venueName, 120);
    const venueCity = cleanText(data.venueCity, 60);
    if (!normalize(venueName) || !normalize(venueCity)) throw new HttpsError("invalid-argument", "A venue and its city are required.");
    const fields = { venueName, venueCity, venueState: cleanText(data.venueState, 40), venueType: cleanLabel(data.venueType, 40) };
    const legacy = oldKey(venueName, venueCity);

    try {
      return await cachedOrGenerate({
        db: getFirestore(),
        collection: "venueBriefings",
        id: cacheId("venue", venueName, venueCity),
        legacy: legacy ? { id: legacy, matches: (d) => normalize(d.venueName) === normalize(venueName) } : null,
        uid: userOf(request),
        kind: "briefing",
        limit: DAILY_BRIEFINGS,
        record: { venueName, venueCity, venueState: fields.venueState },
        generate: async () => {
          const reply = await askPerplexity({
            max_tokens: 512,
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              { role: "user", content: buildUserPrompt(fields) },
            ],
          }, "generateVenueBriefing");
          const parsed = parseJsonReply(reply.choices?.[0]?.message?.content);
          return {
            overview: cleanProse(parsed.overview, 800),
            atmosphere: cleanProse(parsed.atmosphere, 500),
            tips: cleanProseList(parsed.tips, 3, 240),
          };
        },
      });
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      console.error("generateVenueBriefing error:", err.message);
      throw new HttpsError("unavailable", "The briefing could not be written just now.");
    }
  }
);
