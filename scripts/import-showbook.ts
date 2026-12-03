// Brings the shows in the Showbook catalog into The Stub Live as private stubs.
//
//   npm run import:showbook                                  dry run, touches nothing
//   npm run import:showbook -- --emulator --uid <uid>        compare with the local emulator
//   npm run import:showbook -- --emulator --uid <uid> --write
//   npm run import:showbook -- --project <id> --email <you>  compare with the real project
//   npm run import:showbook -- --project <id> --email <you> --write
//
// It only reads Showbook. It only creates stubs that are not there yet: a stub that already
// exists is never changed, so running it again is safe. A show you already recorded by hand
// is skipped, unless you add --include-duplicates. Photos are not part of this script.
//
// --fill-hand-made adds Showbook's genre, place, setlist, links and notes to those hand-made
// stubs where they have none, and never changes what you wrote. With --write it needs
// --backup <file>, where the stubs are saved as they were before the change.
//
// --add-setlist-artists adds one thing to shows already imported: who played, as the setlist
// names them ("King Gizzard & the Lizard Wizard"), where the stub's setlist has no such name
// and is still the setlist that was imported. Nothing else on the stub is touched.
// See docs/superpowers/specs/2026-12-03-showbook-archive-design.md, section 7.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  SHOWBOOK_BATCH, findHandMadeMatches, mapShows, planFill, planSetlistArtist, readCityCoords, sourceFingerprint,
  type ExistingStub, type FillPlan,
  type ImportedStub, type ShowbookShow,
} from './lib/showbook.ts';

const EMULATOR_PROJECT = 'demo-stub-live';
const EMULATOR_FIRESTORE = '127.0.0.1:8686';
const EMULATOR_AUTH = '127.0.0.1:9099';

const { values: args } = parseArgs({
  options: {
    catalog: { type: 'string', default: '../concert-catalog' },
    'owner-name': { type: 'string', default: 'Dylan' },
    uid: { type: 'string' },
    email: { type: 'string' },
    emulator: { type: 'boolean', default: false },
    project: { type: 'string' },
    write: { type: 'boolean', default: false },
    'include-duplicates': { type: 'boolean', default: false },
    'fill-hand-made': { type: 'boolean', default: false },
    'add-setlist-artists': { type: 'boolean', default: false },
    backup: { type: 'string' },
    preview: { type: 'string' },
    help: { type: 'boolean', default: false },
  },
});

function fail(message: string): never {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

if (args.help) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 21).join('\n'));
  process.exit(0);
}

const hasTarget = args.emulator || !!args.project;
if (args.emulator && args.project) fail('use --emulator or --project, not both.');
if (args.project?.startsWith('demo-')) fail('"demo-" projects exist only in the emulator. Use --emulator.');
if (args.write && !hasTarget) fail('--write needs --emulator or --project <id>.');
if (args['fill-hand-made'] && args['include-duplicates']) fail('use --fill-hand-made or --include-duplicates, not both.');
if (args['fill-hand-made'] && args.write && !args.backup) fail('--fill-hand-made --write needs --backup <file>, to keep the stubs as they were.');
if (hasTarget && !args.uid && !args.email) fail('say whose stubs these are with --uid <uid> or --email <address>.');

// ---- 1. Read Showbook (read-only) and map it ----

const catalogDir = path.resolve(args.catalog);
const showsPath = path.join(catalogDir, 'data', 'shows.json');
let shows: ShowbookShow[];
try {
  shows = JSON.parse(readFileSync(showsPath, 'utf8')) as ShowbookShow[];
} catch (err) {
  fail(`could not read ${showsPath}: ${err instanceof Error ? err.message : String(err)}`);
}
if (!Array.isArray(shows)) fail(`${showsPath} is not a list of shows.`);

let cityCoords = new Map<string, [number, number]>();
try {
  cityCoords = readCityCoords(readFileSync(path.join(catalogDir, 'assets', 'app.js'), 'utf8'));
} catch {
  console.warn('Note: could not read city coordinates from Showbook; stubs will have no map position.');
}

