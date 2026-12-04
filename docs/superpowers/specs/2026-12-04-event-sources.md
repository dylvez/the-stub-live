# Event sources: what's missing, and what could fill it

Date: 2026-12-04. Status: S1 built, including a reader for Reveler's pages (see "S1 as built"
below); not deployed. S2's "ask Reveler" route is set aside for now (Dylan: "we won't ask
reveler anything directly yet"). S1 deployed 2026-12-04. S3 live (see "S3 as built"). S4 built (see "S4 as built").

Dylan: "it's been several months since we started this, and it might be a good idea to see if
there are other more recent data enrichment opportunities for the site. for instance, one of my
favorite venues in Richmond, Reveler Experiences, is nowhere in the listings."

## What was found

**The app sees only part of Richmond.** Its shows come from the Ticketmaster Discovery API.
Ticketmaster has no record of Reveler at all. For most other local rooms, what it has is not
the venue's own sales but listings on Ticketmaster's resale marketplace (marked `tmr`), checked
2026-12-04:

| Venue | Ticketmaster upcoming | Sells through | Venue site publishes |
|---|---|---|---|
| The National | 45 (44 resale, 1 Universe) | AXS | nothing readable (AXS script) |
| Ember Music Hall | 14 (resale) | Etix (some Eventbrite) | schema.org Event data |
| The Broadberry, and Richmond Music Hall (same booker) | 9 (resale) | Etix | schema.org Event data |
| Canal Club | 9 (resale) | Tixr | schema.org Event data, 39 events on the homepage |
| The Camel | 1 (resale) | Opendate | none on its Webflow site; Opendate's event pages carry Event data |
| Reveler | none | Ticket Tailor (buytickets.at/reveler) | none (Webflow); 39 shows on its calendar, Dec 4 to Feb 26 |
| Gallery5 | none | Eventbrite | Event data, an RSS feed (33 items), an .ics per event (Squarespace) |
| Get Tight Lounge | none | Opendate | Opendate pages carry Event data; no site of its own found |
| The Tin Pan | venue known, 0 events | Eventbrite widget | none |
| Dogtown Dance Theatre | none | Ticketleap (press, not confirmed) | business info only |
| Fuzzy Cactus | none | door, sometimes Eventbrite | a stale plain-text calendar |
| Hof Garden | n/a | n/a | its domain now redirects to a gambling-spam page: likely closed, confirm |

Not verified: whether the app's Tickets button on resale-sourced shows sends people to resale
rather than to the venue's own (cheaper) sale. Worth checking on a few The National shows.

