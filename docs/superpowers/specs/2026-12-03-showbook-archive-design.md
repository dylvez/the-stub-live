# Showbook Archive: replacing My Stubs

Status: decisions D1 to D5 accepted by Dylan on 2026-12-03. Nothing in this spec is built yet.

## Problem

The Stub Live has the multi-user base (sign-in, Firestore, photo upload, hosting) but a thin
archive. Showbook (`../concert-catalog`) has the archive worth having but runs for one person on
one Mac.

| | My Stubs today | Showbook today |
|---|---|---|
| Archive | One list page plus a month calendar, sorted by when the stub was created | Poster grid by year, sortable list, festival grouping |
| Show page | Rating, vibe, highlights, flat setlist, story, up to 10 photos | Facts, setlist by set and encore, videos, photo gallery, links, "other times you saw them", previous and next |
| Stats | Three tiles, plus a separate page with top fives and a 12-month count | Tiles, seven charts with table versions, map, filters by year and person |
| Year in review | Specified ("Your Year Live"), not built | Wrapped: story slides, five palettes, share and download |
| Playlists | None | From setlists, matched and created in Apple Music |
| Getting history in | One show at a time through the wizard | Scripts that matched a sheet and two notes to setlist.fm |
| Users | Any signed-in user | One, on localhost |

Three things make this more than a port:

1. **A new user's archive is empty.** Showbook's 129 shows came from a spreadsheet, two notes and
   a pasted list, matched by scripts and checked by hand. Without bulk import a new user gets none
   of that, and the archive, stats, Wrapped and playlists have nothing to show.
2. **Some of Showbook cannot be offered to the public** (see Non-goals).
3. **My Stubs is below the accessibility bar.** It has clickable `div`s, 8 to 10px text, an
   unlabeled filter button, and calendar days named only by their number. Muted text
   (`#7A7688`) on card surfaces (`#161324`) works out to roughly 4.1:1, under the 4.5:1 minimum;
   confirm with a contrast checker. Showbook's interface was built to WCAG 2.2 AA.

## Goals

1. Replace `MyStubsPage`, `StubDetailPage` and `AnalyticsPage` with Showbook's archive, show page
   and stats, rebuilt in React on Firestore.
2. Add bulk import of past shows, so a new user can go from a pasted list to a full archive in one
   sitting.
3. Add Wrapped and Playlists under a Make section.
4. Keep everything Stub Live already does around the stub: the create wizard, going to attended,
   On This Day, calendar view, ratings, vibe, story, visibility, reactions, comments, sharing.
5. Move Dylan's 129 shows in as the first import, before any screen is rebuilt, so every phase is
   built and tested against a real archive.
6. Meet WCAG 2.2 AA on every screen this spec touches.

## Non-goals

| Left out | Why |
|---|---|
| Amazon Photos connector | Unofficial, runs on one person's browser cookie. Product users upload from their device. |
| Finding and storing real gig posters | Other people's artwork. Stays in local Showbook. Cards without a photo are typographic. |
| Coverage photos from reviews | Same reason. |
| Poster maker | Runs through a personal OpenArt command-line login. Revisit if OpenArt offers an API. |
| Discovery, artist pages, venues, The Roadie, feed | Unchanged by this spec. |
| Normalising stubs to `artistIds` and `venueId` | The stored record uses name strings. Changing that is a separate migration. |
| Retiring local Showbook | It keeps running as Dylan's own tool and as the place to try ideas. |

## Decisions

Dylan accepted all five as recommended on 2026-12-03. Two still need something from him later:
D3 needs a separate, explicit yes before any photo is uploaded, and D4 needs setlist.fm's answer
before any public launch.

| # | Decision | Decided | Affects |
|---|---|---|---|
| D1 | Product and section names | Product stays **The Stub Live**. The archive section and nav item become **Showbook**. A record is still a stub. | Navigation, copy |
| D2 | Visual identity | Adopt Showbook's theme system app-wide, with **Night** (purple-dark with amber) as the default and Stage light and Mono as choices. The live Stub Live palette in `src/index.css` is already purple-black with amber (`#0A0A12`, `#161324`, `#E8A838`), so Night is a small step, keeps the dark-first rule, and reuses colours that are already contrast-checked. | Design |
| D3 | Dylan's family photos in cloud storage | Import the shows first with no photos. Upload photos only after an explicit yes, and keep every imported stub private. | Dylan's import |
| D4 | setlist.fm terms | Before any public launch, get setlist.fm's answer on product use. The free key is for non-commercial use. Building and private use can go ahead. | Import, setlists, playlists |
| D5 | Offline cache | Turn on Firestore's local cache and stop reading and writing `localStorage['stub:my-stubs']`. One source of truth. | Data loading |

## Design

### 1. Data model

The record stored in Firestore today is the flat `StubRecord` in `src/hooks/useStub.ts`, not the
`StubData` type in `src/types/stub.ts`. This spec extends `StubRecord`, moves it to
`src/types/stub.ts` as the one stub type, and deletes the unused normalised shape.

All new fields are optional, so existing stubs stay valid.

```ts
interface StubRecord {
  // existing fields unchanged: id, userId, eventId, artistName, venueName, artistImage, date,
  // rating, vibeRating, highlights, standoutSong, photoCount, narrative, companions, status,
  // visibility, reactions, comments, shares, displayName, createdAt, updatedAt, publishedAt

  showDate?: string;        // "YYYY-MM-DD", the date at the venue. Canonical for the archive.
  sortIndex?: number;       // running order for shows on the same day (festival sets)
  genre?: string;
  city?: string;
  state?: string;
  country?: string;         // ISO 3166-1 alpha-2, default "US"
  geo?: { lat: number; lng: number };   // city centre, set at create or import time

  setlist?: StubSetlist;    // extended, see below
  photos?: StubPhoto[];     // extended, see below
  videos?: StubVideo[];
  links?: { label: string; url: string }[];
  privateNotes?: string;    // owner-only working notes. Never shown on a public stub.

  import?: {
    source: 'showbook' | 'paste' | 'csv';
    sourceId?: string;      // the Showbook show id, or the row number
    batchId: string;
    confidence: 'exact' | 'likely' | 'unmatched';
  };
}

interface StubSetlist {
  sets?: {                  // new, preferred
    name?: string;
    encore?: number;        // 0 = main set, 1 = first encore, 2 = second
    songs: SetlistSong[];
  }[];
  songs?: SetlistSong[];    // legacy flat list, still read
  source: SetlistSource;
  setlistfmId?: string;
  url?: string;
}

interface SetlistSong {
  // existing: title, encore, notes, isCover, originalArtist, genius*
  tape?: boolean;           // intro or outro played from tape; left out of playlists
}

interface StubPhoto {
  // existing: url, storageRef, caption, timestamp
  thumbUrl?: string;
  thumbRef?: string;
  alt?: string;             // description for screen readers
  takenAt?: string;         // "YYYY-MM-DDTHH:mm", wall-clock time at the venue
  width?: number;
  height?: number;
  featured?: boolean;       // preferred for cards, the home slideshow and Wrapped
}

interface StubVideo {
  provider: 'youtube';
  videoId: string;
  title: string;
  channel?: string;
  publishedAt?: string;
}
```

Rules that go with the model:

- **`showDate` is the truth for dates.** `date` (a Timestamp) stays for existing queries and is
  written as noon UTC on `showDate`, so it never lands on the wrong day in any US time zone.
  Readers use `showDate` when present and fall back to `date`.
- **Setlists are read through one function**, `normalizeSetlist()`, which returns sets whether the
  stored value is the new `sets` form or the legacy flat `songs` list. Writers always write `sets`.
- **Festivals are derived, not stored.** A venue whose name matches `/festival|fest\b/i`, with two
  or more of the user's stubs in the same year, is a festival. This is Showbook's `festivalOf`
  rule. It settles the main spec's "festival support: defer to v2" for the archive: one stub per
  set, grouped on screen.
- **Artist counting uses Showbook's `artistKeys` rule.** Double bills ("A / B", "A w/ B", "A, B")
  count for each act, and "The", "Trio", "Quartet", "Band" and "and Friends" are ignored when
  matching.
- **The user's own record wins.** A match from setlist.fm or anywhere else never overwrites an
  artist, venue, city or date the user entered. A mismatch may be shown once as a suggestion.
- **Companions stay free-text names** for now, which is what the wizard already stores.
  Showbook's `attendees` list includes the owner; the import drops the owner's own name.
