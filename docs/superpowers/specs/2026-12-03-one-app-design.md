# One app: Showbook woven through The Stub Live

Date: 2026-12-03. Status: proposed, nothing built. Follows
`2026-12-03-showbook-archive-design.md`, which put Showbook inside the app as its own section.

## Why

Dylan asked for three things:

1. Truly integrate Showbook with the rest of The Stub Live, including the "Stub It" buttons.
2. Bring the colours back towards the original Stub look, and refresh the imagery.
3. Say what else is worth improving, since the older half of the app is from March.

Today Showbook is a well-built room in a house that does not know it is there. This plan
connects the rooms, restores the original look, and deals with what the older half has been
carrying since March.

## What was found

Two read-only reviews of everything outside `src/features/journal`, `src/features/make`,
`scripts/` and the rules. The most serious findings were checked by hand.

### Showbook and the rest of the app do not talk

- **"Stub It" is on six screens** (artist upcoming and recent shows, venue, event, search
  results, home feed cards). Each passes the artist, venue, date and picture. None passes the
  city, state, genre, or the artist and venue ids it already holds, and none says whether the
  show is in the future or the past.
- **It always starts a new stub**, even when you already have one for that show.
- **A date bug**: from an artist's "Recent shows", the date is sent as midnight UTC, so the
  saved day can be one day early in US time zones.
- **Artist, venue and event pages know nothing about you.** No "you have seen them 5 times",
  no list of your shows at this venue, no "you are going" on an event.
- **The home feed does not know what you are going to.**
- **"Recommended for you" ignores the archive.** It counts genres through artist ids, which
  imported stubs do not have. Your 129 shows add nothing to it.
- **The Roadie knows nothing about your history.** It is sent your messages and your location.
- **Your profile repeats Showbook, less accurately**: its counts include shows you are only
  going to, and its recent list uses the old date field and never the poster.
- **A public profile lists shows in the order they were imported**, not the order they
  happened, with no pictures.
- **Dead code**: the old stub card, the activity feed page and its hook, and three unused
  constants.

### The older half has safety problems

- **Two service keys are written into function source in a public repository** (Ticketmaster
  and Jambase, in `functions/askStub.js`).
- **The Perplexity key is inside the site that every browser downloads.** One paid lookup
  runs for every card on the home feed.
- **Four paid functions answer anyone, signed in or not**, with no limit: the artist, event
  and venue briefings and the artist image search. One of them can be made to store wrong
  content that is then served to everyone for 30 days.
- **The Roadie's function** requires sign-in but accepts messages of any length and number,
  and lets the caller supply system instructions.
- **The two pass-through functions** (setlist.fm, Jambase) are open to any site.
- **Any signed-in user can read any profile**, including its home location, and can replace
  anyone's whole followers list.
- **Other personal tokens are shipped to browsers** (Genius, Discogs, Eventbrite).

### It is slower and less reachable than it should be

- **57 MB of pictures** are shipped. Nearly all are 1024 pixels square and about 1 MB each,
  including a loading spinner, the stars and the app icons. 27 are not used by any screen.
- **Almost no picture is loaded lazily** or has its size declared.
- **The service worker keeps a copy of every response**, third-party ones included, with no
  limit, and has no fallback page, so a deep link fails offline.
- **Older screens miss the accessibility standard**: 11 clickable areas that a keyboard
  cannot reach, a pop-up with no dialog behaviour, 8 inputs with no label, 42 uses of text
  under 12px, tabs that do not say which is selected, pages with no main heading, and a chat
  that does not announce replies.

### Other things

- The functions run on Node 20, which passed end of life in April 2026.
- The "40 lint errors" are 14. The other 26 come from a stale copy under `.claude/` that the
  linter should not be reading.
- The artist page keeps the previous artist's videos, setlists and briefing when you move
  from one artist to another.
- Errors are discarded silently in 17 places.
- Following someone has no visible effect: the activity feed page is no longer reachable.
- Only Google sign-in is offered. Spotify is shown as an integration and does nothing.
- There are no share pictures for public stubs, and no page titles on five screens.

## The plan

Five phases. Each ends in something usable, is checked the same way as before (build, tests,
axe in three themes, keyboard, 320px, forced colors and Reduce Motion with the Playwright
script) and is reviewed before the next starts. Deploys and live changes are asked for by
name.

### Phase A. Safety first

Small, and the one part that should not wait.

- Move the Ticketmaster and Jambase keys out of source and into secrets.
- Move every Perplexity call behind a function, so the key never reaches a browser. Stop the
  per-card lookup on the home feed: look tickets up when a card is opened, not for all of
  them.
- Require sign-in on the four AI functions, and count calls per person per day, as the Apple
  Music function already does. Key the shared caches on what the function itself resolves,
  not on what the caller sends.
- Bound the Roadie's input: message count and length, and only "user" and "assistant" roles.
- Put the setlist.fm and Jambase keys on the server side of the pass-through functions, limit
  them to the paths the app uses, and require sign-in. This also settles the technical half
  of D4.
- Profiles: split what is public (name, handle, picture) from what is private (location,
  links to other services), and let a person add or remove only themselves as a follower.
  Rules tests for each.
- Functions to Node 22. Lint to ignore `.claude/`.

**Dylan's part:** rotate the Ticketmaster, Jambase and Perplexity keys at each provider once
the code no longer needs the old ones. The old ones are in the repository's history and in
the live site, so they should be treated as known to others.

### Phase B. One app

- **One button with three states, on all six screens:**
  - a show in the future: "I'm going". One tap makes a going stub. No form.
  - a show in the past: "I was there". Opens the form with everything the screen knows:
    city, state, genre, ids, and the setlist when the screen already has it.
  - a show already in your Showbook: "In your Showbook", linking to it. No duplicates.
    A show is matched by event id, or by the same act on the same day (the rule the import
    already uses).
- Fix the date so the saved day is the day at the venue.
- **Your history where it is useful:**
  - artist page: "You have seen them 5 times", with the shows.
  - venue page: your shows there.
  - event page: "You are going" or "You were there".
  - home feed: events you are going to are marked, with "Your next show" at the top.
- **Recommendations draw on the archive**: genres and artists from every show, not only
  those with ids.
- **The Roadie can use your history**, when you allow it: counts of artists, genres and
  venues, and what you are going to. Never private notes, never who came, never photos.
- **Profile**: one set of numbers, Showbook's, counting only shows you attended. Recent
  shows use the show date and the card picture.
- **Public profile**: shows in the order they happened, with card pictures.
- Remove the dead code.

### Phase C. The original look, and lighter pictures

**Colours.** The default theme goes back to the original palette: the near-black blue
background (`#0A0A12`), the original surfaces, the deep amber (`#E8A838`), the original cyan
and green and text colour. Four values have to be lifted to stay readable, because the
originals did not meet the contrast standard:

| | Original | Proposed | Why |
|---|---|---|---|
| Secondary text | `#7A7688` (3.8:1) | `#A39FB3` (6.6:1) | text needs 4.5:1 |
| Coral | `#FF4F6D` (5.3:1) | `#FF6B84` (6.2:1) | more room on raised surfaces |
| Violet | `#7B68EE` (4.1:1) | `#9D8CFF` (6.1:1) | text needs 4.5:1 |
| Edges of fields and buttons | `#3A3740` (1.5:1) | `#7C7890` (4.0:1) | controls need 3:1 |

Stage light and Mono stay as choices in Profile. The contrast test guards every pairing as it
does now. Wrapped's five slide palettes are separate and stay.

**Pictures.**

- Resize and compress what is kept: icons at their real sizes, photos as WebP or JPEG. The
  aim is under 3 MB shipped, from 57 MB.
- Remove the 27 unused files.
- Give every picture its size and lazy loading.
- New imagery where the look has changed: see decision D8.

### Phase D. The older screens, brought up to standard

- Accessibility to WCAG 2.2 AA on the home feed, search, artist, event, venue, The Roadie,
  profile, sign-in, the location picker and the map: real buttons and links, a proper dialog,
  labels, text at 12px or more, tabs that say which is selected, a main heading on each page,
  replies announced in the chat. Checked the same way as Showbook.
- Reliability: reset the artist page between artists, show a message where errors are now
  discarded, stop assuming Richmond when no location is set.
- Service worker: keep static files only, add an offline page, cap what is kept.
- Page titles and share tags on every screen. Manifest tidied.

### Phase E. Product decisions

Not built until decided. See D9 to D11.

## Decisions for Dylan

| | Decision | Recommended |
|---|---|---|
| D6 | Order of the phases | A first. It is small, and the keys are exposed today. Then B and C, the two things asked for. |
| D7 | Words on the button | "I'm going", "I was there", "In your Showbook". "Stub It" retires as a label. |
| D8 | New imagery | Regenerate four things in one style to match the restored palette: the sign-in picture, the empty-state pictures, the genre pictures and the app icon. Keep the logo. Made with OpenArt, which uses Dylan's credits, so style and count are agreed first. |
| D9 | Following and the feed | Remove following for now. The feed is unreachable, and the app has one user. Bring it back when there are people to follow. |
| D10 | Fonts | Keep the current ones (Big Shoulders Display, Archivo, IBM Plex Mono). The request was about colour. Say so if the originals (Outfit, DM Sans) should return too. |
| D11 | Before inviting others | A way to download your whole archive, a way to delete your account, App Check on the functions, a spending alert, and setlist.fm's answer (D4). |

## Not in this plan

- Apple or email sign-in, venue notes, a rebuilt recommendation engine, Spotify. Each is a
  feature of its own.
- Native apps.

## Not checked while writing this

- Whether the exposed keys have been used by anyone else. The providers' dashboards would
  show it.
- The exact date Google stops accepting deploys on Node 20.
- The accessibility counts for the older screens come from reading the code, not from running
  axe on them. Phase D starts by measuring.

## Phase A as built (2026-12-03)

Built and checked locally. **Nothing is deployed, and no key has been changed at any
provider.** Until the steps under "What Dylan has to do" are done, the live site is exactly as
exposed as before.

### What changed

**Keys.** No key is written in source any more. The functions read three secrets:
`PERPLEXITY_API_KEY` (already set), and new `TICKETMASTER_API_KEY` and `SETLISTFM_API_KEY`
(`functions/services.js`).

The site no longer carries the Perplexity or setlist.fm keys. Checked by building it and
searching the output for each key's value. Still in the site, by design or for later:

- Firebase (meant to be public).
- Ticketmaster (the home feed calls it from the browser).
- YouTube, Last.fm and Google Maps. These should be limited to the site's address in each
  provider's console.

**Perplexity is reached only through functions.**

- The browser's own Perplexity client is deleted.
- The ticket-link lookup is a new function, `findTicketUrl`. It is for signed-in people only,
  is cached for a week, and is counted.
- Feed cards no longer look tickets up at all; only an opened event does. Before, every card on
  the home feed fired a paid lookup.

**The four AI functions** (artist, event and venue briefings, artist image search):

- Anyone, guests included, gets a briefing that is already cached.
- Writing a new one needs sign-in, and counts against a daily allowance: 40 briefings and 40
  image searches a person a day.
- Caches are keyed on what the briefing is about (a hash of the name, or of the act, venue and
  date). They are no longer keyed on an id the caller supplies, so a caller cannot file one
  artist's briefing under another's entry. Old entries are still used when their stored name
  matches.
- Free text from the caller (biographies, summaries, editorial notes) never reaches a prompt.
  Names, genres and tags are cut to short, plain labels.
- Links the model returns are kept only if they are ordinary web addresses. That excludes
  `javascript:`, private IP addresses and links with passwords.
- The service's own error text is no longer passed back to the browser.
- Each function is capped at 5 instances.

**The Roadie:**

- Only "user" and "assistant" turns pass, so a caller cannot add system instructions.
- At most 20 turns of 2,000 characters each.
- The place it is given is checked.
- 60 questions a person a day, with a friendly message when the limit is reached.

**The setlist.fm pass-through function:**

- It adds the key itself.
- It forwards only the requests the app makes: known paths and known parameters. A caller's
  own key is dropped.
- GET only, at most 120 requests a minute per visitor.
- Only the site's own pages may call it from a browser.
- It marks responses so the site's CDN can keep a copy for an hour, which spares
  setlist.fm's rate limit.
- It does **not** require sign-in, because guests browse artist pages with it. This is a
  deliberate change from the plan.

**Jambase is gone** (Dylan, 2026-12-03: "jambase is out").

- The Jambase pass-through function is removed, along with its address on the site.
- The browser's Jambase client is removed. The home feed, search, artist and venue pages now
  draw events from Ticketmaster only (SeatGeek and Eventbrite are wired in but have no keys).
- The Roadie searches Ticketmaster only.
- Old links to a Jambase artist or venue (ids starting `jb-`) now find nothing unless the
  page has the artist or venue cached.

**Profiles:**

- `users/{uid}` is now readable and writable only by its owner. It holds home location,
  linked accounts and preferences.
- The public part is a new `profiles/{uid}`: name, handle, picture, bio, followers, following.
  It is created on a person's next sign-in.
- Anyone signed in may add themselves to someone's followers or take themselves off, and
  nothing else. The owner cannot rewrite their own followers list.
- A public profile no longer shows the person's city.
- New accounts get a handle made from their name, not from their email address. Existing
  handles are unchanged.

**Other:**

- Functions run on Node 22.
- Lint ignores `.claude/`: 13 errors remain, all in the older screens (Phase D).
- `.env.example` no longer lists browser variables for server secrets.
- The local stand-in server (`npm run fake:services`, was `fake:apple`) now also plays
  Perplexity, setlist.fm, Jambase and Ticketmaster. Each checks the key it is sent and
  records what arrives.

### Checked