// ---- 2. Connect, when a target was given, and find out whose stubs these are ----

type Firestore = import('firebase-admin/firestore').Firestore;
let db: Firestore | null = null;
let uid = args.uid ?? '(not set: dry run)';
let ownerLabel = '';

if (hasTarget) {
  if (args.emulator) {
    process.env.FIRESTORE_EMULATOR_HOST = EMULATOR_FIRESTORE;
    process.env.FIREBASE_AUTH_EMULATOR_HOST = EMULATOR_AUTH;
  } else if (process.env.FIRESTORE_EMULATOR_HOST) {
    fail('FIRESTORE_EMULATOR_HOST is set, but --project asks for the real project. Unset it or use --emulator.');
  }
  const { initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { getAuth } = await import('firebase-admin/auth');
  const app = args.emulator
    ? initializeApp({ projectId: EMULATOR_PROJECT })
    : initializeApp({ credential: applicationDefault(), projectId: args.project });
  db = getFirestore(app);

  try {
    const user = args.uid ? await getAuth(app).getUser(args.uid) : await getAuth(app).getUserByEmail(args.email!);
    uid = user.uid;
    ownerLabel = user.displayName ?? '(no display name)';
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    fail(`could not find that account in ${args.emulator ? 'the emulator' : args.project}: ${reason}`);
  }
}

const now = new Date();
const { stubs, problems } = mapShows(shows, { uid, ownerName: args['owner-name'], cityCoords, now });

// ---- 3. Report ----

const count = (pick: (s: ImportedStub) => unknown): number => stubs.filter((s) => !!pick(s)).length;
const distinct = (pick: (s: ImportedStub) => string | undefined): number => new Set(stubs.map(pick).filter(Boolean)).size;
const songs = stubs.reduce((n, s) => n + (s.setlist?.sets ?? []).reduce((m, set) => m + set.songs.length, 0), 0);
const dates = stubs.map((s) => s.showDate ?? '').sort();

console.log(`Showbook catalog: ${showsPath}`);
console.log(`Target: ${args.emulator ? `local emulator (${EMULATOR_PROJECT})` : args.project ? `project ${args.project}` : 'none (dry run, nothing is contacted)'}`);
if (hasTarget) console.log(`Owner: ${ownerLabel}, uid ${uid}`);
console.log('');
console.log(`Shows read            ${shows.length}`);
console.log(`Stubs to import       ${stubs.length}   (${dates[0] ?? '-'} to ${dates.at(-1) ?? '-'})`);
console.log(`  with a setlist      ${count((s) => s.setlist)}   (${count((s) => (s.setlist?.sets?.length ?? 0) > 1)} with more than one set, ${songs} songs)`);
console.log(`  with videos         ${count((s) => s.videos)}   (${stubs.reduce((n, s) => n + (s.videos?.length ?? 0), 0)} videos)`);
console.log(`  with links          ${count((s) => s.links)}`);
console.log(`  with private notes  ${count((s) => s.privateNotes)}`);
console.log(`  with companions     ${count((s) => (s.companions?.length ?? 0) > 0)}`);
console.log(`  with a map position ${count((s) => s.geo)}`);
console.log(`  sharing a day       ${count((s) => s.sortIndex !== undefined)}`);
console.log(`Genres ${distinct((s) => s.genre)}, venues ${distinct((s) => s.venueName)}, cities ${distinct((s) => (s.city ? `${s.city},${s.state ?? s.country}` : undefined))}`);
console.log('Every stub is private, attended, unrated, and has no photos.');

if (args.preview) {
  writeFileSync(path.resolve(args.preview), `${JSON.stringify(stubs, null, 2)}\n`);
  console.log(`\nPreview written to ${path.resolve(args.preview)}`);
}

if (problems.length > 0) {
  console.error(`\n${problems.length} show(s) could not be imported:`);
  for (const p of problems) console.error(`  ${p.showId}: ${p.problem}`);
  fail('fix these in Showbook, or decide to leave them out, before importing. Nothing was written.');
}

if (!db) {
  console.log('\nDry run only. Nothing was contacted or written.');
  process.exit(0);
}

// ---- 4. Compare with what is already there ----

const refs = stubs.map((s) => db!.collection('stubs').doc(s.id));
const existing = await db.getAll(...refs);
// Shows already recorded by hand in the app would otherwise appear twice.
const mine = await db.collection('stubs').where('userId', '==', uid).get();
const handMade = findHandMadeMatches(stubs, mine.docs.map((d) => ({ ...d.data(), id: d.id }) as ExistingStub));

// Hand-made stubs that an earlier run linked to their Showbook show.
const linked = new Set<string>();
for (const d of mine.docs) {
  const imp = d.data().import as { source?: string; sourceId?: string; linkedOnly?: boolean } | undefined;
  if (imp?.source === 'showbook' && imp.linkedOnly && imp.sourceId) linked.add(imp.sourceId);
}

const toCreate: ImportedStub[] = [];
const changedSince: string[] = [];
const duplicates: string[] = [];
const fills: { docId: string; label: string; before: Record<string, unknown>; plan: FillPlan }[] = [];
let alreadyThere = 0;

// Setlists imported before the performer's name was kept. Covers imported stubs and hand-made
// stubs linked to their Showbook show.
const bySourceId = new Map(stubs.map((s) => [s.import?.sourceId ?? '', s]));
const artistAdds: { docId: string; label: string; artist: string }[] = [];
for (const d of mine.docs) {
  const data = d.data() as Record<string, unknown>;
  const imp = data.import as { source?: string; sourceId?: string } | undefined;
  const mapped = imp?.source === 'showbook' ? bySourceId.get(imp.sourceId ?? '') : undefined;
  const artist = mapped ? planSetlistArtist(data, mapped) : null;
  if (mapped && artist) artistAdds.push({ docId: d.id, label: `${mapped.showDate}  ${mapped.artistName}`, artist });
}
const artistFor = new Map(artistAdds.map((a) => [a.docId, a.artist]));

existing.forEach((snapshot, i) => {
  const stub = stubs[i];
  if (!snapshot.exists) {
    if (linked.has(stub.import?.sourceId ?? '')) return; // already linked to a hand-made stub
    const twin = handMade.get(stub.id);
    if (twin && args['fill-hand-made']) {
      const before = mine.docs.find((d) => d.id === twin)!.data() as Record<string, unknown>;
      fills.push({ docId: twin, label: `${stub.showDate}  ${stub.artistName}`, before, plan: planFill(before, stub, now) });
      return;
    }
    if (twin && !args['include-duplicates']) {
      duplicates.push(`${stub.showDate}  ${stub.artistName}  (your stub ${twin})`);
      return;
    }
    toCreate.push(stub);
    return;
  }
  const data = snapshot.data() as Record<string, unknown>;
  if (data.userId !== uid) fail(`stub ${stub.id} already exists and belongs to a different account. Nothing was written.`);
  alreadyThere += 1;
  // A missing performer name is reported on its own line below, not as an edit.
  const pending = artistFor.get(snapshot.id);
  const compared = pending ? { ...data, setlist: { ...(data.setlist as object), artist: pending } } : data;
  if (sourceFingerprint(compared) !== sourceFingerprint(stub as unknown as Record<string, unknown>)) {
    changedSince.push(stub.import?.sourceId ?? stub.id);
  }
});

console.log('');
console.log(`Already imported      ${alreadyThere}   (left exactly as they are)`);
console.log(`Other stubs you have  ${mine.size - alreadyThere}   (${linked.size} of them linked to their Showbook show)`);
if (fills.length > 0) {
  console.log(`Hand-made, to fill    ${fills.length}   (your artist, venue, date, rating, story and photos are not touched)`);
  for (const f of fills) {
    console.log(`  ${f.label}  (your stub ${f.docId})`);
    console.log(`    adds: ${f.plan.filled.join(', ') || 'nothing but the show date and the link to Showbook'}`);
    if (f.plan.kept.length > 0) console.log(`    keeps yours: ${f.plan.kept.join(', ')}`);
    for (const m of f.plan.mismatches) console.log(`    differs, left as yours: ${m}`);
  }
}
if (duplicates.length > 0) {
  console.log(`Recorded by hand      ${duplicates.length}   (skipped so they do not appear twice; --include-duplicates imports them too)`);
  for (const line of duplicates) console.log(`  ${line}`);
}
console.log(`New                   ${toCreate.length}`);
if (artistAdds.length > 0) {
  console.log(`Setlist performer     ${artistAdds.length}   (${args['add-setlist-artists'] ? 'to add' : 'missing; add with --add-setlist-artists'}; nothing else on these stubs changes)`);
  for (const a of artistAdds) console.log(`  ${a.label}  →  ${a.artist}`);
}
if (changedSince.length > 0) {
  console.log(`Differ from Showbook  ${changedSince.length}   (edited in one place or the other since the import; not touched)`);
  for (const id of changedSince.slice(0, 10)) console.log(`  ${id}`);
  if (changedSince.length > 10) console.log(`  and ${changedSince.length - 10} more`);
}

if (!args.write) {
  console.log('\nNothing was written. Add --write to make these changes.');
  process.exit(0);
}
const addArtists = args['add-setlist-artists'] ? artistAdds : [];
if (toCreate.length === 0 && fills.length === 0 && addArtists.length === 0) {
  console.log('\nNothing to do: every show is already imported.');
  process.exit(0);
}

// ---- 5b. Add the performer's name to imported setlists. Only that one field is written. ----

if (addArtists.length > 0) {
  const batch = db.batch();
  // update() with a field path changes that field alone, and fails if the stub has gone.
  for (const a of addArtists) batch.update(db.collection('stubs').doc(a.docId), { 'setlist.artist': a.artist });
  await batch.commit();
  console.log(`\nAdded the performer's name to ${addArtists.length} setlists.`);
}

// ---- 5a. Fill hand-made stubs. The stubs as they were are saved first. ----

if (fills.length > 0) {
  const backupPath = path.resolve(args.backup!);
  const plain = (value: unknown): unknown => {
    if (value && typeof value === 'object') {
      const maybe = value as { toDate?: () => Date };
      if (typeof maybe.toDate === 'function') return { __timestamp: maybe.toDate().toISOString() };
      if (value instanceof Date) return { __timestamp: value.toISOString() };
      if (Array.isArray(value)) return value.map(plain);
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
    }
    return value;
  };
  mkdirSync(path.dirname(backupPath), { recursive: true });
  writeFileSync(backupPath, `${JSON.stringify({
    savedAt: now.toISOString(),
    target: args.emulator ? EMULATOR_PROJECT : args.project,
    note: 'Stubs as they were before --fill-hand-made. Timestamps are {"__timestamp": ISO}.',
    stubs: fills.map((f) => ({ docId: f.docId, data: plain(f.before) })),
  }, null, 2)}\n`, { mode: 0o600 });
  chmodSync(backupPath, 0o600);
  console.log(`\nSaved the ${fills.length} stubs as they were to ${backupPath}`);

  const batch = db.batch();
  // update() fails if a stub has gone missing, and changes only the fields named.
  for (const f of fills) batch.update(db.collection('stubs').doc(f.docId), f.plan.patch);
  await batch.commit();
  console.log(`Filled ${fills.length} hand-made stubs.`);
}
if (toCreate.length === 0) process.exit(0);

// ---- 5. Write. create() refuses to overwrite, so an existing stub can never be replaced. ----

const { FieldValue } = await import('firebase-admin/firestore');
for (let i = 0; i < toCreate.length; i += 400) {
  const batch = db.batch();
  for (const stub of toCreate.slice(i, i + 400)) batch.create(db.collection('stubs').doc(stub.id), stub);
  await batch.commit();
}
await db.doc(`users/${uid}/imports/${SHOWBOOK_BATCH}`).set({
  source: 'showbook',
  lastRunAt: now,
  stubsCreated: FieldValue.increment(toCreate.length),
  runs: FieldValue.increment(1),
}, { merge: true });

console.log(`\nCreated ${toCreate.length} stubs.`);