- **Photo limit rises from 10 to 60 per stub.** 44 of Dylan's 129 shows have more than 10 of his
  own photos and the largest has 37. At about 400 bytes per photo entry, 60 photos stay far under
  Firestore's 1 MB document limit.
- **Deterministic ids for imports**: `imp-{batchId}-{rowKey}`. Running the same import twice
  writes the same documents and never duplicates a show.

Saved playlists live at `users/{uid}/playlists/{playlistId}`. Import batches live at
`users/{uid}/imports/{batchId}`.

### 2. Security rules

**Storage.** Today any signed-in user can write to any stub's photo folder and anyone on the
internet can read every photo. That has to change before personal archives go in.

- New path: `users/{uid}/stubs/{stubId}/{fileName}`.
- Write: only `request.auth.uid == uid`, JPEG, PNG or WebP, 10 MB or less.
- Read: the owner, or anyone when the stub's `visibility` is `public` (checked with
  `firestore.get()` from the storage rule).
- The old `stubs/{stubId}/{photoId}` path becomes read-only. Existing photos keep working and new
  uploads go to the new path.
- Note for reviewers: a Firebase download URL carries its own access token and is not checked
  against these rules. The URLs are stored only inside the stub document, so they are as private
  as the stub. If a stub goes from public back to private, its photo tokens should be reissued.

**Firestore.**

- `stubs`: the read rule is unchanged. Add size limits on create and update: `photos` at most 60
  entries, `links` at most 20, `privateNotes` at most 5,000 characters.
- `users/{uid}/playlists/**` and `users/{uid}/imports/**`: owner read and write only.
- `appleSongs/{songKey}`: any signed-in user may read; only Cloud Functions write.
- The index on `(userId, date desc)` already exists. No new index is needed.

**Public view of a stub.** `privateNotes`, `import`, `links` and any photo without `alt` are not
shown to anyone but the owner. They are still in the document, so anything truly sensitive belongs
in a private stub. This limit is stated in the visibility help text.

### 3. Loading data

One provider, `MyStubsProvider`, replaces the separate queries in `MyStubsPage` and
`AnalyticsPage`.

- It loads all of the signed-in user's stubs once with `where('userId', '==', uid)` and listens
  for changes.
- The archive, stats, Wrapped and Playlists all read from it. Filtering, sorting and statistics
  run in the browser, as in Showbook. This is fine into the low thousands of stubs.
- Firestore's persistent local cache is turned on (D5), which gives the installed app an offline
  archive. All reads and writes of `localStorage['stub:my-stubs']` are removed from
  `CreateStubPage`, `StubDetailPage`, `MyStubsPage`, `ProfilePage` and `useStub`.

### 4. Screens

Navigation: the bottom bar keeps five items; "My Stubs" becomes "Showbook" (D1). Inside the
section a tab row links **Shows**, **Stats** and **Make**.

| Route | Screen | Replaces |
|---|---|---|
| `/stubs` | Shows: the archive | `MyStubsPage` |
| `/stub/:id` | Show page | `StubDetailPage` |
| `/stubs/stats` | Stats (`/analytics` redirects here) | `AnalyticsPage` |
| `/stubs/import` | Import past shows | new |
| `/make` | Make hub | new |
| `/make/wrapped` | Wrapped | new; fulfils "Your Year Live" |
| `/make/playlists` | Playlists | new |

#### 4.1 Shows (`/stubs`)

- **Three views**: grid (default), list, calendar. The choice is remembered per browser.
  - Grid: cards grouped by year, newest first. A card shows the featured photo, or the first
    photo, or a typographic card built from the artist, venue and date. Festival sets carry a
    stamp such as "Newport Jazz Fest '26".
  - List: a real table, sortable by date, artist, venue, city, genre and rating.
  - Calendar: the current month grid, rebuilt so every day is a button with a full name
    ("Saturday 1 August, 3 shows").
- **Default sort is by show date**, not by when the stub was created. Same-day shows follow
  `sortIndex`.
- **Filters**: search (artist, venue, city, song title), year, genre, venue, who came, rating,
  visibility, and toggles for "has setlist", "has photos" and "needs checking" (imports with
  `confidence` other than `exact`). A live count says how many shows match.
- **Kept from My Stubs**: the summary tiles, the "you went, how was it?" banner for past stubs
  still marked going, the dashed style for going stubs, and On This Day.
- **Empty state** offers two ways in: "Add your first show" and "Bring in your past shows", which
  opens Import.

#### 4.2 Show page (`/stub/:id`)

Showbook's show page and the existing stub detail page become one page.

- Header: artist, venue, city, long date, festival stamp, hero photo.
- Facts: who came, days since the previous show, "your 3rd time seeing them", genre.
- Existing stub sections: rating, vibe check, highlights, standout song, story.
- Setlist: grouped by set and encore, with covers credited and tape intros marked. A link makes a
  playlist from this setlist.
- Videos: YouTube embeds, loaded only on press, captions on by default.
- Photos: gallery in the order taken. The lightbox is a native `<dialog>` with previous and next,
  arrow keys, and focus returned to the opening thumbnail.
- Links.
- Owner only: private notes, "same day" or festival lineup, "other times you saw them", "also at
  this venue", previous and next show, and the edit, find setlist, add photos and delete actions.
- Public stubs keep reactions, comments, sharing and the Open Graph tags.
- Every collapsible section is a `<button aria-expanded>` controlling a labelled region.

The create and edit wizard gains fields for genre, city and state, links and private notes. Its
setlist step writes `sets`, and its photo step asks for a description of each photo.

#### 4.3 Stats (`/stubs/stats`)

Ported from Showbook's `drawStats`, with the Stub-only numbers added.

- Filters: year and person.
- Tiles: shows, artists, venues, busiest month, most seen, longest gap, out of town, average
  rating.
- Charts: shows by month, map, genres, venues (top 10), night of the week, time between shows,
  who came along, seen more than once, top highlights.
- Every chart has a table version and can be walked with the arrow keys, as in Showbook. Charts
  are hand-built SVG components; no chart library is added.
- **Generalising the map.** Showbook's map and its "out of town" and "miles travelled" figures
  assume Richmond and a fixed table of city coordinates. Here, home is `user.location` and each
  stub carries `geo`. If the user has no home location, the map still draws and the two travel
  figures are left out with a prompt to set a home city. Cities far from the rest are listed as
  "Farther afield" so the map stays readable.

#### 4.4 Import past shows (`/stubs/import`)

This is the feature that makes the archive worth opening for a new user.

**Step 1, bring a list.** Three inputs:
- Paste text, one show per line. Each line needs an artist; a date, year or venue helps.
- Upload a CSV or spreadsheet export, then map its columns to artist, date, venue, city, state,
  genre and who came.
- (Dylan only, by script) Showbook's `shows.json`.

**Step 2, match.** Each row is looked up on setlist.fm through the existing `setlistfmProxy`:
the artist on that date, or within the given year if there is no date, preferring the user's home
region. Requests run one a second to stay inside setlist.fm's limits. Progress is saved to the
import batch document after every row, so closing the tab loses nothing; reopening resumes.

Each row ends in one of three states:
- **Exact**: artist, date and city all agree. The date, venue, city and setlist are offered.
- **Likely**: one or more candidates that fit partly. The user picks one or none.
- **Unmatched**: nothing found. The row can still be saved with what the user typed.

**Step 3, review.** A table of every row with its state and what would be saved. The user can
accept all exact rows at once, choose among candidates, edit any field, or skip a row. Nothing is
saved without being accepted.

**Step 4, save.** Accepted rows are written in batches. Imported stubs are `attended`, `private`,
unrated, and tagged with the batch. Rows saved as likely or unmatched show under "needs checking"
in the archive. A whole batch can be undone from the import page for 30 days, which deletes only
stubs from that batch that have not been edited since.

Rules carried over from Showbook's importers:
- The user's own venue and date win over a match.
- An artist name can be retyped when setlist.fm spells it differently.
- A festival day produces one stub per set, in running order.

#### 4.5 Wrapped (`/make/wrapped`)

A direct port. The slide drawing is plain canvas code and moves over almost unchanged.

- Pick a year and a palette; get 1080 by 1920 slides: the count, most-seen artists, venues, miles
  travelled, busiest month, night of the week, genres, songs heard live, festivals, busiest week
  and longest wait, first and last show, a wall of the user's own photos, At a glance, Every show,
  and a sign-off.
- Story player: 5 seconds a slide, pause, previous and next, arrow keys, swipe. With Reduce Motion
  on, it does not advance by itself.
- Each slide can be shared through the device share sheet or downloaded; all slides download as a
  zip with a text file of descriptions for alt text.