- 390 unit tests, including 20 new ones for the functions' checks.
- 51 rules tests, including 8 new ones for private records, public profiles and following.
- An end-to-end run on the emulators against the stand-ins: 33 of 33 checks passed, after
  Jambase was removed.
  - Guests get nothing new and cost nothing.
  - Signed in, every function answers, and the stand-ins confirm each was sent the server's
    own key.
  - Caller free text and injected system turns never arrive.
  - The cache cannot be overwritten under another name.
  - The daily limit stops The Roadie.
  - The setlist.fm pass-through refuses other paths and other methods, drops a caller's key and
    rate-limits. The Jambase one answers "not found", and nothing asked Jambase.
- The emulator allows every site to call the pass-through function: a debug mode of the
  functions library. So the allowed-sites list was checked against that library directly:
  only the site's two addresses and localhost are allowed.
- In the app, on the emulators:
  - A second person's private record is refused.
  - Following and unfollowing work and are saved.
  - Editing the profile updates the public bio and keeps linked accounts private.
  - Comment authors show by name.
  - The home feed made no ticket lookups, and after Jambase was removed it still showed 25
    shows, all from Ticketmaster.

Not checked: the real services (only stand-ins), the CDN caching on the live site, and a real
deploy. Nothing on the deployed site was touched.

### What Dylan has to do

1. **Decide which keys to replace.** The deploy itself works with the keys there are now: the
   secrets can be set to the current values. A new key only matters where the old one has been
   public and is worth protecting. All four are readable in the live site today (checked
   2026-12-03), and the Ticketmaster and Jambase keys have been in the public repository since
   commit `1c76726`.
   - **Perplexity: replace it.** It is paid, and anyone who has loaded the site could have
     copied it. Moving it to the server stops it being handed out from now on; only a new key
     makes a copied one useless.
   - **setlist.fm: worth replacing**, low stakes. It is free; misuse would only use up its rate
     limit.
   - **Ticketmaster: not yet.** The home feed still calls Ticketmaster from the browser, so a
     new key would be just as public. Set the current one as the secret. Replace it when those
     calls move to the server (a later phase).
   - **Jambase: delete it** at Jambase. It is no longer used.
2. **Set the three secrets** (each command asks for the value):
   ```
   firebase functions:secrets:set PERPLEXITY_API_KEY --project the-stub-live
   firebase functions:secrets:set TICKETMASTER_API_KEY --project the-stub-live
   firebase functions:secrets:set SETLISTFM_API_KEY --project the-stub-live
   ```
3. **`.env.local`:** `VITE_JAMBASE_API_KEY` can be deleted. If the setlist.fm key is replaced,
   put the new one in as `SETLISTFM_API_KEY` for local development.
4. **Deploy rules, functions and site together**. Leave the Apple Music functions out until
   their key is set:
   ```
   firebase deploy --project the-stub-live --only firestore:rules,hosting,functions:askStub,functions:findTicketUrl,functions:generateArtistBriefing,functions:generateEventBriefing,functions:generateVenueBriefing,functions:searchArtistImage,functions:setlistfmProxy
   ```
   The live `jambaseProxy` function is not in the code any more, but a named deploy does not
   remove it. It has to be deleted on its own:
   ```
   firebase functions:delete jambaseProxy --region us-east1 --project the-stub-live
   ```
5. **Then revoke the replaced keys** (Perplexity, and setlist.fm if replaced) and the Jambase
   key. Revoke only after the deploy, or the live site stops working in between. Perplexity's
   usage page shows whether the old key was used by anyone else.
6. **Limit the Google keys** (Maps, YouTube) to the site's addresses in Google Cloud's console.

Only after step 4 should this document go to GitHub. It describes holes that are open on the
live site until then.

### Deployed (2026-12-03)

With Dylan's "Yes, deploy", after he set the three secrets himself (a new Perplexity key; the
current Ticketmaster and setlist.fm keys):

- **Released:** Firestore rules, the site, and seven functions on Node 22: `askStub`,
  `findTicketUrl` (new), the three briefings, `searchArtistImage` and `setlistfmProxy`.
- **The Apple Music functions now load only when `APPLE_TEAM_ID` is set.** The first deploy
  attempt stopped before releasing anything, because the deploy tool checks the secrets of
  every function in the code, even ones not being deployed, and the Apple key is not set.
- **`jambaseProxy` deleted** from the project.
- **Version 1 of `PERPLEXITY_API_KEY` (the old key) destroyed**, after checking that every
  live function is bound to version 2.
- Earlier the same day, a "re-deploy the functions" answer to the secrets tool had tried to
  redeploy the old functions. Google refused it ("Runtime 'nodejs20' is not supported"), so
  nothing changed then.

**Checked on the live site afterwards:**

- It serves the new build, and its scripts no longer contain the Perplexity, setlist.fm or
  Jambase keys. The Ticketmaster key is still there, as planned.
- setlist.fm through the site returned 20 real setlists, marked for the CDN to keep. Another
  setlist.fm path answered 404.
- The old Jambase address now just serves the app page.
- As a guest, the artist briefing returned "sign in to generate" without spending anything.
  The Roadie and the ticket lookup refused with "Sign in".

**Not yet checked live:** a signed-in call, which is the first use of the new Perplexity key
and of the Ticketmaster secret. Also the creation of Dylan's public profile, which happens at
his next sign-in.

**Found:** two functions from March are still live although the code removed them:
`spotifyProxy` and `spotifyAuthProxy`, on Node 20. They hold no key. They are open
pass-throughs to Spotify that anyone can use. Deleted the same day with Dylan's "Yes, delete
them"; the project now runs only the seven Phase A functions.

**Left for Dylan:** revoke the old Perplexity key at Perplexity, and delete the Jambase key.

## Phase B as built (2026-12-03)

Deployed 2026-12-03 (see below). Not committed yet.

### What changed

- **One button, three states, on all six screens** (home feed cards, search results, artist
  page upcoming and recent shows, venue page rows, event page):
  `src/features/journal/components/ShowbookButton.tsx`.
  - "I'm going" (today or later): one tap adds a private going show, with an Undo. A quick
    double tap adds it once. Focus follows the button through add and Undo.
  - "I was there" (a day that has passed): opens the form with the day, ids, city, state,
    genre and place; a setlist the screen already has travels with it.
  - "You're going" / "In your Showbook": links to the show. A show matches by event id, or by
    the same act on the same day (`findInShowbook` in `lib/showbookLink.ts`).
  - A show with no usable day gets no button.
  - Each label carries the show for screen readers: "I'm going: Turnover at The National,
    Dec 5, 2026".
- **The date.** The form saves the day as given (`day=YYYY-MM-DD`), never through a time zone.
  setlist.fm's "DD-MM-YYYY" is turned round directly. An event handed over between screens
  (its date arrives as a plain `{ seconds }` object) is read correctly.
- **Your history:** "You've seen Thundercat 5 times" on the artist page, "You've been here 28
  times" on the venue page, each with the latest five shows and any you are going to
  (`components/YourHistory.tsx`). Venue names match however typed.
