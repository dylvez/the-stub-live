// The outside services the functions call, and their keys. Keys live in Secret Manager, never
// in source. Set each once with `firebase functions:secrets:set <NAME>`.
//
// On the local emulator only, an address can point at a stand-in (scripts/fake-services.ts) by
// setting <SERVICE>_API_BASE in functions/.env.local. Deployed functions always use the real one.

const { defineSecret } = require("firebase-functions/params");

const perplexityKey = defineSecret("PERPLEXITY_API_KEY");
const ticketmasterKey = defineSecret("TICKETMASTER_API_KEY");
const setlistfmKey = defineSecret("SETLISTFM_API_KEY");

const REAL = {
  PERPLEXITY_API_BASE: "https://api.perplexity.ai",
  TICKETMASTER_API_BASE: "https://app.ticketmaster.com",
  SETLISTFM_API_BASE: "https://api.setlist.fm",
};

/** A service's address: the real one, or a stand-in when running on the emulator. */
function base(name) {
  if (process.env.FUNCTIONS_EMULATOR === "true" && process.env[name]) return process.env[name].replace(/\/+$/, "");
  return REAL[name];
}

/** A secret's value, or "" when it is not set (so a function can say so instead of crashing). */
function secretValue(secret) {
  try {
    return (secret.value() || "").trim();
  } catch {
    return "";
  }
}

/**
 * Ask Perplexity. Returns the parsed reply. Throws with a short message on failure; the
 * service's own error text is logged, never passed to the caller.
 */
async function askPerplexity(body, label) {
  const key = secretValue(perplexityKey);
  if (!key) throw new Error("PERPLEXITY_API_KEY is not set");
  const response = await fetch(`${base("PERPLEXITY_API_BASE")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "sonar-pro", ...body }),
    signal: AbortSignal.timeout(45000),
  });
  if (!response.ok) {
    console.error(`${label}: Perplexity answered ${response.status}`, (await response.text()).slice(0, 300));
    throw new Error(`Perplexity answered ${response.status}`);
  }
  return response.json();
}

module.exports = { perplexityKey, ticketmasterKey, setlistfmKey, base, secretValue, askPerplexity };