- **Slide content rules**: only the user's own photos, venue and city names, and numbers. No
  companion names. No artist images from third parties.
- The five palettes and their checked colour pairs come across as they are.
- Slides that need data the user lacks (no setlists, no home city, no photos) are skipped rather
  than shown empty.

#### 4.6 Playlists (`/make/playlists`)

- Build from a year, an artist, a venue, picked shows or picked songs. Order as played, each song
  once, or most played first. Covers and tape intros can be left out.
- Rename, reorder and remove songs. Copy as text and download as CSV work without Apple Music.
- **Find on Apple Music** matches each song in Apple's catalog. **Create in Apple Music** signs
  the user in with Apple's own MusicKit window and makes the playlist in their library.
- Saved playlists are stored under the user.

Server side, as Cloud Functions in `us-east1` beside the existing ones:
- `appleDeveloperToken` (callable, signed-in users): mints a 12-hour MusicKit token from the
  `.p8` key held in Secret Manager.
- `appleMatch` (callable): matches up to 50 songs a call, studio recordings winning ties over
  live versions, and caches each result in `appleSongs/{songKey}` so a song is looked up once
  across all users.

### 5. Design

Per D2: Showbook's theme system, app-wide.

- Three themes: **Night** (default), **Stage light**, **Mono**, chosen in Profile and remembered.
  The first visit follows the device's light or dark setting.
- Type: Big Shoulders Display for headings, Archivo for body, IBM Plex Mono for dates and
  metadata, replacing Outfit, DM Sans and JetBrains Mono. All three are open-licence fonts.
- Tokens are defined once in the `@theme` block of `src/index.css`, with a `data-theme`
  attribute on the root element as in Showbook. The `stub-*` colour names stay as aliases so
  untouched screens (Discovery, Artist, Venue, The Roadie) restyle without edits.
- `CLAUDE.md` still lists the original tokens (`#0D0D0D`, Druk Wide, Satoshi), which the code no
  longer uses. It is updated to the new tokens as part of this work.
- Minimum text size is 12px for metadata and 16px for body. No 8 to 10px text.
- The stub card keeps its ticket character (perforated edge, mono metadata) in the new palette.
  The round "S" gig stamp is the section mark for Showbook.

### 6. Accessibility

Held to WCAG 2.2 AA. Each phase is done only when it passes:

- axe-core with no violations on every new or changed route, in all three themes.
- Keyboard only: every action reachable, focus always visible, focus returned after dialogs.
- 200% and 400% zoom at 320px wide with no loss of content or two-way scrolling.
- Reduce Motion: no slideshow or story autoplay; Framer Motion transitions reduced.
- Forced colors mode: controls and focus remain visible.
- Contrast of every text and control colour in every theme and palette.
- Screen reader pass (VoiceOver) on the archive, a show page, the import review table and one
  chart.
- Targets at least 24 by 24 CSS px.

Product rules that follow from it:

- A stub cannot be made public while any of its photos has no description. The publish step
  lists the photos that need one.
- Photo upload asks for a description at the time of upload and allows "add later" for private
  stubs.
- Every chart has a table. Every Wrapped slide has a written description.
- Video embeds do not autoplay.

### 7. Dylan's import

Done by a script run on Dylan's Mac with his Firebase sign-in, not through the in-app import.
It is the first real test of the data model.

`scripts/import-showbook.ts`, using the Firebase Admin SDK:

1. Reads `../concert-catalog/data/shows.json`. It never writes to Showbook.
2. Maps each show to a stub (table below) with id `imp-showbook-{showId}`.
3. Dry run by default: prints what it would write and a count by field. `--write` commits.
4. Photos are a separate, later step behind `--photos` (D3). It uploads only Dylan's own photos
   (`source: "amazon-photos"`, 1,281 of them, already re-encoded without location data), with
   their thumbnails, descriptions, taken times and featured flags. Shows with more than 60 keep
   the featured photo and then the earliest 59; today no show has more than 37.
5. Never uploaded: the 128 posters and the 121 coverage photos.

| Showbook field | Stub field |
|---|---|
| `id` | `import.sourceId` |
| `artist` | `artistName` |
| `venue`, `city`, `state` | `venueName`, `city`, `state` |
| `date` | `showDate`, and `date` at noon UTC |
| order within a day | `sortIndex` |
| `genre` | `genre` |
| `attendees` minus "Dylan" | `companions` |
| `setlist.sets`, `setlist.url` | `setlist.sets`, `setlist.url`, `source: 'setlistfm'` |
| videos in `media` | `videos` |
| own photos in `media` | `photos` (only with `--photos`) |
| `links` | `links` |
| `notes` | `privateNotes` |
| `playlists` links (none set today) | `links`, labelled by service |
| `poster`, coverage photos, `daysSinceLast`, `dateDisplay` | not imported |

Every imported stub is `status: 'attended'`, `visibility: 'private'`, with no rating. Expected
result: 129 stubs, 61 with setlists (42 of them with more than one set), 4 videos, 15 genres,
39 venues, 16 cities.

## Phases

Each phase ends in something usable and is reviewed before the next starts.