- **Home feed:** "Your next show" at the top. Recommendations score by every show in the
  Showbook (an act seen before, and genres), not only shows with ids (`lib/taste.ts`). A show
  added from a recommended card stays on screen, so its Undo does too.
- **The Roadie:** a "Use my Showbook for suggestions" box, off by default and remembered. When
  on, it sends counts only: shows attended, top 15 acts, top 8 genres and venues, up to 10
  going (`lib/roadieHistory.ts`, `functions/askStubLogic.js`). Never notes, companions or
  photos. The server cleans and caps what arrives.
- **Profile:** one set of numbers, counting attended shows only; recent shows by show date,
  with the card picture. **Public profile:** shows newest first with card pictures; "Shows",
  not "Stubs".
- **Removed:** `StubItButton`, `StubCard`, `FeedPage`, `useActivityFeed`, the `StubData` type
  and unused constants.

**Older screens fixed along the way**, because they are on screens this phase changed (part
of Phase D, done early):

- The event card's artist, venue and the card itself answered only a mouse; the event page
  could not be reached by keyboard. The artist and venue are now buttons, and the date is the
  keyboard way in ("Sat, Dec 5: details for Turnover").
- The Tonight and Popular Venues strips are links. The venue photo strip can take focus.
- The five back arrows (artist, venue, event, public profile, The Roadie) are named "Back".
- The artist and venue tab rows wrap at narrow widths instead of widening the page, and say
  which tab is selected. So do the home feed's genre chips.
- Venue show rows wrap their buttons on narrow screens.
- Filled and tinted buttons have a transparent border, which becomes their edge in forced
  colours.

### Checked

- 413 unit tests (30 files) and 51 rules tests pass. The build passes. Lint: the same 13
  errors as before, none on lines this phase wrote.
- In the app on the emulators, with the 129 imported shows: everything listed above,
  including "I was there" from a past setlist opening the form at 2026-11-20 with 18 songs,
  R&B and "Seattle, Washington"; The Roadie sending no history with the box off and only
  counts with it on (read at the stand-in service).
- axe (WCAG 2.2 AA rules) in all three themes on the home feed, event, venue, artist,
  profile, public profile, The Roadie and every step of the form: no violations left.
- 320px wide (the 400% zoom case): no sideways scrolling on any of those screens.
- Forced colours with light and dark system palettes, and Reduce Motion, in Chromium: no
  edgeless buttons, nothing moving, no page errors.
- Keyboard: the event page from a feed card, add and Undo, history links.

Not checked: a screen reader by ear, real services (only stand-ins), and the live site.

### Deployed (2026-12-03)

- **New Ticketmaster key.** Dylan set version 2 of `TICKETMASTER_API_KEY` himself and answered
  yes to the tool's redeploy; this time it worked (the live functions were already on Node 22)
  and bound `askStub` to version 2. Version 1 is still stored, unused. Only `askStub` uses this
  secret; `findTicketUrl` uses Perplexity alone. He also put the new key in `.env.local` as
  `VITE_TICKETMASTER_API_KEY`, which the browser still uses.
- **Released** with his "saved" (the go-ahead to rebuild and deploy): the site, rebuilt with the
  new key, and `askStub` with the Roadie history.
- **Checked live afterwards:** the site serves the new build, and its script holds the new key;
  Ticketmaster answers that key; `askStub` is active on key version 2; as a guest the home feed
  shows 17 real Richmond shows, each with "I'm going" and the keyboard date button, and no
  console errors.
- **Not checked live:** anything signed in (adding a show, history, The Roadie), which needs
  Dylan's own sign-in.

## Phase C as built (2026-12-03)

Colours and the picture diet are built. New imagery (D8) is not: it spends Dylan's OpenArt
credits, so its style and count come to him first. Deployed 2026-12-03 (see below); not committed.

### Colours

Night, the default theme, is the original palette again, with four values lifted to pass the
contrast test (`src/index.css`):

| | Original | Now | |
|---|---|---|---|
| Page | `#0A0A12` | `#0A0A12` | |
| Cards | `#161324` | `#161324` | |
| Cards, hovered | `#1E1A30` | `#1E1A30` | |
| Text | `#EEEAF0` | `#EEEAF0` | |
| Amber | `#E8A838` | `#E8A838` | |
| Cyan | `#4FC4FF` | `#4FC4FF` | |
| Green | `#2ECC71` | `#2ECC71` | |
| Orange | `#F59E0B` | `#F59E0B` | |
| Secondary text | `#7A7688` | `#A39FB3` | lifted, as planned |
| Coral | `#FF4F6D` | `#FF7389` | lifted a little more than planned (`#FF6B84` failed on its own tint) |
| Violet | `#7B68EE` | `#A595FF` | same reason (`#9D8CFF` failed on its own tint) |
| Control edges | `#3A3740` | `#7C7890` | lifted, as planned |

The browser bar colour and the theme picker's wording follow ("Near-black with amber, the
original look"). Stage light, Mono, the photo viewer and Wrapped's palettes are unchanged.

### Pictures

- **What ships: 72 MB down to 3.5 MB; pictures from about 57 MB to 1.9 MB.**
- Kept and resized to twice their largest on-screen size, as JPEG (none had transparency):
  the 10 genre pictures (800px), the sign-in picture (640px), the 4 empty-state pictures
  (256px), the logo (128px), the spinner (64px). App icons stay PNG at their true sizes (192,
  512, 512 maskable); they were all 1024px.
- Removed 53 unused files: venue and artist photos, nav icons, section headers, stars, action
  icons, old logos, empty states no screen shows, 8 unused platform logos, and the 6 reaction
  pictures (the reaction bar draws emoji; the unused `ReactionIcon` component went too). All
  are in git history.
- Lazy loading on 15 pictures in lists and strips; declared sizes on the 9 whose box comes
  from the picture. Heroes, logos and the top bar stay eager.
- Service worker cache bumped to v49, so installed copies drop the old pictures.

### Checked

- Contrast test: all 16 checks pass with the new Night values. Build, 413 unit tests and 51
  rules tests pass. Lint: the same 13 errors as before.
- axe (WCAG 2.2 AA) in all three themes on 12 screens: home, search, artist, venue, profile,
  public profile, The Roadie, the form, Showbook, stats, a show page and Make. One finding,
  fixed: the faded count on a selected genre chip in Stage light (4.34:1).
- No broken pictures; no sideways scrolling at 320px (sign-in also at 280px, its picture
  staying square).
- Forced colours and Reduce Motion in Chromium: no problems.

Not checked: a screen reader by ear, the live site, and a real phone.

### Deployed (2026-12-03)

With Dylan's "Yes, deploy it": the site only (no functions or rules changed).

**Checked live afterwards:** the site serves the new build, browser bar colour `#0a0a12`,
service worker cache v49, and the new pictures (genre picture 95 KB, sign-in 55 KB, logo 3 KB,
app icon 23 KB). As a guest: 17 shows, no broken pictures, no console errors, 24 pictures
loading lazily.

