// The pre-show briefing on an event's page: what to expect, the venue, tips, songs to know.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { perplexityKey, askPerplexity } = require("./services");
const { userOf, cleanText, cleanLabel, cleanLabels, cleanProse, cleanProseList, isoDay, normalize, cacheId, parseJsonReply, APP_CHECK, noteAppCheck } = require("./shared");
const { cachedOrGenerate } = require("./briefingCache");

if (getApps().length === 0) initializeApp();

/** Shared with the artist and venue briefings: new briefings one person may start in a day. */
const DAILY_BRIEFINGS = 40;

const SYSTEM_PROMPT = `You are a music journalist writing a concise pre-show briefing for concert-goers.
Given information about an upcoming concert (artist, venue, date), produce a JSON object (no markdown, no code fences) with these fields:
- showPreview: 2-3 sentences about what to expect at this specific show — the artist's current tour energy, what kind of set they typically play, and why this particular show is worth attending
- venueInsight: 1-2 sentences about the venue's vibe, reputation, and what makes it a good (or interesting) place to see this type of show
- proTips: array of 2-3 short practical tips for attending (e.g. parking, best spot to stand, nearby food, what time to arrive)
- listeningGuide: array of 3-5 song titles that are essential pre-show listening — focus on songs they're likely to play live or that define their sound

Respond with raw JSON only. No explanation, no markdown fences.`;

/** The prompt, from short checked fields only. Free text from the caller is never used. */
function buildUserPrompt({ artistName, artistGenres, venueName, venueCity, venueState, venueType, eventDate }) {
  const lines = [`Artist: ${artistName}`];
  if (artistGenres.length > 0) lines.push(`Genres: ${artistGenres.join(", ")}`);
  lines.push(`Venue: ${venueName}`);
  if (venueCity) lines.push(`Location: ${venueCity}${venueState ? `, ${venueState}` : ""}`);
  if (venueType) lines.push(`Venue type: ${venueType}`);
  lines.push(`Date: ${eventDate}`);
  lines.push("\nWrite a pre-show briefing as described in the system prompt.");
  return lines.join("\n");
}

/** The key this briefing had before, when it can still be found under it. */
function oldKey(artistName, venueName, eventDate) {
  const ascii = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const a = ascii(artistName);
  const v = ascii(venueName);
  return a && v ? `${a}_${v}_${eventDate}`.slice(0, 300) : "";
}

exports.generateEventBriefing = onCall(
  { ...APP_CHECK, region: "us-east1", secrets: [perplexityKey], timeoutSeconds: 60, memory: "256MiB", maxInstances: 5 },
  async (request) => {
    noteAppCheck(request, "generateEventBriefing");
    const data = request.data ?? {};
    const artistName = cleanText(data.artistName, 120);
    const venueName = cleanText(data.venueName, 120);
    const eventDate = isoDay(data.eventDate);
    if (!normalize(artistName) || !normalize(venueName)) throw new HttpsError("invalid-argument", "An artist and a venue are required.");
    if (!eventDate) throw new HttpsError("invalid-argument", "The date must be YYYY-MM-DD.");
    const fields = {
      artistName,
      venueName,
      eventDate,
      artistGenres: cleanLabels(data.artistGenres, 5, 30),
      venueCity: cleanText(data.venueCity, 60),
      venueState: cleanText(data.venueState, 40),
      venueType: cleanLabel(data.venueType, 40),
    };
    const legacy = oldKey(artistName, venueName, eventDate);

    try {
      return await cachedOrGenerate({
        db: getFirestore(),
        collection: "eventBriefings",
        id: cacheId("event", artistName, venueName, eventDate),
        legacy: legacy ? { id: legacy, matches: (d) => d.eventDate === eventDate } : null,
        uid: userOf(request),
        kind: "briefing",
        limit: DAILY_BRIEFINGS,
        record: { artistName, venueName, eventDate },
        generate: async () => {
          const reply = await askPerplexity({
            max_tokens: 512,
            messages: [
              { role: "system", content: SYSTEM_PROMPT },
              { role: "user", content: buildUserPrompt(fields) },
            ],
          }, "generateEventBriefing");
          const parsed = parseJsonReply(reply.choices?.[0]?.message?.content);
          return {
            showPreview: cleanProse(parsed.showPreview, 800),
            venueInsight: cleanProse(parsed.venueInsight, 500),
            proTips: cleanProseList(parsed.proTips, 3, 240),
            listeningGuide: cleanProseList(parsed.listeningGuide, 5, 120),
          };
        },
      });
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      console.error("generateEventBriefing error:", err.message);
      throw new HttpsError("unavailable", "The briefing could not be written just now.");
    }
  }
);
