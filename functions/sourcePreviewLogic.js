// "Try it": read a venue's calendar address once and say what the reader could make of it,
// without saving anything (docs/superpowers/specs/2026-12-06-region-admin-design.md, 2.3).
//
// It is given a `get` that already minds its manners (names itself, obeys robots.txt, waits
// between requests) and already refuses addresses that are not public websites. What it
// returns is only what the readers recognised: titles, dates and room names. Never the page.
//
// Tests: tests/unit/source-preview.test.ts, on made-up pages.

const reader = require("./venueReader");

/** Show pages read for one try. Enough to tell whether they carry show data. */
const PREVIEW_PAGES = 5;
const SAMPLE = 5;
const MAX_GROUPS = 6;

/** A raw show as an admin sees it in the result. */
function sampleOf(raw, timeZone) {
  const local = reader.localParts(raw.start, timeZone);
  return { title: raw.title, day: local.day, time: raw.hasTime ? local.time : null, place: raw.locationName || "" };
}

/** The room names a set of shows gives, most used first: [{ name, count }]. */
function placesOf(raws) {
  const counts = new Map();
  for (const raw of raws) {
    const name = raw.locationName || "";
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 12);
}

/**
 * Where a page's links to its own site go, grouped by folder: [{ prefix, count }]. Offered to
 * the admin as likely places for show pages, so nobody has to work out an address by hand.
 * Every folder above a page is counted, so both "/shows/" and "/shows/2026/" can be offered.
 * Only folders holding three or more different pages are listed, and a folder is left out
 * when one folder inside it holds all the same pages.
 */
function linkGroups(html, pageUrl) {
  const page = new URL(pageUrl);
  const groups = new Map();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)) {
    const abs = reader.safeLink(m[1], pageUrl);
    if (!abs) continue;
    const url = new URL(abs);
    if (url.origin !== page.origin) continue;
    const parts = url.pathname.split("/").filter(Boolean);
    for (let depth = 1; depth < parts.length && depth <= 4; depth += 1) {
      const prefix = `${url.origin}/${parts.slice(0, depth).join("/")}/`;
      if (!groups.has(prefix)) groups.set(prefix, new Set());
      groups.get(prefix).add(url.pathname);
    }
  }
  const counted = [...groups].map(([prefix, pages]) => ({ prefix, count: pages.size })).filter((g) => g.count >= 3);
  return counted
    .filter((g) => !counted.some((inner) => inner.prefix !== g.prefix && inner.prefix.startsWith(g.prefix) && inner.count === g.count))
    .sort((a, b) => b.count - a.count || a.prefix.localeCompare(b.prefix))
    .slice(0, MAX_GROUPS);
}

const eventsIn = (html, url, timeZone) => reader.extractJsonLd(html).filter(reader.isEvent).map((x) => reader.fromJsonLd(x, url, timeZone)).filter(Boolean);

/**
 * Try one address.
 *   get(url): fetches a page as text; throws with a message when it cannot.
 *   linkPrefix: where the show pages are, if the admin has said.
 * Returns:
 *   kind      which reader worked: "jsonld-list", "jsonld-pages", "event-data", "squarespace",
 *             or null
 *   found     how many shows (jsonld-list, squarespace) or show pages (jsonld-pages) there are
 *   sample    the first few shows: { title, day, time, place }
 *   places    the room names the shows give, with counts
 *   groups    folders the page links into, for choosing where the show pages are
 *   pagesRead, unrecognised   for jsonld-pages: show pages read for this try, and how many
 *                             carried no show data
 *   upcoming  how many of the shows read are still to come
 */
async function previewSource({ url, linkPrefix = "", get, now = new Date(), timeZone, allowOrigins = [] }) {
  const html = await get(url);
  const groups = linkGroups(html, url);
  const result = (kind, raws, extra = {}) => ({
    kind,
    found: raws.length,
    sample: raws.slice(0, SAMPLE).map((raw) => sampleOf(raw, timeZone)),
    places: placesOf(raws),
    upcoming: raws.filter((raw) => raw.start.getTime() > now.getTime() - 6 * 3600 * 1000).length,
    groups,
    pagesRead: 1,
    unrecognised: 0,
    ...extra,
  });

  if (linkPrefix) {
    const links = reader.extractLinksByPrefix(html, url, linkPrefix, { allowOrigins });
    // Try pages that are not plainly over, when the addresses say so.
    const ahead = links.filter((link) => !reader.pastByAddress(link, now, timeZone));
    const raws = [];
    let pagesRead = 1;
    let unrecognised = 0;
    let byBlock = 0;
    for (const link of (ahead.length ? ahead : links).slice(0, PREVIEW_PAGES)) {
      pagesRead += 1;
      let found = [];
      try {
        const page = await get(link);
        found = eventsIn(page, link, timeZone);
        if (!found.length) {
          // No schema.org data as served: a block of show details, as The Camel's pages have.
          const raw = reader.fromEventDataPage(page, link, timeZone);
          if (raw) { found = [raw]; byBlock += 1; }
        }
      } catch {
        found = [];
      }
      if (found.length) raws.push(...found); else unrecognised += 1;
    }
    // Pages were found and at least one carried show details: this reader works. Schema.org
    // data is preferred where both are found.
    if (raws.length) return result(byBlock === raws.length ? "event-data" : "jsonld-pages", raws, { found: links.length, pagesRead, unrecognised });
    return result(null, [], { found: links.length, pagesRead, unrecognised });
  }

  const onPage = eventsIn(html, url, timeZone);
  if (onPage.length) return result("jsonld-list", onPage);

  if (/squarespace/i.test(html)) {
    try {
      const jsonUrl = new URL(url);
      jsonUrl.searchParams.set("format", "json");
      const shows = reader.fromSquarespace(JSON.parse(await get(jsonUrl.toString())), url);
      if (shows.length) return result("squarespace", shows, { pagesRead: 2 });
    } catch {
      // Not readable that way (many Squarespace sites forbid it in robots.txt). Fall through.
    }
  }

  return result(null, []);
}

module.exports = { previewSource, linkGroups, placesOf, PREVIEW_PAGES };