| Phase | What ships | Done when |
|---|---|---|
| 0. Groundwork | Types, `normalizeSetlist`, `artistKeys`, `festivalOf` as tested modules; `MyStubsProvider`; local cache on and `localStorage` removed; storage and Firestore rules with emulator tests; Vitest added (the repo has no tests today) | `npm run build` and `npm test` pass; rules tests prove a second user cannot read or write another user's private photos |
| 1. Dylan's shows | `scripts/import-showbook.ts`, run without photos | 129 private stubs in Firestore; a second run changes nothing |
| 2. Archive and show page | `/stubs` and `/stub/:id` rebuilt; wizard fields added; themes in place | Every My Stubs feature in Goal 4 still works; accessibility checks pass |
| 3. Stats | `/stubs/stats` | Numbers match Showbook's stats page for the same 129 shows, apart from the listed differences (rating tiles added, home city from profile) |
| 4. Import | `/stubs/import` | A fresh test account pastes 20 lines and ends with 20 stubs, at least the exact matches carrying setlists; undo removes the batch |
| 5. Wrapped | `/make/wrapped` | Dylan's 2026 slides match Showbook's; share and download work on iPhone Safari and desktop Chrome |
| 6. Playlists | `/make/playlists` and the two Apple functions | A playlist built from a year is created in a real Apple Music library |
| 7. Photos (only after Dylan's explicit yes, D3) | `--photos` run; photo limit 60; description prompts | Dylan's photos show in the archive; all stay private |

## Phase 0 as built (2026-12-03)

Done on branch `showbook-phase-0`. Nothing is deployed.

Commands:

- `npm test`: unit tests for the modules in `src/features/journal/lib`.
- `npm run test:rules`: starts local Firestore and Storage emulators and runs `tests/rules`.
- `npm run emulators`, then `npm run dev:emu`: the app on http://localhost:5199 against local
  emulators and the emulator-only project `demo-stub-live`. Nothing reaches the real project.

Differences from the plan above:

- **`StubData` is kept, marked deprecated.** The unused `StubCard` component still reads it.
  Both go when the archive screens are rebuilt in Phase 2.
- **The upload path moved now, not in Phase 7.** The storage rules close the old
  `stubs/{stubId}/` path to new uploads, so the app had to start writing to
  `users/{uid}/stubs/{stubId}/` in the same change. Thumbnails and the 60-photo limit in the
  app are still Phase 7.
- **Old photos are tighter than "read-only".** They can be read by the stub's owner, or by
  anyone once the stub is public, and deleted by the owner.
- **A stub's `userId` cannot be changed** by its owner. Added to the Firestore rules.
- **Sign-out clears the device cache.** Firestore's local cache is wiped and the page reloads,
  so one person's private stubs are not left on a shared device.
- **The service worker no longer touches Firebase traffic** (`public/sw.js`, cache `v48`). It
  used to copy every GET response, including stored photos, into a cache that outlived
  sign-out. Activating `v48` deletes the older caches. Third-party images and API responses
  are still cached for offline use.
- **Artist keys ignore accents and keep non-Latin names**, which Showbook's rule did not.
  Grouping of the current 129 shows is unchanged.
- **43 type errors that were already on `master` are fixed**, because `npm run build` could not
  pass otherwise. `node_modules` was also missing the bundler's native module; `npm install`
  repaired it.
- **Emulator mode was added** (`emulatorMode` in `src/services/firebase/config.ts`) so the app
  can be checked end to end with a test account.

Deploy note: the new storage rules and the new app build must go out together. The build that
is live today uploads to the old path, which the new rules refuse. The storage rules read
Firestore, so the first deploy will ask to grant Storage that access.

## Phase 1 as built (2026-12-03)

The import script is written and tested, and **was run against the real project on
2026-12-03** with Dylan's go-ahead: 124 private stubs created. The other 5 shows were already
in his archive as stubs he made by hand (Fred Hersch & Esperanza Spalding 2023-02-03, Mike Dawes
2023-02-08, Joshua Redman 3x3 2023-02-15, Cory Wong 2023-02-21, Gogol Bordello 2026-03-21), so
they were skipped and left untouched. The account now holds 129 stubs, one per show. A second
run created nothing.

The same day, with Dylan's go-ahead, those 5 hand-made stubs were filled from Showbook with
`--fill-hand-made`: genre, city, state, country and map position on all five, companions on
three, and the setlist on Cory Wong. Nothing he wrote was changed; a field-by-field comparison
with the backup confirmed it. Each now carries `showDate` and
`import: { source: 'showbook', sourceId, linkedOnly: true }`, so later imports recognise it and
a batch undo must never delete it. The stubs as they were are saved at
`~/.config/the-stub-live/backups/2026-12-03-hand-made-stubs.json` (outside the projects folder,
readable only by him). His artist and venue names were kept where they differ from Showbook's
("Fred Hersch", "Joshua Redman", "Modlin Center for the Arts"), so stats count "Modlin Center"
and "Modlin Center for the Arts" as two venues until he changes one.

Commands:

- `npm run import:showbook`: dry run. Reads Showbook, prints what would be imported, contacts
  nothing.
- `npm run import:showbook -- --project <id> --email <address>`: compares with the real
  project and prints what is new. Writes nothing.
- Add `--write` to create the new stubs. `--emulator` in place of `--project` targets the
  local emulators. `--preview <file>` saves the mapped stubs as JSON to read first.

What it does, beyond section 7:

- **Create only.** A stub that already exists is never changed, so edits made in the app are
  safe and a second run creates nothing. Shows added to Showbook later are picked up by running
  it again. Shows that now differ between Showbook and the app are listed, not touched.
- **Setlists carry both forms**: `sets`, and the same songs as a flat `songs` list. The build
  that is live today (the-stub-live.web.app) reads only the flat list and its stub page fails
  without it. New code reads `sets`. Phase 2's wizard must remove `songs` when it saves `sets`.
- **Shows already recorded by hand are skipped.** A stub that did not come from an import, on
  the same day or the day either side, sharing an act or with one artist name containing the
  other, counts as the same show. `--include-duplicates` imports them anyway.
- **A setlist.fm page with no songs becomes a link** (14 shows).
- **Map positions come from Showbook's own city table**, read from `assets/app.js` as number
  pairs; nothing in that file is run.
- **London's "UK" state** becomes country `GB` with no state.
- **A record of the import** is kept at `users/{uid}/imports/showbook`.
- The archive now sorts by show date, and the artist counts on My Stubs, Profile and Stats all
  use the same rule (double bills count for each act).

Checked on the local emulators with a test account: 129 stubs created; a second run created
none; a rating added in the app survived a re-run; a venue changed in the app was reported and
left alone; the archive, stats and a stub page showed the imported shows. Showbook's
`shows.json` had the same checksum before and after.

Dry run on the real catalog: 129 stubs, 2022-02-13 to 2026-11-22; 61 with setlists (42 with
more than one set, 981 songs); 4 videos; 18 with links; 20 with private notes; 15 genres,
39 venues, 16 cities; all 129 with a map position.

## Phase 2 as built (2026-12-03)

Same branch. Nothing is deployed; the live site still runs the April build.

What shipped in the code:

- **Themes.** Night (default), Stage light and Mono, set by `data-theme` on `<html>`, chosen in
  Profile and remembered. The first visit follows the device's light or dark setting. Fonts are
  Big Shoulders Display, Archivo and IBM Plex Mono. The `stub-*` tokens now change with the
  theme, so every screen follows it. `tests/unit/contrast.test.ts` checks every text and
  control pairing in all three themes; the old palette failed 14 of 55 pairings, the new ones
  pass all.
- **Shows page** (`/stubs`, `ShowsPage.tsx`): grid by year with photo or typographic cards and
  festival stamps, a sortable table, and a rebuilt calendar; search, six filters and three
  toggles with a live count; tiles, the "how was it?" prompt for past going stubs, and On This
  Day. Sorted by show date.
- **Show page** (`/stub/:id`, `ShowPage.tsx`): the merged page from section 4.2, with a native
  dialog photo viewer, click-to-load videos, sets and encores, links, private notes, festival
  lineup, other times, also at this venue, and previous and next.
- **Wizard**: genre, city, state, links and private notes; a description for every photo; the
  setlist saved as sets, with song notes, cover credits and Genius links kept; an edit now
  updates only the fields the form can change.
- **Navigation**: "My Stubs" is "Showbook"; a Shows and Stats tab row; a Skip to content link.

Differences from the plan, and things found on the way:

- **Photo uploads could not have been saving.** A photo without a caption put an undefined
  value in the stub, which Firestore refuses, so the whole save failed. Fixed.
- **Editing a stub used to drop song notes and cover credits** and could stamp a made-up event
  id on it. Fixed by the narrower edit.
- **Reactions, comments and Share now show only on public stubs.** They had no use on a private
  one, and a shared link to a private stub cannot be opened by anyone else.
- **The show page no longer uses a third-party artist image as its hero.** It shows the stub's
  own lead photo, or the typographic card.
- **Visitors do not see private notes, links, or photos without a description**, as planned.
  The data is still in the document, as section 2 says.
- **Deleting a show now deletes its stored photos too.**
- **No "Bring in your past shows" link and no Make tab yet.** They arrive with Phases 4 and 5.
- **The wizard was extended, not redesigned.** Its controls now have names, states and full-size
  targets, but its layout and step flow are as before.
- `StubData` and the unused `StubCard` component are still there.

Accessibility, checked on the local emulators with a test account:

- axe-core (WCAG 2.0, 2.1 and 2.2 A and AA rules, plus best practices): no violations on the
  Shows page in all three views, the show page as owner and as visitor, both dialogs, Profile,
  and every wizard step, in all three themes.
- Keyboard: the skip link is first and works; focus is always visible; the photo viewer and
  dialogs keep focus inside, close on Escape and return focus; a focused control is kept clear
  of the fixed bars.
- 320px wide (the same as 400% zoom on a 1280px screen): no sideways scrolling on any of these
  screens. The table scrolls inside its own focusable region.
- No text under 12px on these screens. Targets are 24px or larger; most are 44px.
- Contrast: by the token test above.

Not checked:

- A real screen reader. Names, roles, headings and landmarks were read from the accessibility
  tree only.
- Forced colors and Reduce Motion were not emulated. The rules are in `src/index.css` and
  `MotionConfig`, but nobody has looked at the result.
- A real phone, and Safari.
- Screens outside this phase. The Home page has three kinds of axe violation (roles on 18
  cards, no main heading, a scroll area the keyboard cannot reach). Stats is clean but is
  rebuilt in Phase 3.

## Phase 3 as built (2026-12-03)

Same branch. Nothing is deployed.

- **Stats page** at `/stubs/stats` (`StatsPage.tsx`); `/analytics` redirects there. The old
  `AnalyticsPage` is removed.
- **Eight tiles**: shows, artists, venues, busiest month, most seen, longest gap, out of town,
  average rating.
- **Charts**, each with a "Show as a table" under it: shows by month, where (map), genres,
  venues, night of the week, time between shows, who came along, highlights. Then the list of
  artists seen more than once. Filters: year and who came.
- **Charts are hand-built SVG** (`charts/`), drawn at the real width of their box, so text is
  12px on a phone too. Each chart is one stop in the tab order; the arrow keys, Home and End
  move between its marks, and a line under the chart repeats the mark in text.
- **The map** uses each stub's own position and the home city on the profile. Cities more than
  500 miles from home are listed under it as "Farther afield". A label that has no room is
  left off, with a note; every city is in the table.

Matches Showbook: for the same 129 shows, every tile and every table on this page equals
Showbook's own stats page, read from the running Showbook the same day: 129 shows, 116 artists,
39 venues, busiest month Aug 2023 (14), most seen Thundercat (5), longest gap 97 days, 56 out
of town (43%), all 58 months, 16 cities, genres, venues, nights of the week, gaps, and the 24
repeat artists. The comparison was made twice: in a test on the mapped data, and on the page in
the running app after a round trip through the emulator.

Differences from Showbook, on purpose:

- "Who came along" lists companions only. Showbook also lists the owner, who was at every show.
- London is "London, GB" here and "London, UK" there.
- The gap labels are plain words ("1 to 7 days").
- An average rating tile and a highlights chart are added; both are empty until shows are rated.
- "Out of town" needs a home city. Without one the tile says so and the map draws no lines.
- The "Other" bar is an outline, not a paler bar.

Accessibility, checked on the emulator: axe finds no violations in any of the three themes,
with tables closed and with every table open; no sideways scrolling at 320px; no text under
12px; charts work from the keyboard. Not checked: a real screen reader on the charts, forced
colors, Reduce Motion, a real phone.

## Phase 4 as built (2026-12-03)

Same branch. Nothing is deployed.

The import page is at `/stubs/import` (`ImportPage.tsx`, with its parts in `import/`). It has
an Import tab beside Shows and Stats, and a link from the empty Showbook.

1. **Bring a list.** Paste one show per line, or upload a CSV, TSV or text file. Pasted lines
   are read as artist, venue, city, state, split on commas, dashes, tabs, `|` or `@`, with a
   date in any of the usual forms (2/21/2023 is month, day, year), a month and year, or a year.
   A file gets a column chooser, filled in from its headings. The page shows what it
   understood before anything else happens. One import takes up to 200 rows.
2. **Look up.** One row at a time, about a second apart. Each answer is saved as it arrives,
   so the page can be closed and the import carried on later from "Your imports".
3. **Check.** One card per show: what was typed, what will be saved, and the possible matches
   as a choice. Any field can be edited; changing the artist or date looks the show up again.
   Shows already in the Showbook are flagged and left unticked.
4. **Add.** Ticked shows become private, attended, unrated stubs tagged with the batch. An
   import can be undone for 30 days; a show edited since is kept.

How matching works (at most two requests a row):

- With a date: that artist on that day. If nothing is found, their shows that year in the typed
  city, or the home state, and any within three days of the typed date are offered.
- Without a date: that artist that year (or recently), first in the typed city or the home
  state, then anywhere. Nearer to home ranks higher.
- **Exact** means the artist and date agree, and the place too if one was typed. An exact
  match is chosen for the person. Anything less is offered and never chosen for them.
- What was typed always wins. A match only fills in what was left out, and brings the setlist.
  A match's state and map position are used only when its city is the city being saved.

Differences from the plan:

- **A row with no date cannot be added** until the person picks a match or types a date. The
  plan said an unmatched row could be saved as typed; that holds only when it has a date.
- **Rows live in a subcollection** (`users/{uid}/imports/{batchId}/rows/{key}`), not inside
  the batch document, so a long import cannot outgrow a document. Rules and a rules test cover
  it.
- **Review is a list of cards, not a table**, so it works at 320px and each control has its
  own label.
- The duplicate rule from Phase 1 moved to `lib/duplicates.ts` and the import script now uses
  the same one.

Checked on the emulators with a fresh test account, using real setlist.fm lookups:

- 21 pasted lines: 20 shows read, 1 line with no artist left out. First pass: 10 exact, 5 with
  possible matches, 5 with none. The page was reloaded at 11 of 20 and carried on from there.
- After picking matches and adding dates in review: 20 stubs created, all private, attended and
  unrated; 11 exact, 4 likely, 5 unmatched; 14 with setlists, stored as sets. One exact match
  (The Armed) has no setlist because setlist.fm has no songs for it.
- The 9 that were not exact showed under "Need checking" in the Showbook.
- One stub was edited, then the import undone: 19 removed, the edited one kept.
- A CSV in the ShowDB layout: columns chosen from the headings, a quoted "Earth, Wind & Fire"
  kept whole, the show already in the Showbook flagged and left unticked.
- axe: no violations on any step, or in the edit and undo dialogs, in all three themes. No
  sideways scrolling at 320px. No text under 12px.

Not checked: a real screen reader, forced colors, Reduce Motion, a real phone, an import of
more than 20 rows, and setlist.fm's behaviour under its rate limit.

Known limits:

- A comma inside an artist name ("Earth, Wind & Fire") splits a pasted line. It can be fixed in
  review, or avoided with a tab or a dash. Spreadsheet files do not have the problem.
- Only the first page of setlist.fm results (20 shows) is read. A busy artist's show in a year
  can be missing from the choices; adding the date or city to the line finds it.
- **setlist.fm (D4) now matters.** The import calls setlist.fm for every row, through the
  existing proxy function. The API key is sent from the browser, so anyone using the app can
  read it. That is how the app already worked, but an import makes far more calls. Before a
  public launch: get setlist.fm's answer on product use, and move the key into the proxy.

## Phase 5 as built (2026-12-03)

Same branch. Nothing is deployed.

Wrapped is at `/make/wrapped` (`src/features/make/WrappedPage.tsx`, with its parts in
`wrapped/`). `/make` is a small hub page that lists it. A Make tab sits beside Shows, Stats and
Import, and the Showbook item in the bottom bar stays lit on `/make`.

- **Pick a year and colours, press "Make my Wrapped".** The year offered first is the newest
  with more than three shows. Five palettes (Stage light, Neon night, Sunset, Mono red, Garden).
  Changing the colours redraws slides already on the page.
- **Slides** are 1080 by 1920 PNGs drawn on canvas in the app's own fonts: Cover, Shows, Most
  seen (or "No repeats"), Venues, Road trips, Months, Night of the week, Genres, Songs, one per
  festival, Streaks, First and last, Photos, At a glance, Every show, Thanks. A slide is left
  out when there is nothing for it: Road trips needs a home city and a trip, Genres needs
  genres, Songs needs setlists, Photos needs four photos that load.
- **Each slide** has Download, Share and Copy description. The description is also the
  picture's alt text on the page. "Download all (zip)" gives every slide and a
  `descriptions.txt`. Share uses the device share sheet where the browser can share files;
  where it cannot, it downloads the slide and says so.
- **Play as a story**: full screen, five seconds a slide, Pause, Previous, Next, arrow keys and
  swipe. It stops on the last slide ("Play again"). With Reduce Motion on it opens paused and
  only moves when Play is pressed.
- **What goes on a slide**: the person's own photos, artist, venue and city names, and numbers.
  Companion names never appear (a test checks this). No third-party artist images.

How the numbers are worked out (`wrapped/data.ts`, tested):

- Shows marked "going" are left out. Artists are counted the way the archive counts them
  (double bills split, "Julian Lage Trio" counted as Julian Lage).
- A trip is a run of shows in one city, away from the home city, no more than three days apart.
  Miles are the round trip from home, to the nearest ten.
- Songs leave out intros played from tape. The song "heard most" must be heard at two shows.
- Photos: one a show, featured photos first, and none whose description says it is a selfie,
  food, a ticket and so on. Up to nine.

Compared with Showbook's own 2026 Wrapped for the same 38 shows: 13 of the 15 slide
descriptions are word for word the same. The two that differ are the photo ones (no Photos
slide, and "Photos taken 0" where Showbook says 301), because photos are not imported (D3).

Differences from Showbook:

- On At a glance the labels sit a little lower, so the tail of the "g" in "Aug" no longer
  touches "Busiest month".
- Previous and Next in the story stay focusable at the first and last slide (marked as
  unavailable), so keyboard focus is never lost.
- The story shows "Slide 2 of 16: Shows" in words as well as the progress bars.

Checked on the emulators with the 129 imported shows, a home city of Richmond and six test
photos:

- 2026 made 16 slides, each 1080 by 1920. Other years build too (2022: 14 slides, 2023: 15,
  2024: 14, 2025: 14).
- Story: plays, pauses, moves with buttons and arrow keys, stops on the last slide, plays
  again. Escape and Close return focus to "Play as a story". With Reduce Motion simulated it
  opened paused and stayed on slide 1.
- The zip held 16 PNGs and `descriptions.txt`; a zip from the same code passes `unzip -t`, with
  accented names intact. Copy description copied the right text. A colour change redrew all 16.
- axe: no violations on `/make`, on `/make/wrapped` with slides, or in the story, in all three
  themes. No sideways scrolling at 320px. At 320 by 256 (400% zoom) the story scrolls down and
  the slide keeps its size. No text under 12px. Every control at least 24px; most are 44px.
- Keyboard: the whole flow with Tab, Enter, Space, arrows and Escape. Focus moves to the
  "Your 2026 in 16 slides" heading when the slides are ready.

Fixed along the way, outside Wrapped itself:

- **Focus ring in the full-screen viewers.** The photo viewer (Phase 2) and the story are
  always dark, but took the theme's focus colour, which in Stage light was 1.8:1 against the
  dark backdrop. They now carry their own light ring (12.5:1). `contrast.test.ts` guards it.
- **Section tabs at 320px.** With a fourth tab they ran 18px off the screen. They are now
  narrower on small screens and wrap if they ever need to.

Not checked: iPhone Safari (the phase gate asks for share and download there, and it cannot
be tested from here), the share sheet on any real device, a real screen reader, forced colors,
the Reduce Motion setting itself (only simulated), and real photos on slides.

Known limits:

- **Photos on slides need a Storage setting in production.** A canvas can only use a picture
  from another site if that site allows it. The emulator does; the real Storage bucket needs a
  CORS setting added before photos will draw. Until then a photo that cannot load is skipped
  and the slides are made without it. This matters only once photos are uploaded (Phase 7).
- The song "heard most" is named with the show's first act, because a setlist does not record
  which act played each song except on a double bill with named sets.
- The story's live announcement says the slide number and name. The full description is the
  picture's alt text, which a screen reader reads when it reaches the picture.
- The photo viewer's Previous and Next (Phase 2) still switch off at the ends and drop focus
  there. The story does not. Worth bringing the viewer in line.
- Making slides holds about 4 MB of pictures in memory until the page is left.

## Phase 6 as built (2026-12-03)

Same branch. Nothing is deployed. **The phase gate is not met yet**: "a playlist built from a
year is created in a real Apple Music library" needs the functions deployed with Dylan's
MusicKit key, and Dylan signing in to Apple Music. Everything up to that point is built and
checked locally against a stand-in for Apple.

Playlists is at `/make/playlists` (`src/features/make/PlaylistsPage.tsx`, with its parts in
`playlists/`). It is listed on the Make page, and a show page's setlist has a "Make a playlist
from this setlist" link for the owner.

- **Build** from a year, an artist, a venue, shows you pick or songs you pick. Order: as
  played, each song once, or most played first. Covers and tape intros can be left in or out.
  The pickers have a search box that matches artist, venue, date and song titles.
- **Edit**: rename, describe, move songs up and down, remove them.
- **Without Apple Music**: Copy as text, Download spreadsheet (CSV), Save. Saved playlists are
  at `users/{uid}/playlists/{id}` and can be opened again or deleted.
- **Find on Apple Music** looks each song up, 15 at a time, and shows the match, its cover
  picture and a 30-second sample button, or "Not found on Apple Music".
- **Create in Apple Music** opens Apple's own sign-in window (MusicKit), then makes the
  playlist in the person's library from the songs that were found. The app never sees their
  Apple password. The playlist is saved with a link to it in their library.

Server side (`functions/appleMusic.js`, logic in `functions/appleMusicLogic.js`), both in
`us-east1`, both for signed-in users only:

- `appleDeveloperToken` signs a 12-hour MusicKit token with the key held in Secret Manager.
- `appleMatch` takes up to 50 songs a call. For each it searches Apple's catalog for the title
  with the performer, then the title alone; for a cover it then tries the original artist. A
  match needs the same title and at least a partly matching artist. A studio recording wins
  over a live, remix or karaoke version. Each answer is cached in `appleSongs/{id}` for
  everyone; a miss is tried again after 30 days.
- A person can look up 1,500 uncached songs a day (`appleUsage/{uid}`, which no client can
  read or write).

**To switch Apple Music on** (Dylan, once):

1. `firebase functions:secrets:set APPLE_MUSIC_PRIVATE_KEY --data-file <path to AuthKey_….p8>`
   (the same MusicKit key Showbook uses, in `~/.config/concert-catalog/`).
2. Create `functions/.env.the-stub-live` with `APPLE_TEAM_ID=…` and `APPLE_KEY_ID=…`.
3. Deploy functions, rules and hosting together.
4. Build a playlist from a year, Find on Apple Music, Create in Apple Music.

Until then both functions answer "Apple Music is not set up for this app yet", and the page
says so; copy, download and save still work.

**A field added to setlists: who played.** Showbook keeps the performer's name as setlist.fm
gives it, and credits playlist songs with it. 11 of Dylan's 61 setlists differ from the show's
own artist ("King Gizzard & the Lizard Wizard" for "King Gizzard", "Spoon" for "Margaret
Glaspy & Spoon", "Joshua Redman" for "Redman, Mehldau, McBride, Blade"). That name is what
finds the song on Apple Music. So:

- `StubSetlist.artist` (optional) holds it when it is not the stub's own artist.
- The Showbook importer and the in-app import both fill it in. The wizard keeps it while the
  setlist stays the same one.
- **Dylan's 129 live stubs were imported before this**, so their setlists lack it.
  `npm run import:showbook -- --project the-stub-live --email … --add-setlist-artists` lists
  the stubs it would change (a dry run), and with `--write` adds that one field to each. It
  touches nothing else, and only where the stub still holds the imported setlist. Checked on
  the emulator: 11 added, and a second run found nothing to do. **Run on the live project
  on 2026-12-03 with Dylan's "Yes, add them"**: the dry run listed the same 11, the write
  added them, and a second dry run found nothing left to add and no stub that differs from
  Showbook.

Compared with Showbook's own playlists for the same 129 shows:

- Every year (2022 to 2026) in all three orders, and 2026 with covers off and tape on: 16 of
  16 identical, song for song, with the same credits and "played N times".
- Seven artists and three venues: 11 of 12 identical. The one difference is on purpose. For
  "Thundercat, most played first" Showbook's description says 2 shows and this one says 3:
  Showbook leaves out a show whose songs had all been heard at an earlier one.

Differences from Showbook:

- The show count in a description counts every show drawn on (above).
- Titles in other scripts (Korean, Japanese) can match on Apple Music. Showbook reduces them
  to nothing and never finds them.
- The one "214 songs · 16 shows" line became "214 songs", since the description already says
  how many shows.
- Delete asks in a dialog, with "Keep it" first.
- A saved playlist opened later keeps its Apple Music matches (shown as "On Apple Music"), so
  it can be created without looking the songs up again.
- CSV cells that start with `=`, `+`, `-` or `@` are written as text, so a spreadsheet app
  cannot run a song title as a formula.
- Move up and Move down stay focusable at the ends of the list.

Rules: a saved playlist must have a name (up to 200 characters), a description (up to 1,000)
and a list of up to 500 songs. `appleUsage` is closed to all clients. Three new rules tests.

For local work there is a stand-in for Apple's catalog: `npm run fake:apple` (port 8787), then
`npm run emulators` (which now also runs the functions) and `npm run dev:emu`. The stand-in
writes a throwaway signing key to `functions/.secret.local` and test settings to
`functions/.env.local`. Both are ignored by git and never deployed, and the stand-in checks
the signature on every request, so token signing is exercised end to end. The functions only
use a stand-in address when running on the emulator.

Checked on the emulators with the 129 imported shows:

- Signed out, `appleDeveloperToken` refuses. Signed in, it returns an ES256 token with the
  team and key ids and a 12-hour life, and the stand-in accepts its signature.
- An artist playlist of 26 songs: 5 found, 21 not found. "Them Changes" matched the studio
  recording, not the live or karaoke versions also on offer. For a cover with no match it
  went on to search for the original artist. 26 answers were cached and 26 lookups counted
  against the day's allowance.
- Reorder, remove, samples, copy, CSV, save, open, delete, both pickers and their search, the
  "pick at least one" message, and the link from a show page.
- Create, with Apple's MusicKit and library API replaced by stand-ins in the page: it
  configured MusicKit, asked for sign-in, posted the five found songs with both tokens, saved
  the playlist with its library id, and moved focus to the new "open in Apple Music" link.
- axe: no violations in all three themes on the page with matches, with each picker open, and
  in the delete dialog; nor on `/make` or a show page with the new link. No sideways scrolling
  at 320px. No text under 12px. Controls are at least 36px, most 44px, apart from date links
  inside a line of text.
- Keyboard, with real key presses: move, remove and the dialog, with focus staying on the
  song that moved and returning to Delete after Escape.

Not checked: Apple's real catalog, Apple's real sign-in window and a real library (the gate),
how well real songs match, Apple's rate limits, a real screen reader, forced colors, a real
phone, and playlists of more than 100 songs in a real library (the code adds the rest 25 at a
time, as Showbook does).

Known limits:

- Matching uses Apple's United States catalog. The function accepts another storefront, but
  the page does not send one yet.
- Any signed-in user can ask for a developer token. That is how MusicKit works: the token is
  meant for the browser, lasts 12 hours and cannot read anyone's library by itself. Before a
  public launch, consider App Check on both functions.
- The arrow and cross buttons have spoken names ("Move up: Them Changes") but no visible
  words. Someone using voice control has to use its numbered overlay for them.
- Samples are short clips of music, played only when asked for. They have no text
  alternative beyond the song's title and artist.
- At 400% zoom the app's top bar and bottom bar together leave about 110px for the page. That
  is true of every screen in the app, not new here.
- The choice of year or artist and an unsaved playlist are forgotten on leaving the page.

## Forced colors, Reduce Motion, and the first deploy (2026-12-03)

Before deploying, the two checks the earlier phases had left open were run in a real
Chromium (Playwright, kept outside the repo) against the emulators, on every Showbook screen:
Shows (grid, filters, list, calendar), a show page, Stats, Import, Make, Wrapped and its
story, Playlists and its dialog, the wizard's first step, Home and Profile.

**Forced colors** (light palette, and a dark palette with the app left on its light theme,
which is the worst case). Found and fixed:

- Filled buttons ("Make my Wrapped", "Play as a story", "Build playlist") lost their edge and
  read as loose text. Filled buttons and links now get an outline in this mode.
- The palette swatches on Wrapped and the story's progress bars went blank. They now keep
  their own colours.
- Charts kept the theme's colours, so on a dark palette with the light theme the bars and
  their labels were nearly invisible. Charts now use the system's colours: marks and words in
  the text colour, the picked-out mark in the highlight colour, grid lines in grey.
- Map labels smeared, because their halo kept the theme's surface colour. It takes the page
  colour now.
- The focus ring on a chart mark kept the theme's colour (1.8:1 on a dark palette). The ring
  uses the system highlight colour in this mode.

Already right: borders on cards, fields and outline buttons; the current tab, selected view
and pressed buttons (outlined); ratings (★ and ☆ are different characters); calendar days.

**Reduce Motion**, with the real setting emulated: the story opens paused and stays on its
first slide; no animation was left running and no transition was longer than a blink; smooth
scrolling is off.

Not checked, still: a real screen reader, a real phone, Windows' own high-contrast themes
(the emulation uses Chromium's two built-in palettes), and the older screens (search, artist,
venue, event, The Roadie), which were restyled but not audited. Home's loading placeholders
are plain blocks that vanish in forced colors; the page still loads normally.

**Deployed** to `the-stub-live` the same day, with Dylan's "Check, then deploy": Hosting (the
new build), Firestore rules and Storage rules. Checked afterwards: the live site serves the
new build and service worker (`stub-live-v48`), a deep link answers, and a signed-out visit
to `/stubs` goes to the sign-in page with no console errors. Signed-in use on the live site
is Dylan's to try.

Not deployed: Cloud Functions. `appleDeveloperToken` and `appleMatch` need the MusicKit key
set as a secret first, so the Playlists page says Apple Music is not set up. The other
functions are as they were in April.

## Phase 7 as built (2026-12-03)

Built and checked on the emulators, then run on the live project the same day (see "The live
upload" below). The app changes are not deployed yet.

**The upload** is its own script, `scripts/import-showbook-photos.ts` (`npm run import:photos`),
with the parts that decide things in `scripts/lib/photos.ts` (tested):

- A dry run by default. `--write` uploads. `--only <showId,…>` does a few shows first.
- It takes only the owner's own photos (`source: "amazon-photos"`), each with its thumbnail,
  description, taken time and featured mark, in the order taken. Pictures from reviews and the
  web, and every poster, are never read.
- Before contacting anything it reads every file's header. A file that is not a JPEG, is over
  10 MB, or says where it was taken stops the run. All 2,562 of Dylan's files (1,281 photos and
  their thumbnails) pass: none carries camera or location data, and the largest side is 1600px.
- Files go to `users/{uid}/stubs/{stubId}/{id}.jpg` and `{id}-t.jpg`, which the storage rules
  keep to the owner. They are marked for the browser's own cache only, not shared caches.
- A stub that already has photos is never touched. The stub is checked again at the moment of
  writing, and if it gained photos meanwhile the files just uploaded for it are deleted.
- Running it again does only what is left. A hand-made stub linked to its Showbook show gets
  that show's photos.
- `--remove` is the undo: it takes the imported photos off the stubs and deletes their files,
  and leaves photos added in the app alone. A dry run unless `--write` is given.
- `--set-cors <addresses>` lets pages at those addresses draw the photos on a canvas, which
  Wrapped's cover and photo wall need. Today the live bucket allows none, so Wrapped would
  skip the photos until this is set.

**In the app:**

- The limit is 60 photos a stub, up from 10 (the rules already said 60).
- Photos added in the app now get a thumbnail (480px) and their size recorded, like imported
  ones, so grids and cards load small files. The picture is redrawn before upload, which drops
  whatever the camera wrote into it, including where it was taken.
- Editing a show: one photo can be chosen for the card ("Show on the card"), or the first is
  used. Removing a photo now deletes its thumbnail file too; before, the thumbnail was left
  behind in storage.
- A show page tells its owner how many photos have no description, with a link to add them.
- The photo viewer's Previous and Next stay focusable at the first and last photo (the known
  limit noted in Phase 5).

