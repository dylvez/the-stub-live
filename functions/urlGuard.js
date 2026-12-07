// Guarding the addresses the venue reader fetches. An admin can now type the address of a
// venue's calendar, and the server will fetch it. Left open, that is a way to make the server
// reach things it can see and the public cannot (other services on its network, the cloud's
// own metadata address). So every address is checked before each request, and again after
// every redirect:
//
//   - https only, on the standard port, with no user name or password;
//   - a public host name: not an IP address, not a single-word or internal name;
//   - the name must resolve only to public addresses.
//
// One gap is known and accepted: a name could resolve to a public address for the check and to
// a private one for the request itself. The cloud's metadata address refuses requests without
// a header this code never sends, and the reader returns only show details it recognised,
// never the page.
//
// Tests: tests/unit/url-guard.test.ts. No test resolves a real name.

const net = require("node:net");
const dns = require("node:dns").promises;

const MAX_URL = 500;
const MAX_REDIRECTS = 5;

/** Endings that never name a public site. */
const INTERNAL_ENDINGS = [".local", ".localhost", ".internal", ".intranet", ".lan", ".home", ".corp", ".test", ".example", ".invalid", ".onion", ".arpa"];

/** What to tell an admin when an address is refused. Never includes what the server found. */
class AddressRefused extends Error {
  constructor(message) {
    super(message);
    this.name = "AddressRefused";
  }
}

/**
 * The address as a URL if it is one the reader may fetch, else throws AddressRefused.
 *   allowOrigins: origins let through unchecked. Only ever set on the local emulator, for a
 *   stand-in venue site.
 */
function publicHttpsUrl(value, { allowOrigins = [] } = {}) {
  if (typeof value !== "string" || !value.trim()) throw new AddressRefused("Give the address of the venue's calendar page.");
  const text = value.trim();
  if (text.length > MAX_URL || /\s/.test(text)) throw new AddressRefused("That address is too long or has a space in it.");
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new AddressRefused("That is not a web address. It should begin with https://");
  }
  if (allowOrigins.includes(url.origin)) return url;
  if (url.protocol !== "https:") throw new AddressRefused("The address must begin with https://");
  if (url.username || url.password) throw new AddressRefused("The address must not hold a user name or password.");
  if (url.port && url.port !== "443") throw new AddressRefused("The address must not name a port.");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (net.isIP(host) || host.startsWith("[") || /^[\d.]+$/.test(host) || /^0x/i.test(host)) {
    throw new AddressRefused("The address must use the site's name, not a number.");
  }
  if (!host.includes(".") || host.length > 253 || INTERNAL_ENDINGS.some((end) => host.endsWith(end))) {
    throw new AddressRefused("That is not the address of a public website.");
  }
  return url;
}

/** Whether an IP address is one the public internet cannot reach, or should not be fetched. */
function isPrivateAddress(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateV4(ip.split(".").map(Number));
  if (kind !== 6) return true;
  const full = expandV6(ip);
  if (!full) return true;
  const first = full[0];
  if (full.every((part) => part === 0)) return true; // ::
  if (full.slice(0, 7).every((part) => part === 0) && full[7] === 1) return true; // ::1
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7, private
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10, link-local
  if ((first & 0xff00) === 0xff00) return true; // multicast
  if (first === 0x2001 && full[1] === 0x0db8) return true; // documentation
  // An IPv4 address carried inside an IPv6 one: ::ffff:a.b.c.d, ::a.b.c.d and 64:ff9b::a.b.c.d.
  const mapped = full.slice(0, 5).every((part) => part === 0) && (full[5] === 0xffff || full[5] === 0);
  const nat64 = first === 0x0064 && full[1] === 0xff9b && full.slice(2, 6).every((part) => part === 0);
  if (mapped || nat64) return isPrivateV4([full[6] >> 8, full[6] & 0xff, full[7] >> 8, full[7] & 0xff]);
  return false;
}

function isPrivateV4([a, b]) {
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 169 && b === 254) return true; // link-local, and the cloud metadata address
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && (b === 168 || b === 0)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // multicast and reserved
  return false;
}

/** An IPv6 address as eight numbers, or null. */
function expandV6(ip) {
  let text = ip.split("%")[0];
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    text = text.replace(v4[0], `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null;
  const parts = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail].map((p) => parseInt(p, 16));
  return parts.length === 8 && parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 0xffff) ? parts : null;
}

/** Throws AddressRefused unless `hostname` resolves, and only to public addresses. */
async function assertPublicHost(hostname, lookup = dns.lookup) {
  let found;
  try {
    found = await lookup(hostname, { all: true });
  } catch {
    throw new AddressRefused("That site's name could not be found.");
  }
  const addresses = (Array.isArray(found) ? found : [found]).map((a) => (typeof a === "string" ? a : a && a.address)).filter(Boolean);
  if (!addresses.length) throw new AddressRefused("That site's name could not be found.");
  if (addresses.some(isPrivateAddress)) throw new AddressRefused("That is not the address of a public website.");
}

/**
 * A fetch that checks the address first, follows redirects itself, and checks each one.
 * Takes the same arguments as fetch.
 */
function guardedFetch(fetchImpl = fetch, { lookup = dns.lookup, allowOrigins = [], maxRedirects = MAX_REDIRECTS } = {}) {
  return async (address, init = {}) => {
    let next = String(address);
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const url = publicHttpsUrl(next, { allowOrigins });
      if (!allowOrigins.includes(url.origin)) await assertPublicHost(url.hostname, lookup);
      const res = await fetchImpl(url.toString(), { ...init, redirect: "manual" });
      const location = res.status >= 300 && res.status < 400 && res.headers && res.headers.get("location");
      if (!location) return res;
      try {
        next = new URL(location, url).toString();
      } catch {
        throw new AddressRefused("The site sent the reader to an address that is not a web address.");
      }
    }
    throw new AddressRefused("The site sent the reader round in circles.");
  };
}

/**
 * Stand-in venue sites the guard lets through, and only on the local emulator: the origins in
 * VENUE_TEST_ORIGINS (functions/.env.local). A deployed function never reads it.
 */
function testOrigins(env = process.env) {
  if (env.FUNCTIONS_EMULATOR !== "true" || !env.VENUE_TEST_ORIGINS) return [];
  return env.VENUE_TEST_ORIGINS.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter((o) => /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(o));
}

module.exports = { AddressRefused, publicHttpsUrl, isPrivateAddress, assertPublicHost, guardedFetch, testOrigins, MAX_REDIRECTS };
