const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { getApps, initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { perplexityKey, ticketmasterKey, base, secretValue, askPerplexity } = require("./services");
const { requireUser, spend, APP_CHECK, noteAppCheck } = require("./shared");
const { cleanConversation, cleanPlace, cleanHistory, historyForPrompt, cleanReply } = require("./askStubLogic");

if (getApps().length === 0) initializeApp();

/** Questions one person may ask The Roadie in a day. */
const DAILY_QUESTIONS = 60;

/**
 * Fetch events from Ticketmaster with optional keyword search
 */
async function fetchTicketmasterEvents(lat, lng, radius = 50, keyword = "") {
  const now = new Date();
  const endDate = new Date(now.getTime() + 120 * 24 * 60 * 60 * 1000); // 120 days
  const startDateTime = now.toISOString().replace(/\.\d+Z$/, "Z");
  const endDateTime = endDate.toISOString().replace(/\.\d+Z$/, "Z");

  const key = secretValue(ticketmasterKey);
  if (!key) return [];
  const url = new URL(`${base("TICKETMASTER_API_BASE")}/discovery/v2/events.json`);
  url.searchParams.set("apikey", key);
  url.searchParams.set("latlong", `${lat},${lng}`);
  url.searchParams.set("radius", String(radius));
  url.searchParams.set("unit", "miles");
  url.searchParams.set("startDateTime", startDateTime);
  url.searchParams.set("endDateTime", endDateTime);
  url.searchParams.set("classificationName", "music");
  url.searchParams.set("size", "50");
  url.searchParams.set("sort", "date,asc");
  if (keyword) url.searchParams.set("keyword", keyword);

  try {
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return [];
    const data = await res.json();
    const events = data?._embedded?.events ?? [];
    return events.map((e) => {
      const artist = e._embedded?.attractions?.[0]?.name ?? e.name;
      const venue = e._embedded?.venues?.[0]?.name ?? "TBA";
      const city = e._embedded?.venues?.[0]?.city?.name ?? "";
      const date = e.dates?.start?.localDate ?? "";
      const time = e.dates?.start?.localTime ?? "";
      const genres = (e.classifications ?? [])
        .map((c) => c.genre?.name)
        .filter((g) => g && g !== "Undefined");
      const priceMin = e.priceRanges?.[0]?.min;
      const priceMax = e.priceRanges?.[0]?.max;
      const ticketUrl = e.url;
      return { artist, venue, city, date, time, genres, priceMin, priceMax, ticketUrl, source: "ticketmaster" };
    });
  } catch (err) {
    console.error("TM fetch failed:", err.message);
    return [];
  }
}

/**
 * Deduplicate events across sources by artist+date
 */
function dedupeEvents(events) {
  const seen = new Map();
  for (const e of events) {
    const key = `${e.artist.toLowerCase()}|${e.date}`;
    if (!seen.has(key)) {
      seen.set(key, e);
    } else {
      const existing = seen.get(key);
      if (!existing.ticketUrl && e.ticketUrl) existing.ticketUrl = e.ticketUrl;
      if (existing.genres.length === 0 && e.genres.length > 0) existing.genres = e.genres;
      if (!existing.priceMin && e.priceMin) {
        existing.priceMin = e.priceMin;
        existing.priceMax = e.priceMax;
      }
    }
  }
  return Array.from(seen.values());
}

/**
 * Format events into a concise text block for Claude's context
 */
function formatEventsForPrompt(events, label) {
  if (events.length === 0) return `${label}: No events found.`;
  const lines = events.map((e) => {
    const parts = [e.date, e.artist, `@ ${e.venue}`];
    if (e.city) parts.push(e.city);
    if (e.genres.length > 0) parts.push(`[${e.genres.join(", ")}]`);
    if (e.priceMin) {
      parts.push(e.priceMax && e.priceMax !== e.priceMin
        ? `$${e.priceMin}-$${e.priceMax}`
        : `$${e.priceMin}`);
    }
    return parts.join(" | ");
  });
  return `${label} (${events.length} results):\n${lines.join("\n")}`;
}

/**
 * Extract likely search keywords from the user's latest message.
 * Simple heuristic: strip common question words, keep the rest.
 */
function extractKeywords(message) {
  const stopWords = new Set([
    "when", "where", "are", "is", "the", "a", "an", "in", "at", "to", "for",
    "of", "and", "or", "my", "me", "i", "do", "does", "did", "will", "can",
    "could", "should", "would", "what", "which", "who", "how", "any", "some",
    "there", "here", "this", "that", "it", "its", "be", "been", "being",
    "have", "has", "had", "was", "were", "am", "not", "no", "but", "if",
    "with", "from", "by", "on", "about", "into", "up", "out", "so", "just",
    "than", "then", "too", "very", "also", "now", "next", "near", "nearby",
    "around", "show", "shows", "concert", "concerts", "playing", "play",
    "performing", "perform", "performance", "gig", "gigs", "event", "events",
    "tonight", "today", "tomorrow", "week", "month", "year", "live",
    "see", "watch", "go", "going", "want", "like", "love", "recommend",
    "recommendation", "suggest", "suggestion", "tell", "know", "find",
    "looking", "look", "check", "get", "got", "come", "coming",
  ]);

  const words = message.toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !stopWords.has(w));

  return words.join(" ").trim();
}