**What to know about privacy** (for D3):

- The storage rules keep the files to their owner; a public stub opens its own photos to
  others, and nothing else does. Rules tests cover a second user and a signed-out visitor.
- Each file also has a long, unguessable link of its own, which is how the app shows it. The
  links are stored only inside the stub, so they are as private as the stub. Anyone who is
  given such a link can open that one picture without signing in.
- The script adds photos only to private stubs, so only Dylan can see them or their links.
  (This line first said "every imported stub is private". That was wrong for the 5 hand-made
  stubs; see below.)
- The files are held by Google (Firebase Storage) in Dylan's own project: about 0.37 GB.

Checked on the emulators with all 1,281 photos:

- Dry run, a three-show upload, then the rest: 125 stubs, 1,281 photos. A second run found
  nothing to do.
- A show page with 15 photos and one with 36: the grid loads thumbnails (480px at most), the
  viewer loads the full picture, every photo has its description, and focus stays put at both
  ends of the viewer and returns to the grid on closing.
- Editing: chose a card photo, removed a photo, added a new one, saved. The stub held 15
  photos with the right one marked; the removed photo's two files were gone; the new one had a
  thumbnail and its size. No file was left unlisted and no listed file was missing.
- `--remove` on that show took off the 14 imported photos, deleted 28 files and kept the one
  added in the app. Uploading again then left that stub alone, as a stub with its own photos.
