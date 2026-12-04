// Where to buy tickets for an event that came without a link. It used to run in the browser,
// which put the Perplexity key in the site and fired a paid lookup for every card on the feed.
// Now it runs here, for a signed-in person, for one event at a time.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { perplexityKey, askPerplexity } = require("./services");
const { requireUser, spend, cleanText, isoDay, normalize, cacheId, safeUrl, APP_CHECK, noteAppCheck } = require("./shared");
const { DAY_MS } = require("./briefingCache");

if (getApps().length === 0) initializeApp();

/** Ticket lookups one person may start in a day. */
const DAILY_LOOKUPS = 60;
const FOUND_MS = 7 * DAY_MS;
const MISS_MS = 2 * DAY_MS;

const millis = (value) => (value && typeof value.toMillis === "function" ? value.toMillis() : 0);

/** The first usable web address in a reply, or null. Never a link back to the search service. */
function ticketLinkFrom(reply) {
  const text = String(reply || "").trim();
  if (!text || /^none\b/i.test(text)) return null;
  for (const candidate of text.match(/https?:\/\/[^\s<>()"'\]]+/g) || []) {
    const url = safeUrl(candidate.replace(/[.,;:!?]+$/, ""));
    if (url && !/(^|\.)perplexity\.ai$/i.test(new URL(url).hostname)) return url;
  }
  return null;
}

exports.findTicketUrl = onCall(
  { ...APP_CHECK, region: "us-east1", secrets: [perplexityKey], timeoutSeconds: 45, memory: "256MiB", maxInstances: 5 },
  async (request) => {
    noteAppCheck(request, "findTicketUrl");
    const uid = requireUser(request, "look up tickets");
    const data = request.data ?? {};
    const artistName = cleanText(data.artistName, 120);
    const venueName = cleanText(data.venueName, 120);
    const eventDate = isoDay(data.eventDate);
    if (!normalize(artistName) || !normalize(venueName) || !eventDate) {
      throw new HttpsError("invalid-argument", "An artist, a venue and a date (YYYY-MM-DD) are required.");
    }

    const db = getFirestore();
    const ref = db.collection("ticketLinks").doc(cacheId("tickets", artistName, venueName, eventDate));
    const cached = (await ref.get()).data();
    if (cached) {
      const age = Date.now() - millis(cached.searchedAt);
      if (cached.url && age < FOUND_MS) return { url: safeUrl(cached.url), cached: true };
      if (!cached.url && age < MISS_MS) return { url: null, cached: true };
    }

    await spend(db, uid, "tickets", DAILY_LOOKUPS);
    const when = new Date(`${eventDate}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
    try {
      const reply = await askPerplexity({
        max_tokens: 256,
        temperature: 0.1,
        messages: [
          {
            role: "system",
            content: "You find ticket purchase URLs for live music events. Return ONLY a single valid URL where tickets can be purchased. Prefer the venue's own website or its official ticketing partner. If you cannot find one, respond with exactly NONE.",
          },
          { role: "user", content: `Find a URL to buy tickets for: ${artistName} at ${venueName} on ${when}` },
        ],
      }, "findTicketUrl");
      const url = ticketLinkFrom(reply.choices?.[0]?.message?.content);
      await ref.set({ url, artistName, venueName, eventDate, searchedAt: FieldValue.serverTimestamp() });
      return { url, cached: false };
    } catch (err) {
      console.error("findTicketUrl error:", err.message);
      return { url: null, cached: false };
    }
  }
);

exports.ticketLinkFrom = ticketLinkFrom;
