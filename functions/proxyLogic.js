// The setlist.fm pass-through function: which requests it forwards, and a per-caller rate limit.
// Pure: no network. Tests: tests/unit/functions-shared.test.ts.

const MAX_VALUE = 200;
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SETLISTFM = [
  { path: /^\/rest\/1\.0\/search\/setlists$/, params: ["artistName", "artistMbid", "venueName", "venueId", "cityName", "cityId", "stateCode", "countryCode", "date", "year", "tourName", "p"] },
  { path: /^\/rest\/1\.0\/artist\/([^/]+)\/setlists$/, check: (m) => MBID.test(m[1]), params: ["p"] },
];

/**
 * The request to send on, or null when it is not one the app makes. Only known paths and
 * parameters pass; anything else, a caller's own key included, is dropped.
 */
function plan(rules, path, query) {
  const clean = String(path || "").replace(/\/+$/, "") || "/";
  for (const rule of rules) {
    const match = rule.path.exec(clean);
    if (!match || (rule.check && !rule.check(match))) continue;
    const params = new URLSearchParams();
    for (const name of rule.params) {
      const value = query[name];
      const one = Array.isArray(value) ? value[0] : value;
      if (typeof one !== "string" || one === "" || one.length > MAX_VALUE) continue;
      params.set(name, name === "perPage" ? String(Math.min(100, Math.max(1, Number(one) || 25))) : one);
    }
    return { path: clean, params };
  }
  return null;
}

const planSetlistfm = (path, query) => plan(SETLISTFM, path, query);

/** The part of a request path after the prefix the site's address adds, e.g. "/api/setlistfm". */
function stripPrefix(path, prefix) {
  const value = String(path || "");
  return value.startsWith(prefix) ? value.slice(prefix.length) || "/" : value;
}

/**
 * A rate limit per caller, held in this instance's memory: `max` requests in any `windowMs`.
 * Returns a function that says whether one more request from `key` is allowed now.
 */
function rateLimiter(max, windowMs, now = () => Date.now()) {
  const hits = new Map();
  return (key) => {
    const t = now();
    const recent = (hits.get(key) || []).filter((at) => t - at < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(t);
    hits.set(key, recent);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return true;
  };
}

module.exports = { planSetlistfm, stripPrefix, rateLimiter };