- Wrapped for 2026 now makes its Photos slide, and its description matches Showbook's word
  for word ("I took 301 photos at shows in 2026. A wall of 9 of them from the stage.").
- axe: no violations in all three themes on the Shows grid with photos, a 36-photo show page,
  the viewer, and the edit screen. No control under 24px on the edit screen.

The pictures themselves were not looked at during testing: checks read counts, sizes, file
names and whether each picture loaded.

Not checked: the upload against the real project (it has not been run), how the Shows grid
feels on a slow phone with 125 thumbnails, a real screen reader, and forced colors on the
photo screens (they use the same borders and native controls checked before the deploy).

### The live upload (2026-12-03), and a mistake found during it

With Dylan's "Yes, upload them", the photos went to the live project: **1,238 photos on 120
private stubs**, 2,476 files, 359 MB. Checked afterwards: every photo has its description and
thumbnail; no file is unlisted and no listed file is missing; a file answers 403 without its
own link, and 403 at the bucket's plain address; a second dry run finds nothing to do.

**The mistake.** This document said every imported stub is private. That is true of the 124
stubs the import created. It is not true of the 5 stubs Dylan had made by hand, which the
import only linked to their Showbook shows: all 5 are **public**. Two things followed.

1. The first two-show trial put 15 photos on one of them (Cory Wong, 2023-02-21). The check
   run straight after showed a stub with photos that was not private. The photos were taken
   off and their 30 files deleted about two minutes after they went up.