**Found:**

- **A returning visitor sees the previous version once.** The service worker answers the
  first visit from its cache and installs the new version alongside; the second visit gets
  the new build and drops the old cache. Seen in the browser pane, which had visited before.
  Phase D's service-worker work covers it.
- **Night is the default only on devices set to dark mode.** With no saved choice, the page
  follows the device: a phone in light mode gets Stage light, not the original look. This
  dates from the archive plan's Phase 2, not from this phase. **Decided 2026-12-03, Dylan:
  "Keep following device".** No change: dark devices get Night, light devices get Stage light,
  and anyone can choose in Profile.

## Phase D as built (2026-12-03)

Deployed 2026-12-03 (see the end of this section); not committed. The deploy was the site plus
`firebase.json` (new caching headers); no functions or rules change.

### Accessibility, on the older screens

- **A real dialog.** `Modal` is rebuilt on the native `<dialog>`: focus moves in and stays
  there, Escape and a click outside close it, focus returns to the button that opened it, and
  it is named by its title. The location picker uses it. Its city search and radius slider are
  labelled, the slider says "50 miles", and the number of cities found is announced.
- **Keyboard.** The search page's cards (trending artists, Under the Radar, New to Town, Map
  View) take focus and answer Enter and Space; the two that open a list say whether they are
  open. Their artist strips are buttons. Show rows on artist and venue pages, which hold their
  own Tickets and Showbook buttons, get the date as the keyboard way into the event (as the
  home feed's cards did in Phase B). `Card` has a `pressable` option for cards with no
  controls inside.
- **The map.** Google's markers cannot take keyboard focus, so the map says the List view holds
  every show on it. Markers have names, and the pop-up's venue and shows are buttons, in the
  restored palette, at 12px or more.
- **Labels.** Search box, profile handle, bio and social-account fields. Field edges lifted to
  3:1.
- **Text at 12px or more:** all 37 smaller uses on the older screens.
- **Main headings** on the home and search pages. Selected states on the List/Map switch and
  the Tonight/Popular Venues tabs.
- **The location button** in the top bar is named "Location: Richmond, VA, change" and has a
  visible edge.
- The Roadie already announced replies (Phase B).

### Reliability

- **Artist, event and venue pages start afresh for each id** (`FreshFor` in `App.tsx`), so the
  last artist's videos, setlists and briefing no longer stay on screen.
- **Failures say so.** Artist and venue videos, artist setlists and a venue's past shows
  each had one message for loading, empty and failed: "Loading…" forever. Each now says which.
  A failed list tries again when its tab is reopened. Search says "Search is not working
  right now" when every source fails, instead of "No results". Share says "Link copied" or
  that it could not share (`src/utils/share.ts`, tested).
- **No more Richmond by surprise.** The app no longer asks for the device's location on
  arrival; it finds it silently only where permission was already given. While the location
  is the starting one, the home page says so and offers "Use my location". A refused or failed
  location request says why, and the picker stays open.
- **A screen whose code cannot load** (offline, or a release changed mid-visit) shows "This
  page couldn't open" with Reload, instead of a blank page. **Unknown addresses** get a "Page
  not found" page; before, they were blank.

### Service worker, caching, titles

- **Why returning visitors saw the old version:** hosting sent pages and `sw.js` with
  `max-age=3600`, so browsers kept them for an hour. `firebase.json` now sends pages, `sw.js`
  and the manifest with `no-cache`, built files (content-hashed) for a year, pictures for a
  day.
- **The worker (v50) keeps this site's own files only**, at most 120, oldest out first: no
  other sites' answers, no `/api/`, nothing private. Built files come from the cache first;
  pages from the network first. Offline: the stored page, else the app, else a new
  `offline.html`.
- **Titles** on the six pages that had none (home, search, sign-in, the form, profile, public
  profile).
- **Link previews:** site-wide Open Graph tags in `index.html`. Per-page previews would need the
  server to render them; not done.
- **Manifest:** the portrait lock is gone (it failed WCAG 1.3.4); `id`, `scope` and `lang`
  added.

### Checked

- Build; 417 unit tests (4 new) and 51 rules tests pass; lint at the same 13 errors as before.
- axe (WCAG 2.2 AA) in all three themes: home, search (empty and with results), artist, venue,
  event, profile, public profile, The Roadie, the form, Showbook, stats, a show page, Make,
  sign-in (signed out), the location dialog open, and the not-found page. One finding, fixed:
  venue rows' artist buttons at 20px tall.
- Keyboard: the location dialog (open, focus inside, Escape, focus back), the search page's
  cards (Enter opens Under the Radar, which reports itself open), events from feed cards.
- In the app: city search and a refused location in the dialog; artist setlists and videos
  loaded once each; a blocked YouTube shows the failure, and reopening the tab retries and
  loads 6 videos; moving between artists starts fresh; every page has its title.
- 320px: no sideways scrolling on home, search, artist, venue, profile, public profile, The
  Roadie.
- Forced colours (light and dark system palettes) and Reduce Motion: no problems.
- The service worker, in Chromium against a production build: only this site's files (41),
  the old cache removed, a visited page opens offline, an unvisited one says it couldn't open,
  and with nothing stored the offline page shows.

**Not checked:** a screen reader by ear, a real phone, the map (no Maps key in local
testing), and the new caching headers, which only the live site can show.

**Found, not changed:** the city search's list has odd entries ("Seat" finds "City Seat Covers
Inc., NY" but not Seattle); the data, not this code. The sign-up path still stores Richmond as
a new person's location on their private record; nothing reads it.

### Deployed (2026-12-03)

With Dylan's "Yes, deploy it": hosting only. The RE2 header pattern was accepted.

**Checked live afterwards:** pages (`/`, `/stubs`, an artist address), `index.html`, `sw.js`,
the manifest and `offline.html` are sent `no-cache`; built files `max-age=31536000, immutable`;
pictures and icons `max-age=86400`. Worker v50; the manifest has no orientation lock; the
share tags are in the page. In the browser pane, signed out: the home page title and main
heading, the starting-location note, the location button's name, 17 shows, no console errors,
and "Page not found" for an unknown address. The cache held 13 of the site's own files and
none from elsewhere.

**One last stale visit:** the pane, which had visited before, showed the previous build once
more, because its copy of the page was saved under the old one-hour rule; the reload after
it brought the new build. From this release on, pages are checked on every visit, so that
delay should not recur.

## Phase E decisions (2026-12-03)

Dylan's answers:

- **D9, following: hide it for now.** The Follow button and the follower and following counts
  come off public profiles. The stored data, `profiles` fields and security rules stay, so it
  can come back with a real feed when there are people to follow.
- **D11, before inviting others: build "Download my archive" and "Delete my account".** Not
  chosen for now: App Check, a spending alert, and asking setlist.fm (D4). Those stay open and
  are worth settling before the site is promoted beyond friends.

### Phase E, as it would be built

1. **Hide following** on `UserProfilePage` (button and counts). Nothing else reads it.
2. **Download my archive**, in Showbook: one button that builds a zip in the browser (reusing
   Wrapped's zip writer) holding every show as JSON and CSV (artist, venue, date, status,
   ratings, notes, setlist, companions), plus your own photos, fetched with your own sign-in.
   Nothing goes through a server. Photos make it large: about 370 MB for Dylan's, so photos
   are a separate choice from the data.
3. **Delete my account**, in Profile: a confirm dialog that asks you to type a word, then a
   callable function (`deleteMyAccount`) that removes your stubs, their photos in Storage,
   your `profiles` and `users` records, your `usage` record, you from others' follower lists,
   and finally the sign-in account. Rules tests and an emulator test that nothing of yours is
   left. It suggests downloading the archive first.

Deploy would be the site plus one new function. Account deletion is permanent, so it is
tested only on the emulators; Dylan's own account is never used to try it.

## Phase E as built (2026-12-03)

Deployed 2026-12-04 (see the end of this section); not committed. The deploy was the site plus
one new function, `deleteMyAccount`; no rules change.

### What changed

- **Following is hidden.** The Follow button and the follower and following counts are off
  public profiles (`UserProfilePage`). The `profiles` fields, the rules and the follow
  functions in `profiles.ts` stay.
- **"Your data" on Profile**, holding both new pieces. (The plan put the download in Showbook;
  it sits better beside account deletion.)
- **Download my shows** (`src/features/journal/archive/`): one zip, built in the browser, with
  `README.txt`, `showbook.csv` (one row per show, 19 columns, spreadsheet formulas defused,
  UTF-8 marked) and `showbook.json` (every field, Timestamps as ISO dates). Only your own
  photos count as yours; posters and review pictures are listed with their credits in the
  JSON, not copied. The CSV cell helper moved to `src/utils/csv.ts`, shared with playlists.
- **Download photos**, a year at a time, each show in its own folder, fetched with your own
  sign-in. A progress bar and Cancel; any photo that cannot be fetched is listed in
  `MISSING.txt` inside the zip and in the message, not dropped silently.
- **Delete my account** (`DeleteAccountPanel`, `functions/deleteAccount.js`,
  `functions/deleteAccountLogic.js`): a dialog lists what goes and says it cannot be undone,
  points to the downloads, and asks for DELETE to be typed. The function needs that word and a
  sign-in from the last ten minutes; otherwise the screen asks you to sign in again in a pop-up
  and carries on. It removes your shows and their photos (both folder layouts), `users/{uid}`
  with its playlists and import batches, `profiles`, `usage`, `appleUsage`, venue notes, you
  from others' follow lists, your reactions and comments on others' public shows, and the
  sign-in last, so a run that stops part-way can be repeated. Shared caches stay. Afterwards
  you are signed out and the home page says the account was deleted.
- `npm run test:rules` now also starts the Auth emulator.

### Checked

- Build; 425 unit tests (8 new, for the archive) and 55 rules tests (4 new: deletion against
  the Firestore, Storage and Auth emulators, with a second person who must be left untouched;
  repeating after a part-way stop; refusing with no person; the ten-minute check). Lint at the
  same 13 errors as before.
- End to end in Chromium on the emulators, with 129 imported shows, 4 test photos and a second
  person: no Follow button or counts on a public profile; the data zip held 3 files (129 CSV
  rows, 129 JSON shows); the 2025 photo zip held 3 photos in 2 folders and tested intact; the
  wrong word deleted nothing; Keep closed the dialog and put focus back on its button; DELETE
  signed the test person out, the home page said so, and the emulators held none of their
  shows, records or photos, while the second person kept their own comment and lost the
  deleted person's comment, reaction and follow.
- axe in all three themes: Profile with "Your data", the delete dialog open, a public profile.
  320px: no sideways scrolling on Profile. Forced colours and Reduce Motion: no problems.

**Not checked:** the re-sign-in pop-up (emulator sign-ins are always fresh, so the ten-minute
rule never triggered in the app; it is covered by a unit test), a real phone (memory for a
large year of photos), a screen reader by ear, and anything on the live site. Account deletion
was never run against the live project.

### Deployed (2026-12-04)

With Dylan's "Yes, deploy it": hosting and `functions:deleteMyAccount`.

**Checked live afterwards:** the site serves the new build; `deleteMyAccount` is active on
Node 22 (300 s timeout, at most 5 instances, 512 MiB); called with no sign-in it refuses with
"Sign in to delete your account." The project now runs eight functions: `askStub`,
`deleteMyAccount`, `findTicketUrl`, the three briefings, `searchArtistImage` and
`setlistfmProxy`. The home page loaded the new build with 17 shows and no console errors.

**Not checked live:** anything signed in. Account deletion has never been run on the live
project, and should not be tried on Dylan's account.

## Phase F: one look (proposed 2026-12-04)

Dylan, after a phone-size tour of the screens: "I still think we can do some UI improvements."
The tour found the app wearing two styles: Showbook, Stats and Make have a hard-edged poster
look, and the rest has soft rounded cards with glows and pill buttons. His choices: **the poster
look everywhere**, plus four fixes (bottom bar and header, tabs that fit, tidier action buttons,
lighter home and profile).

### The rules (taken from what Showbook already does)

- **Page titles:** `sb-display sb-print`, uppercase Big Shoulders with the two-ink misprint
  shadow. Section headings: Big Shoulders, uppercase, extra-bold, no shadow.
- **Boxes:** square-cornered (`rounded-lg`, 8px at most), a 2px edge in the text colour for
  anything you can press, a 1px hairline for plain containers. No glows, no gradients, no
  coloured tints behind cards.
- **Buttons:** one primary per screen, solid amber with dark text; others outlined 2px; text
  links underlined. No pill shapes. All at least 44px tall on touch screens.
- **Labels and metadata:** IBM Plex Mono, uppercase and spaced for labels (VENUE, DATE),
  normal case for values.
- **Tabs:** the Showbook tab style everywhere (mono caps, underline on the chosen one).
- **Show cards in discovery** become ticket stubs: a date block on the left (day, month,
  weekday in mono), a dashed perforation, the act in display type, the venue in mono, and one
  row of actions. Artist photos stay where there is a real one, framed with the 2px edge; where
  there is none, the drawn show art replaces the stock genre picture.
- **Colour** stays as in Phase C; amber is the accent, violet and cyan only for small marks.

### Screens

1. **Shared pieces first:** `Button`, `Card`, `Badge`, `FilterChip`, tabs, page and section
   headings, the event card. Most screens follow from these.
2. **Top bar:** the wordmark in display type at a readable size, the location button square
   and quieter. **Bottom bar:** line icons (home, search, ticket, sparkle) instead of emoji,
   mono caps labels, the chosen tab marked by colour, weight and a bar, not colour alone.
3. **Home:** a one-line location note ("Near Richmond, VA · Use my location · Change"),
   ticket-stub show cards about a third shorter, genre filters next to the list they filter.
4. **Artist and venue:** poster-style header; tabs that fit on one row (Upcoming · Past ·
   Videos); history and briefing in the same boxes.
5. **Event:** two main actions (Tickets, I'm going) on one row; Share, Directions and the
   artist and venue links as a smaller row of outlined buttons.
6. **Search, The Roadie, sign-in, Profile:** same headings, boxes and buttons. Profile keeps
   who you are, theme and "Your data"; the counts and recent shows it repeats from Showbook go,
   replaced by one link to Showbook.
7. **Show page:** Delete moves off the top, beside Edit at the bottom of the page.

Checked as before: axe in all three themes, keyboard, 320px, forced colours, Reduce Motion,
plus a before-and-after phone-size tour for Dylan to look at. Contrast stays guarded by the
test. Only the site deploys; no functions or data change.

## Phase F as built (2026-12-04)

Deployed 2026-12-04 (see the end of this section); not committed. Site only.

### What changed

- **Shared pieces.** `Button`: square corners, outlined in its own colour (one solid amber
  primary), no hover zoom, at least 32/36/44/48px tall by size. `Card`: no glows, gradients or
  tints; a hairline box, or a 2px edge when it can be pressed. `Badge`: mono capitals in a
  square box. `FilterChip`: square, 2px edge, amber when chosen. `SectionHeader` and every h2/h3
  on the older screens: uppercase Big Shoulders, extra-bold. About 30 hand-drawn pills and
  rounded boxes squared off.
- **Top bar:** logo and "The Stub Live" in display type (logo only under 360px wide), a quieter
  location button showing the city (the state stays in its spoken name), square avatar.
  **Bottom bar:** line icons for the emoji, mono capital labels, the current tab marked by an
  amber bar, colour and weight.
- **Home:** a one-line location note; the Popular Venues / Tonight switch as underlined tabs;
  the List/Map switch and genre filters moved under "Upcoming Shows", the list they filter.
  **Show cards are ticket stubs:** a date block (month, day, weekday, time) as the stub, a
  dashed perforation, the act in display type, the venue in mono, a real photo only where there
  is one (no stock genre or venue pictures), compact Tickets and Showbook buttons, one genre.
  124px tall, down from about 185. The date block is the keyboard way into the event, named in
  the order it is shown ("Dec 4 Fri") for voice control, with its focus ring drawn inside the
  card so it is never clipped.
- **Artist, venue, event:** titles in the misprint style; square, solid back buttons; tabs
  Upcoming · Past · Videos on one row in mono capitals.
- **Event:** two main actions (Tickets, solid; I'm going), then Share and Directions as small
  outlined buttons. The artist and venue buttons went: the header already links to both.
- **The Roadie and Profile:** misprint titles; no gradient circles; square avatar. Profile
  keeps who you are, theme and "Your data", and links once to the Showbook (with the show count)
  instead of repeating its numbers and recent shows.
- **Show page:** Delete is no longer at the top; "Edit this show" and "Delete this show" sit at
  the bottom of the page (Edit stays at the top too).
- **Fixed on the way:** the venue page's "Yes" for wheelchair access used a raw Tailwind green
  that nearly vanished in the light themes (1.7:1); it now uses the theme's green.

### Checked

- Build; 425 unit tests and 55 rules tests; lint at the same 13 errors as before; the contrast
  test passes.
- axe in all three themes on 15 screens (home, search empty and with results, artist, venue,
  event, profile, public profile, The Roadie, the form, Showbook, stats, a show page, Make,
  not found): no violations after the green fix.
- 320px: no sideways scrolling on 11 screens. Keyboard: the date block takes focus with a full,
  unclipped ring. Forced colours (light and dark) and Reduce Motion on 11 screens: no problems.
- A before-and-after phone-size tour (390px, Night) of 20 screens.

**Not checked:** a real phone, a screen reader by ear, the live site.

### Deployed (2026-12-04)

With Dylan's "Yes, deploy it": hosting only. **Checked live afterwards**, at 390px as a guest:
the site serves the new build; the home feed shows 17 ticket-stub cards, each with its
perforation; the bottom bar has its four line icons; nothing scrolls sideways; no console
errors. The browser pane is in light mode, so it showed Stage light, as decided ("keep
following device").

### Follow-up: bigger posters on home (2026-12-04)

Dylan: "homepage poster images are too small." The ticket-stub cards had shrunk the act's
picture to a 56px square. Now each card has a full-height poster panel down its right side,
112px wide (80px under 380px): the act's photo where there is a real one, else Showbook's drawn
typographic poster (the plan called for it; Phase F had shown nothing instead). The panel is
decoration, hidden from screen readers, since the name is in the card's text. Tickets and I'm
going now stack, so cards are 163-183px at 390px (still under the original 185). Venue and
support lines wrap to two lines instead of cutting off; the date block is a little narrower
under 380px.

Checked: 390px and 320px in Night (no sideways scrolling); axe on home in all three themes;
forced colours; build, 425 unit tests, lint unchanged. Deployed 2026-12-04 (hosting, his "Yes, deploy it"); checked live at 390 and 320px. Not committed.

### Follow-up: shows in date order (2026-12-04)

Dylan, with a screenshot of "Recommended for You": "things aren't listed chronologically." The
recommendations were shown in order of how well they matched (Dec 4, 5, 19, 15, Jan 16, Dec 10).
Now the six best matches are still chosen by score (ties to the sooner show) but listed soonest
first (`topPicksByDate` in `lib/taste.ts`, tested). "Upcoming Shows" is sorted by date in the app
too, instead of relying on the order the listings arrive in. Checked in the app: the same six
shows, now Dec 4, 5, 10, 15, 19, Jan 16; the upcoming list in date order. Build, 427 unit tests,
lint unchanged. Deployed 2026-12-04 (hosting, his "Yes, all three"); live upcoming list checked in date order.

### Follow-up: The Roadie's replies (2026-12-04)

Dylan, with a screenshot of a live reply: "results here could be formatted better." Found:
links inside bold showed as raw `[Act](/search?q=…)` text (the page drew bold first and printed
its inside as plain text); Perplexity's footnote markers ([5], [1][4]) showed with no sources;
the reply suggested a show on December 1, already past (the prompt had no date, and the model
also searches the web); and the page would follow any link the model wrote, `javascript:`
included.

- **Page:** `src/features/recommendations/roadieText.ts` (tested) parses a reply into paragraphs,
  "- " lists (also straight after a sentence), bold and links, nested either way, with headings
  shown as bold. Links only to app pages or http(s); anything else shows as its words. External
  links say they open a new tab.
- **Server (`askStub`):** the prompt now gives today's date and says to suggest only listed
  shows dated today or later, never one from elsewhere; short paragraphs or a list, acts in bold,
  no headings, tables or citation numbers. `cleanReply` (tested) strips footnote markers and
  control characters and keeps paragraphs.
- The local stand-in now answers like the real model, awkward parts included, so this stays
  covered.

Checked on the emulators: links, bold, a list after a sentence, no footnotes, the unsafe link as
plain words; the prompt carried "Today is 2026-12-04" and the format rules; axe clean in all three
themes. Build, 436 unit tests, lint unchanged. Not checked: a real Perplexity answer (only after
deploy, on Dylan's sign-in). Deployed 2026-12-04 (hosting + `askStub`, his "Yes, all three"); live askStub active on revision 13 with both keys at version 2, refusing guests.

### Follow-up: The Roadie and artist pages agree (2026-12-04)

Dylan: The Roadie recommended Shakey Graves at the Jefferson Theater in Charlottesville on
December 7; the artist page it linked to showed no upcoming shows. (The formatting fix was
visibly working in the same screenshot.) Cause: the artist page asked Ticketmaster for the
artist's shows only within the person's radius (50 miles around Richmond), while The Roadie
searched 100 miles, or 200 for a named act. Charlottesville is 66 miles away.

- **Artist pages show the whole tour** (`useEvents({ anywhere: true })`: no place filter, a year
  ahead, Ticketmaster only, since the other sources cannot filter by artist), sorted by date.
  Each date says "Near you" within your radius, or how far it is ("66 mi from Richmond").
- **The Roadie keeps to the radius you set** in the location picker: the page sends it,
  `cleanPlace` keeps it between 10 and 200 miles (50 if missing; tested), both Ticketmaster
  searches use it, and the prompt says so. At 50 miles it would no longer suggest
  Charlottesville; a wider radius brings it back.

Checked on the emulators: Shakey Graves' page lists 13 dates in order, including the Jefferson
Theater, "66 mi from Richmond, Monday, December 7"; The Roadie's two Ticketmaster searches both
used radius 50; axe clean on the artist page in all three themes. Build, 437 unit tests, lint
unchanged. Deployed 2026-12-04 (hosting + `askStub`, his "Yes, all three"); live askStub active on revision 14, keys at version 2, refusing guests.

## D8 as built (2026-12-04)

Dylan's choices: screen-print poster style; the app icon generated with the rest; a style test
first, then one picture each, redoing only misses; saved in OpenArt's Personal Project,
Uncategorized.

- **Style test**: three samples of the sign-in picture (GPT Image 2.5 Sunburst, 2K, medium).
  He chose sample 2: a lone singer under three crossing spotlights in amber, coral and cyan,
  overprinting where they meet, halftone grain, on near-black.
- **The set**: sample 2 is the sign-in picture. The other 15 (4 empty states, 10 genres, the app
  icon) were made from it as a style reference, one each; none needed redoing. None has lettering.
- **Credits**: 330 in all (45 for the samples, 285 for the 15). OpenArt's quotes ran low: 10 quoted,
  15 charged for a sample; 17 quoted, 19 charged with a reference.
- **Files**: new paths so browsers fetch them at once: `public/images/print/` (sign-in 640px,
  empty states 256px, genres 800px JPEG) and `public/icons/v2/` (192, 512, a maskable 512 padded to
  the safe zone, and a 180px Apple touch icon). The set weighs about the same as the old one
  (1.5 MB against 1.46 MB). The old files are removed. The logo and favicon are unchanged.
- Genre pictures now show only as an event page's header when the act has no photo; feed cards
  use the drawn poster. `tests/unit/artist-image.test.ts` checks every genre and manifest icon
  path points at a file that exists.

## Terms and Privacy pages (2026-12-04)

Dylan: "let's add a tos and privacy page". His choices: a separate contact address, then "have it
go to the fulmerica email": dylan@fulmerica.com, the address his Fulmerica site publishes (set in
`src/features/legal/legal.ts`); run by Dylan Fulmer personally, in Richmond, Virginia;
13 and older (under 18 with a parent's or guardian's permission); Virginia law.

- `/privacy` and `/terms`, public, in plain words, from facts checked in the code on 2026-12-04:
  what is stored (Google name, email and picture; profile; Showbook; daily usage counts; device-only
  location, settings and offline copies), who sees what (Private; Public to signed-in people, photos
  to anyone with the link; Friends only works like Private), each outside service and what it
  receives, no ads, analytics or tracking, what account deletion removes, and the archive download.
- Linked from the sign-in page's sentence and the Profile page's "Your data" section.
- Not legal advice; worth a lawyer's read before the site is promoted widely.
- The full stub form started new shows as Public, while "I'm going", "I was there" and imports
  started as Private. Dylan: "make the stub form start on private". Now every new show starts
  Private (editing keeps a show's own setting), and the form's descriptions say what each choice
  does: Public is "Anyone signed in can see this show"; Friends Only "Works like Private for now".

## App Check (D11), 2026-12-04: on, in monitor mode

Dylan: "Start App Check". Built so it can be turned on in two steps:

- **Functions**: one switch, `APP_CHECK_MODE` in `functions/shared.js`. "monitor" checks every
  call and logs those without a valid App Check token (`app check: <function> called without a
  valid App Check token`), refusing nothing; "enforce" refuses them, except under the emulator.
  All nine callable functions use it (`...APP_CHECK` and `noteAppCheck`); a test fails if a new
  one doesn't. The setlist.fm pass-through is left out: public data, cached by the CDN, already
  limited per caller, and free.
- **App**: `src/services/firebase/config.ts` starts App Check with reCAPTCHA Enterprise once
  `APP_CHECK_SITE_KEY` is filled in; empty, nothing changes. Never under the emulators.
- **Privacy page**: with the key set, it adds Google reCAPTCHA to the services list (it reads
  browser and device details and sets its own cookie to tell people from scripts). "No tracking
  cookies" became "no advertising cookies".

**To switch on** (each step Dylan's word): enable reCAPTCHA Enterprise in the-stub-live and make a
score key for the-stub-live.web.app, the-stub-live.firebaseapp.com and localhost; register it with
Firebase App Check for the web app (token lifetime a few hours, to stay in the free allowance:
10,000 checks a month, then $8 flat to 100,000, per Google's billing page); put the site key in
`config.ts`; deploy the site and functions in monitor mode; after a day of clean logs and App
Check's Firestore/Storage metrics, set "enforce" and turn on enforcement for Firestore and Storage.

**Switched on 2026-12-04** (Dylan: "Yes, switch it on"): reCAPTCHA Enterprise and Firebase App Check
enabled in the-stub-live; score key "The Stub Live App Check" for the-stub-live.web.app,
.firebaseapp.com and localhost; registered with App Check for the web app, 6-hour tokens, pass score
0.5; site key in `config.ts`; site and the seven exported callable functions deployed in monitor
mode. Checked live: the site gets a token (200), and a venue briefing call (16:32 UTC) arrived with a
valid one, with no "missing" or "invalid" note in the logs. Firestore and Storage are not enforced.
The first token request after creating the key failed with a 400 for a few minutes, then worked:
new keys take a little time to spread.

**Next, after a day of clean logs:** set `APP_CHECK_MODE = "enforce"` and deploy the functions;
turn on App Check enforcement for Firestore and Storage after checking their App Check metrics.