const SYSTEM_PROMPT = `You are Stub, a friendly and knowledgeable concert discovery assistant for The Stub Live app. You help users find live music shows to attend.

Your personality:
- Enthusiastic about live music but not over-the-top
- Opinionated — you have taste and aren't afraid to recommend
- Concise — keep responses to 2-3 short paragraphs max
- You speak like a knowledgeable friend, not a search engine

When recommending shows:
- ALWAYS reference the actual upcoming events data provided below — these are REAL shows with confirmed dates and venues
- Focus on what makes the artist's LIVE show special
- Mention the date and venue name so the user can find the show
- If you have TARGETED SEARCH RESULTS, prioritize those — they match what the user asked about
- If you have NEARBY UPCOMING EVENTS, use those for broader recommendations
- If asked about an artist with no results, say you don't see them on the current schedule

Today is {today}. Only recommend shows from the events listed below, dated today or later. Never
suggest a show whose date has passed, and never suggest one that is not in the list, even if you
know of it from elsewhere.

FORMAT: short paragraphs separated by a blank line, or a "- " list for several shows. Put each
act's name in **bold**. No headings, no tables, and no citation numbers like [1].

LINKING: You can link to pages within The Stub Live app using markdown links. Use these URL patterns:
- Search for an artist: [Artist Name](/search?q=Artist+Name)
- Search for a venue: [Venue Name](/search?q=Venue+Name)
When mentioning an artist or venue, make the FIRST mention a link. Don't over-link — one link per artist/venue is enough.

You're chatting with a user in {city}, {state}. Every show listed below is within {radius} miles of them, the distance they chose.

{events}`;

exports.askStub = onCall(
  {
    ...APP_CHECK,
    region: "us-east1",
    secrets: [perplexityKey, ticketmasterKey],
    timeoutSeconds: 90,
    memory: "256MiB",
    maxInstances: 5,
  },
  async (request) => {
    noteAppCheck(request, "askStub");
    const uid = requireUser(request, "ask The Roadie");
    const data = request.data ?? {};

    // Only what a conversation needs, within limits: the caller cannot add instructions.
    const messages = cleanConversation(data.messages);
    if (!messages) {
      throw new HttpsError("invalid-argument", "Send a conversation that ends with your question.");
    }
    const { city, state, lat, lng, radius } = cleanPlace(data.location);
    // Only when the person switched it on in the app: counts and names, never notes or companions.
    const history = cleanHistory(data.history);

    await spend(getFirestore(), uid, "roadie", DAILY_QUESTIONS);

    // Extract keywords from the user's latest message, stripping location words
    const latestMessage = messages[messages.length - 1].content;
    const locationWords = [city.toLowerCase(), state.toLowerCase()]
      .flatMap((w) => w.split(/\s+/))
      .filter((w) => w.length > 1)
      .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
      .filter(Boolean);
    let keywords = extractKeywords(latestMessage);
    for (const lw of locationWords) {
      keywords = keywords.replace(new RegExp(`\\b${lw}\\b`, "gi"), "").trim();
    }
    keywords = keywords.replace(/\s+/g, " ").trim().slice(0, 100);

    // Broad nearby events always; targeted searches when the question names something.
    // Both within the distance the person set, so every show suggested is one the app's own
    // pages list for them too.
    const promises = [fetchTicketmasterEvents(lat, lng, radius, "")];
    if (keywords) promises.push(fetchTicketmasterEvents(lat, lng, radius, keywords));

    const results = await Promise.all(promises);
    const nearbyEvents = results[0];
    const targetedEvents = dedupeEvents(results[1] ?? []);
    targetedEvents.sort((a, b) => a.date.localeCompare(b.date));
    const nearbyDeduped = dedupeEvents(nearbyEvents);
    nearbyDeduped.sort((a, b) => a.date.localeCompare(b.date));

    const eventSections = [];
    if (targetedEvents.length > 0) {
      eventSections.push(formatEventsForPrompt(targetedEvents, "TARGETED SEARCH RESULTS"));
    }
    eventSections.push(formatEventsForPrompt(nearbyDeduped.slice(0, 50), "NEARBY UPCOMING EVENTS"));

    const systemPrompt = SYSTEM_PROMPT
      .replace("{today}", new Date().toISOString().slice(0, 10))
      .replace("{radius}", String(radius))
      .replace("{city}", city || "your area")
      .replace("{state}", state)
      .replace("{events}", [historyForPrompt(history), ...eventSections].filter(Boolean).join("\n\n"));

    try {
      const reply = await askPerplexity(
        { max_tokens: 1024, messages: [{ role: "system", content: systemPrompt }, ...messages] },
        "askStub",
      );
      const text = cleanReply(reply.choices?.[0]?.message?.content) || "I'm not sure how to answer that. Try asking about upcoming shows!";
      return { response: text };
    } catch (err) {
      console.error("askStub error:", err.message);
      throw new HttpsError("unavailable", "The Roadie could not answer just now. Try again in a minute.");
    }
  }
);