2. Phase 1's `--fill-hand-made` had copied "who came" from Showbook onto three of the public
   stubs (5 names in all), and the show page showed "Who came" to any signed-in visitor.

Who could have seen either: the app has one account, Dylan's, and a public stub can only be
read by someone signed in. So nobody else was in a position to see them.

What was changed so it cannot happen again:

- The photo script never adds photos to a stub that is not private, and checks again at the
  moment of writing. It lists such stubs as "Not private" with the number of photos held back.
- `--fill-hand-made` no longer copies who came, private notes or links onto a stub that is
  not private. Tests cover public, friends and unmarked stubs.
- The show page shows "Who came" to the owner only.

Still open, each needing Dylan's word:

- The names on the three public stubs stay. Asked whether to put `companions` back to how it
  was before the fill, Dylan said to leave them (2026-12-03). Once the app update is deployed,
  the show page shows "Who came" to him only; the names remain in those public stub documents.
- **43 photos are held back** from the 5 public stubs. He can make those stubs private and
  run the script again, or add photos to them himself in the app.
- The app changes were deployed the same day with Dylan's "Yes, deploy it" (hosting only):
  the 60-photo limit, thumbnails for new uploads, the card-photo choice, the thumbnail
  clean-up on removal, and the "Who came" change above. The live site serves that build.