**Third-party event APIs, late 2026** (public pages and a developer's report dated 2026-11-29/30):

- Ticketmaster Discovery: open, free key; what the app uses. No Etix, AXS-primary, Tixr,
  Opendate or Ticket Tailor inventory.
- Bandsintown: 403 without a key; artist-owned keys or enterprise partnership only.
- SeatGeek: key-gated, partner-oriented. DICE: partner-only. Songkick: paid partnership.
- Eventbrite: public search shut in Dec 2019; one organisation's or venue's events only.
- Etix, Tixr, AXS, Opendate: no public discovery API found (several developer pages refused).
- Ticket Tailor: a documented API, but each box office's key is its own (Reveler's would be
  Reveler's).
- JamBase: removed from the app by Dylan's decision earlier this month; not reconsidered.
- tickets.dev: decided against (2026-12-04).
- Scraping marketplaces (Apify actors and the like): paid, fragile, against those sites' terms.

**Accessibility data.** OpenStreetMap knows 9 of these venues (Reveler included) but records
wheelchair access for only one (The National: yes). Thin for now; worth contributing to.

## Options

1. **Read the venues' own event data (recommended).** Many venues publish schema.org Event data
   in their pages, put there for search engines. A scheduled server function reads a short,
   hand-kept list of venue pages once or twice a day, takes the Event data, and stores the
   shows. The feed, artist pages and venue pages then show them beside Ticketmaster's, with
   duplicates matched by venue, day and act, and the venue's own ticket link (primary sale, not
   resale). Polite by design: honours robots.txt, names itself, a few requests a day per venue,
   links back.
   - Covers now: Broadberry, Richmond Music Hall, Ember, Canal Club, Gallery5.
   - With one more step (following the venue's links to Opendate event pages): The Camel, Get
     Tight.
   - Each venue is a list entry, so adding a new room later is a line, not a project.
   - Cost: Cloud Functions and Firestore only, negligible at this size.
2. **Reveler, specifically.** No machine-readable data anywhere public. Two routes:
   - **Ask Reveler** for an API key to its Ticket Tailor box office, ideally read-only; or ask
     them to add Event data to their Webflow pages (a small change that also helps their
     search ranking). Dylan, as a regular, is the natural person to ask.
   - **Read their calendar page** with a reader written for its layout. It works, but breaks
     whenever they redesign; it would be courteous to tell them.
3. **Check the Tickets links** on resale-sourced shows, and prefer the venue's own link when
   option 1 finds the same show.
4. **Venue accessibility**: ask Google Places for its accessibility fields (entrance, seating,
   restroom, parking) where it has them, before turning to thinner sources.

Not recommended: tickets.dev, marketplace scrapers, chasing partner-only APIs (Bandsintown,
SeatGeek, DICE, Songkick) for a one-person app.

## Decisions for Dylan

| | Decision | Recommended |
|---|---|---|
| S1 | Build option 1 (venue pages' own Event data) | Yes; start with the five that publish it, then Opendate |
| S2 | Reveler | Ask them first (key or Event data); the page reader only if they say no or don't answer |
| S3 | Check resale Tickets links | Yes, small |
| S4 | Google Places accessibility fields | Yes, small |

## S1 as built

Dylan: "build it, but we won't ask reveler anything directly yet". So Reveler is read through its
page reader (route 2b), and nothing is sent to Reveler beyond the reader's ordinary page visits.

**Server** (`functions/`):

- `venueSources.js`: the rooms (name, address, coordinates from OpenStreetMap, Ticketmaster venue
  id where there is one) and the five sources: thebroadberry.com (The Broadberry, Richmond Music
  Hall, The Camel), embermusichall.com, thecanalclub.com, gallery5arts.org, revelerexperiences.com.
  Adding a venue is an entry here.
- `venueReader.js`: pure parsing. schema.org Event data, Squarespace's JSON, Reveler's labelled
  page elements; Richmond dates and times; splitting a title into headliner and support; robots.txt.
  Refuses shows more than 6 hours over or more than 400 days out, and links that aren't http(s).
- `venueEvents.js`: `refreshVenueEvents`, scheduled every 12 hours (us-east1, one instance at a
  time). Names itself (`TheStubLive-VenueReader/1.0`), honours robots.txt, waits 1.5 s between
  requests to one site, reads at most 80 pages per site and 2 MB per page. Looks each headliner up
  once on Ticketmaster by exact name (at most 30 lookups a run, answers kept in `actMatches`, misses
  rechecked after 14 days), so a venue's show sits on the act's existing artist page. A site that
  fails keeps its last read; only a successful read replaces it. Logs a warning when pages stop
  being recognised (a redesign).
- Firestore: `venueEvents/{venue-day-act}` readable by anyone, written only by the function;
  `actMatches` closed to clients.

**App**:

- `src/services/api/venueEvents.ts` loads upcoming venue shows once per ten minutes (one query,
  a few hundred documents at most), filters them for each list (place and radius, venue, act, word,
  genre, dates) and turns them into the app's events, artists and venues. Ids: the Ticketmaster
  venue and act ids where known; otherwise `vv-venue-{key}` and `vv-act-{key}`; events `vv-{id}`.
- `useEvents` adds them to the home feed, venue pages, artist pages and search. The same show from
  Ticketmaster and from the venue (same act, venue, local day) is kept once: Ticketmaster's copy,
  but with the venue's own ticket link, so the Tickets button goes to the primary sale instead of
  resale.
- Links opened cold work: an event, venue or act known only from a venue's site is fetched from
  Firestore.
- The event page credits the source ("Listed on the venue's own site, revelerexperiences.com"),
  and shows set times when a venue lists more than one, and a sold-out mark.
- The Roadie still answers from Ticketmaster only.

**Gallery5**: its robots.txt forbids Squarespace's `?format=json` and `?format=ical` forms, so
the reader takes the calendar page's links to each event page instead (they carry Event data).
Its calendar mixes music with markets, talks and drawing nights; all of them are listed.

**First real run** (2026-12-04, into the local emulator, 4 minutes plus 1 for Gallery5):
Broadberry site 63 shows (1 page not recognised), Ember 22, Canal Club 24, Gallery5 13, Reveler 38;
46 headliners matched to Ticketmaster acts. Merging: a venue's fuller name for the same night
("A Bobby Nsenga Experience" for Ticketmaster's "Bobby Nsenga") counts as the same show.

**Tests**: `tests/unit/venue-reader.test.ts` (parsing, on made-up pages shaped like the real
ones), `src/services/api/venueEvents.test.ts` (conversion, filtering, merging with Ticketmaster),
rules tests for both collections.

## S3 as built

**Checked 2026-12-04.** Ticketmaster's Discovery data names where each show is sold, in an
`outlets` list. Of 79 music listings within 30 miles of Richmond, 71 were on Ticketmaster's resale
market (`tmMarketPlace`), including every show at The National, Altria Theater and the Carpenter
Theatre, and 63 of those also named the venue's box office (`venueBoxOffice`, usually the venue's
website). Only 8 were first-hand Ticketmaster sales (no outlets listed). The app's Tickets button
used the event's `url`, which for these is the resale page. Ticketmaster's own resale page says
the market is not the primary ticket provider and that resale prices may exceed face value.

**Built** (`src/utils/ticketOutlets.ts`):

- Resale listing with a box office: Tickets goes to the box office; the event page adds "Ticketmaster
  also has resale tickets, which can cost more than face value", linking to the resale page.
- Resale only: the button says "Resale tickets", and the event page says so in plain words.
- First-hand Ticketmaster sales: unchanged.
- When a venue's own site lists the same show (S1), its show page wins, and resale stays second.

In the local feed afterwards, 2 of about 128 shows still went to resale (both labelled), against
nearly all before. The Roadie never passes ticket links to the model, so it needed no change.

## S4 as built

**Checked 2026-12-04.** Google Places' `accessibilityOptions` has four fields: wheelchair-accessible
entrance, restroom, seating and parking. Of 16 Richmond venues asked, 15 had at least one; none
said "no". The National, Altria, the Dominion Energy Center, Allianz Amphitheater, VCU LIVE!, The
Tin Pan and Fuzzy Cactus report all four; Reveler only its entrance. Brown's Island has none.
Ticketmaster's `accessibleSeatingDetail` was filled for one venue (Allianz Amphitheater), and its
`ada` block for none. OpenStreetMap had wheelchair access for one (The National).

**Before**, the app asked Google for these but kept only the entrance, showed it as "Wheelchair
Accessible: Yes" (more than Google said), showed Google's "no" as "Unknown", and had an "Assistive
Listening" row with no source behind it.

**Built**: the venue page lists all four, in the order of a visit (parking, entrance, seating,
restroom), each as Yes, No or Not reported; says the answers come from Google Maps, as reported by
visitors and the venue; and suggests checking with the venue. Ticketmaster's seating note shows
when there is one. The assistive-listening row is gone until there is a source for it. Google's
answers are cached for 7 days under a new key, so earlier, thinner answers are asked again.
Google's data is crowd-reported, not verified; contributing to it, and to OpenStreetMap, would
improve it for everyone.

## Sources

- Reveler: revelerexperiences.com/calendar (Webflow, 39 listings), buytickets.at/reveler
  (Ticket Tailor), robots.txt empty.
- Ticketmaster Discovery venue search, `upcomingEvents` by source, 2026-12-04.
- Venue pages and ticket domains: fetched 2026-12-04 (thebroadberry.com, embermusichall.com,
  thecanalclub.com, thecamel.org, gallery5arts.org, tinpanrva.com, thenationalva.com,
  fuzzycactusrva.com, dogtowndance.com; app.opendate.io event pages).
- API status: github.com/justinwaltrip/concert-discovery/issues/1 (2026-11-29/30);
  developers.tickettailor.com; eventbrite.com/platform/api.
- OpenStreetMap via the Overpass API, 2026-12-04.