- The canvas setting was set the same day with Dylan's "Yes, set it": the bucket lets
  `https://the-stub-live.web.app` and `https://the-stub-live.firebaseapp.com` read files for
  drawing (GET only). Checked: a request from either address is allowed, one from another
  site gets no such permission, and a file still answers 403 without its own link. Wrapped on
  the live site, signed in, is Dylan's to try.

Also learned: the storage service now and then answers "internal error, try again". The first
full run stopped on one after 25 stubs. The script now retries, and the second run finished
the remaining 94.

## Posters and review pictures (2026-12-03)

This reverses a non-goal. The plan left posters and review photos in local Showbook as "other
people's artwork", and Showbook's own code marks every poster `private`: "fine in a personal
catalog, never published". On 2026-12-03 Dylan said there is nothing wrong with having them,
and chose to bring them in **and let them show on public stubs too**, each with its credit and
a link to where it was found. Built and checked on the emulators, then **uploaded to the
live project the same day with his "Yes, upload them"**: 128 posters and 121 review pictures.
Checked afterwards: every review picture has its credit, no file is unlisted and none is
missing, a second dry run finds nothing to do, and his own 1,238 photos are untouched and
still only on private stubs. Posters are on all 5 public stubs, as chosen. The site and the
Firestore rules were deployed the same day with his "Yes, deploy them"; the live site serves
that build. Signed-in use is Dylan's to try.

What they are, in Showbook today: 128 posters (87 of them a photo of the artist standing in
for a poster, 24 tour posters, 10 show posters, 7 pieces of event art) and 121 pictures from
reviews across 47 shows. 67.6 MB with thumbnails. Every review picture has a credit and a
source link. One poster (Butcher Brown, 2023-08-04, an artist photo) names no source.

**Data.** Two new optional fields on a stub, kept apart from `photos` so that everything that
means "the owner's own photos" (Wrapped, the photo counts, the photo filter, the 60 limit)
stays true:

- `poster`: the picture, its thumbnail, description, size, what it is (`kind`), `sourceUrl`,
  `sourceName` and a note.
- `coveragePhotos`: up to 40 photos, each a `StubPhoto` with `credit`, `sourceUrl` and
  `sourceName`. The rules enforce the 40 (one new rules test).

Files sit in the stub's own storage folder as `poster.jpg`, `poster-t.jpg` and `c-<id>.jpg`.

**The upload** is `scripts/import-showbook-posters.ts` (`npm run import:posters`): a dry run
by default, `--write`, `--only`, and `--remove` as the undo. A stub that already has a poster
keeps it; one that already has review pictures keeps those. Unlike the owner's own photos,
these go onto every linked stub, public ones included, and the dry run lists the stubs other
people can see.

**In the app:**

- The card's picture is, in order: a photo the owner chose for the card, the poster, the
  owner's first photo, the typographic card. Showbook always puts the poster first; here an
  explicit choice of the owner's wins. A wide banner or logo is shown whole, not cropped.
- A show page puts what the poster is, a link to its source and its note under it.
- A "From reviews" section holds the review pictures. Each has its credit under it, and the
  viewer shows the credit with a link to the source.
- Deleting a show deletes its poster and review pictures too. Editing and saving keeps them.
- Wrapped is unchanged: it uses the owner's own photos only.
- **The "Stub It" tab is gone** from the bottom bar (Dylan: no longer needed with Showbook).
  Adding a show is "Add a show" in Showbook, and the "Stub It" buttons on events still start
  a stub for that event. The Showbook tab stays lit on the add-a-show screens.

Checked on the emulators: 128 posters and 121 review pictures uploaded, and a second run found
nothing to do; the grid shows 127 posters, one chosen photo and one typographic card; a show
page shows the poster with its caption and link, and the review gallery with all credits;
deleting a show left no file behind; `--remove` on one show deleted its 6 files and left its
37 own photos alone; editing and saving kept the poster and review pictures. axe: no
violations in all three themes on the grid, a show page and the viewer. No sideways scrolling
at 320px.

**Worth knowing.** These are other people's pictures. On a private stub only Dylan sees them.
On a public stub anyone signed in sees them, with credit and link. Wikimedia Commons pictures
are licensed for reuse with credit; most of the rest (press photos, posters, review photos)
are not licensed to him. That is a small risk while the app has one user, and a real question
before other people are invited in or stubs are shared widely.

Not checked: the upload against the real project, a visitor's view of a public stub with a
poster (the code shows it to everyone; the storage rules that allow it are tested), a real
screen reader, and forced colors on the new caption and credits.

## Files

| File | Change |
|---|---|
| `src/types/stub.ts` | One `StubRecord` type with the new fields; remove unused `StubData` |
| `src/hooks/useStub.ts` | Import the type; remove `localStorage` |
| `src/features/journal/MyStubsProvider.tsx` | New: one load of the user's stubs |
| `src/features/journal/lib/*.ts` | New pure modules: `setlist`, `artists`, `festival`, `stats`, `relations`, `filters`, each with tests |
| `src/features/journal/MyStubsPage.tsx` | Replaced by `ShowsPage.tsx` plus `views/Grid`, `views/List`, `views/Calendar` |
| `src/features/journal/StubDetailPage.tsx` | Rebuilt as the merged show page |
| `src/features/journal/CreateStubPage.tsx` | New fields; writes `sets`; photo descriptions; no `localStorage` |
| `src/features/journal/import/*` | New: parse, match, review, save |
| `src/features/analytics/AnalyticsPage.tsx` | Replaced by `StatsPage.tsx` and `charts/*` |
| `src/features/make/*` | New: hub, `wrapped/` (data, draw, story player), `playlists/` |
| `src/features/social/ProfilePage.tsx` | Remove `localStorage`; theme choice |
| `src/components/layout/BottomNav.tsx`, `src/App.tsx` | Nav label and routes |
| `src/services/firebase/config.ts` | Persistent local cache |
| `src/services/firebase/storage.ts` | New path, thumbnails, limit 60 |
| `src/index.css` | Theme tokens and `stub-*` aliases |
| `firestore.rules`, `storage.rules` | As in section 2 |
| `functions/appleMusic.js`, `functions/index.js` | Two callables |
| `scripts/import-showbook.ts`, `scripts/lib/showbook.ts` | Dylan's import |
| `THE-STUB-LIVE-SPEC.md`, `CLAUDE.md` | Point the Journal and Analytics sections here; update the festival decision and design tokens; change WCAG 2.1 to 2.2 |

## Risks

| Risk | What we do about it |
|---|---|
| setlist.fm declines product use | Import still works from what the user typed, without matching or setlists. Playlists then depend on setlists typed by hand. Ask early (D4). |
| setlist.fm rate limits during a large import | One request a second, saved progress, resume. Move matching to a queued function if people abandon imports. |
| YouTube search quota is shared by all users | Video finding is not in these phases. Videos arrive only by import or pasted link. |
| Apple Music needs a paid Apple Developer membership and its terms accepted | Dylan already has the key. Playlists is the last feature phase, so nothing else waits on it. |
| The theme change touches screens outside this spec | `stub-*` aliases keep them working; a contrast pass on those screens is part of Phase 2. |
| Client-side stats slow down on very large archives | Fine to a few thousand stubs. Past that, precompute per-year summaries in a function. |
| Family photos become reachable | Private by default, owner-only storage rules, tested in Phase 0, and no upload before D3. |

## Not checked while writing this

- What stubs already exist in the live Firestore project, and whether any use fields this spec
  does not list.
- Whether thestub.live is currently deployed and which build it serves.
- setlist.fm's current API terms and rate limits; the numbers above are from memory of their
  documentation and need confirming.
- Whether `firestore.get()` in storage rules is enabled for this project's default database.
