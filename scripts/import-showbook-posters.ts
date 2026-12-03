// Adds each show's poster, and the pictures of it from reviews, to the stubs imported from
// Showbook. These are other people's work. Each keeps what it is, who took it and a link to
// where it was found, and the app always shows that credit beside it.
//
//   npm run import:posters -- --emulator --email <you>              what it would do, on the emulator
//   npm run import:posters -- --project <id> --email <you>          what it would do, for real
//   npm run import:posters -- --project <id> --email <you> --write  upload
//
// It only reads Showbook. A stub that already has a poster keeps it, and one that already has
// review pictures keeps those, so running it again only does what is left. Your own photos are
// a different script (import:photos) and are never touched here.
//
// Unlike your own photos, these go onto every linked stub, public ones included: on a public
// stub other people see the poster and review pictures, with their credits.
//
//   --only <showId,showId>   just these shows
//   --remove                 the opposite: take the imported poster and review pictures off
//                            again and delete the files. Needs --write.
// See docs/superpowers/specs/2026-12-03-showbook-archive-design.md, "Posters and review pictures".

import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { DocumentReference, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import type { StubPhoto, StubPoster } from '../src/types/stub.ts';
import { stubIdFor, type ShowbookShow } from './lib/showbook.ts';
import {
  POSTER_FILE, POSTER_THUMB_FILE, coveragePhotos, downloadUrl, jpegInfo, posterOf, toStubPhoto, toStubPoster,
  type PlannedPhoto, type PlannedPoster,
} from './lib/photos.ts';

const EMULATOR_PROJECT = 'demo-stub-live';
const EMULATOR_BUCKET = 'demo-stub-live.appspot.com';
const EMULATOR_FIRESTORE = '127.0.0.1:8686';
const EMULATOR_AUTH = '127.0.0.1:9099';
const EMULATOR_STORAGE = '127.0.0.1:9199';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const AT_ONCE = 6;

const { values: args } = parseArgs({
  options: {
    catalog: { type: 'string', default: '../concert-catalog' },
    uid: { type: 'string' },
    email: { type: 'string' },
    emulator: { type: 'boolean', default: false },
    project: { type: 'string' },
    bucket: { type: 'string' },
    only: { type: 'string' },
    write: { type: 'boolean', default: false },
    remove: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

function fail(message: string): never {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

if (args.help) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 20).join('\n'));
  process.exit(0);
}
if (args.emulator === !!args.project) fail('say where: --emulator, or --project <id>.');
if (args.project?.startsWith('demo-')) fail('"demo-" projects exist only in the emulator. Use --emulator.');
if (!args.uid && !args.email) fail('say whose stubs these are with --uid <uid> or --email <address>.');

const megabytes = (bytes: number): string => `${(bytes / 1_000_000).toFixed(1)} MB`;

// ---- 1. Read Showbook (read-only) and check every file before anything is contacted ----

const catalogDir = path.resolve(args.catalog);
const showsPath = path.join(catalogDir, 'data', 'shows.json');
let shows: ShowbookShow[];
try {
  shows = JSON.parse(readFileSync(showsPath, 'utf8')) as ShowbookShow[];
} catch (err) {
  fail(`could not read ${showsPath}: ${err instanceof Error ? err.message : String(err)}`);
}
if (!Array.isArray(shows)) fail(`${showsPath} is not a list of shows.`);
const only = args.only ? new Set(args.only.split(',').map((s) => s.trim()).filter(Boolean)) : null;
if (only) for (const id of only) if (!shows.some((s) => s.id === id)) fail(`--only names a show Showbook does not have: ${id}`);

interface CheckedFile { file: string; thumbFile: string | null; width: number; height: number; bytes: number }
interface ShowArtwork {
  show: ShowbookShow;
  poster: (CheckedFile & { planned: PlannedPoster }) | null;
  coverage: (CheckedFile & { planned: PlannedPhoto })[];
}

const problems: string[] = [];
/** Showbook's paths are relative to its own folder. Anything that points outside is refused. */
function check(showId: string, src: string, thumb: string | null): CheckedFile | null {
  const inside = (relative: string): string | null => {
    const full = path.resolve(catalogDir, relative);
    return full.startsWith(path.join(catalogDir, 'media') + path.sep) && existsSync(full) ? full : null;
  };
  const file = inside(src);
  const thumbFile = thumb ? inside(thumb) : null;
  if (!file) { problems.push(`${showId}: file not found: ${src}`); return null; }
  if (thumb && !thumbFile) { problems.push(`${showId}: thumbnail not found: ${thumb}`); return null; }
  let bytes = 0;
  let size = { width: 0, height: 0 };
  for (const each of [file, thumbFile]) {
    if (!each) continue;
    const length = statSync(each).size;
    if (length > MAX_FILE_BYTES) problems.push(`${showId}: over 10 MB: ${path.basename(each)}`);
    const info = jpegInfo(readFileSync(each));
    if (!info) { problems.push(`${showId}: not a readable JPEG: ${path.basename(each)}`); return null; }
    bytes += length;
    if (each === file) size = info;
  }
  return { file, thumbFile, width: size.width, height: size.height, bytes };
}

const artwork: ShowArtwork[] = [];
for (const show of shows) {
  if (only && !only.has(show.id)) continue;
  const plannedPoster = posterOf((show as { poster?: Parameters<typeof posterOf>[0] }).poster);
  const posterFile = plannedPoster ? check(show.id, plannedPoster.src, plannedPoster.thumb) : null;
  const coverage: ShowArtwork['coverage'] = [];
  for (const planned of coveragePhotos(show.media as Parameters<typeof coveragePhotos>[0])) {
    const checked = check(show.id, planned.src, planned.thumb);
    if (checked) coverage.push({ ...checked, planned });
  }
  const poster = plannedPoster && posterFile ? { ...posterFile, planned: plannedPoster } : null;
  if (poster || coverage.length > 0) artwork.push({ show, poster, coverage });
}

const posterCount = artwork.filter((a) => a.poster).length;
const coverageCount = artwork.reduce((n, a) => n + a.coverage.length, 0);
const totalBytes = artwork.reduce((n, a) => n + (a.poster?.bytes ?? 0) + a.coverage.reduce((m, c) => m + c.bytes, 0), 0);
const uncredited = artwork.reduce((n, a) => n + a.coverage.filter((c) => !c.planned.credit && !c.planned.sourceName).length, 0)
  + artwork.filter((a) => a.poster && !a.poster.planned.sourceName && !a.poster.planned.sourceUrl).length;
console.log(`Showbook catalog: ${showsPath}`);
console.log(`Posters               ${posterCount}   (${artwork.filter((a) => a.poster?.planned.kind === 'artist photo').length} of them are a photo of the artist standing in for a poster)`);
console.log(`Pictures from reviews ${coverageCount}   in ${artwork.filter((a) => a.coverage.length > 0).length} shows`);
console.log(`Together              ${megabytes(totalBytes)} with thumbnails`);
console.log(`With no source named  ${uncredited}`);
if (problems.length > 0) {
  console.error(`\n${problems.length} file(s) cannot be uploaded:`);
  for (const p of problems.slice(0, 20)) console.error(`  ${p}`);
  fail('fix these in Showbook first. Nothing was contacted or written.');
}

// ---- 2. Connect and find the stubs ----

if (args.emulator) {
  process.env.FIRESTORE_EMULATOR_HOST = EMULATOR_FIRESTORE;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = EMULATOR_AUTH;
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = EMULATOR_STORAGE;
} else if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  fail('an emulator address is set, but --project asks for the real project. Unset it or use --emulator.');
}

function projectBucket(): string {
  if (args.bucket) return args.bucket;
  try {
    const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
    const found = /^VITE_FIREBASE_STORAGE_BUCKET=(.+)$/m.exec(env)?.[1].trim().replace(/^["']|["']$/g, '');
    if (found) return found;
  } catch { /* fall through */ }
  fail('could not tell which storage bucket to use. Pass --bucket <name>.');
}
const bucketName = args.emulator ? EMULATOR_BUCKET : projectBucket();

const { initializeApp, applicationDefault } = await import('firebase-admin/app');
const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
const { getAuth } = await import('firebase-admin/auth');
const { getStorage } = await import('firebase-admin/storage');
const app = args.emulator
  ? initializeApp({ projectId: EMULATOR_PROJECT, storageBucket: bucketName })
  : initializeApp({ credential: applicationDefault(), projectId: args.project, storageBucket: bucketName });
const db = getFirestore(app);
const bucket = getStorage(app).bucket(bucketName);

let uid: string;
try {
  const user = args.uid ? await getAuth(app).getUser(args.uid) : await getAuth(app).getUserByEmail(args.email!);
  uid = user.uid;
  console.log(`\nTarget: ${args.emulator ? `local emulator (${EMULATOR_PROJECT})` : `project ${args.project}`}, bucket ${bucketName}`);
  console.log(`Owner: ${user.displayName ?? '(no display name)'}, uid ${uid}`);
} catch (err) {
  fail(`could not find that account: ${err instanceof Error ? err.message : String(err)}`);
}

const mine = await db.collection('stubs').where('userId', '==', uid).get();
const byShowId = new Map<string, QueryDocumentSnapshot>();
for (const doc of mine.docs) {
  const imp = doc.data().import as { source?: string; sourceId?: string } | undefined;
  if (imp?.source === 'showbook' && imp.sourceId) byShowId.set(imp.sourceId, doc);
}
for (const doc of mine.docs) {
  for (const { show } of artwork) if (doc.id === stubIdFor(show.id) && !byShowId.has(show.id)) byShowId.set(show.id, doc);
}

const folderOf = (stubId: string): string => `users/${uid}/stubs/${stubId}`;
/** True for a file this script put there: the stub's own folder, and one of its file names. */
const isImported = (ref: unknown, stubId: string, names: readonly string[]): boolean =>
  typeof ref === 'string' && names.some((name) => ref === `${folderOf(stubId)}/${name}`);

interface Job { art: ShowArtwork; stubId: string; ref: DocumentReference; addPoster: boolean; addCoverage: boolean; visibility: string }
const todo: Job[] = [];
const noStub: string[] = [];
let alreadyPoster = 0;
let alreadyCoverage = 0;
for (const art of artwork) {
  const doc = byShowId.get(art.show.id);
  if (!doc) { noStub.push(`${art.show.date}  ${art.show.artist}`); continue; }
  const data = doc.data();
  const hasPoster = !!(data.poster as StubPoster | undefined)?.url;
  const hasCoverage = Array.isArray(data.coveragePhotos) && data.coveragePhotos.length > 0;
  const visibility = String(data.visibility ?? 'unknown');
  if (args.remove) {
    const posterIsOurs = isImported((data.poster as StubPoster | undefined)?.storageRef, doc.id, [POSTER_FILE]);
    const coverageIsOurs = ((data.coveragePhotos ?? []) as StubPhoto[]).some((p) => isImported(p.storageRef, doc.id, art.coverage.map((c) => c.planned.fileName)));
    if (posterIsOurs || coverageIsOurs) todo.push({ art, stubId: doc.id, ref: doc.ref, addPoster: posterIsOurs, addCoverage: coverageIsOurs, visibility });
    continue;
  }
  if (hasPoster && art.poster) alreadyPoster += 1;
  if (hasCoverage && art.coverage.length > 0) alreadyCoverage += 1;
  const addPoster = !!art.poster && !hasPoster;
  const addCoverage = art.coverage.length > 0 && !hasCoverage;
  if (addPoster || addCoverage) todo.push({ art, stubId: doc.id, ref: doc.ref, addPoster, addCoverage, visibility });
}

const todoPosters = todo.filter((j) => j.addPoster).length;
const todoCoverage = todo.reduce((n, j) => n + (j.addCoverage ? j.art.coverage.length : 0), 0);
const todoBytes = todo.reduce((n, j) => n + (j.addPoster ? j.art.poster!.bytes : 0) + (j.addCoverage ? j.art.coverage.reduce((m, c) => m + c.bytes, 0) : 0), 0);
const visible = todo.filter((j) => j.visibility !== 'private');
console.log('');
if (args.remove) {
  console.log(`Stubs to clear           ${todo.length}   (${todoPosters} imported posters, review pictures on ${todo.filter((j) => j.addCoverage).length} stubs; the files would be deleted)`);
} else {
  console.log(`Posters to add           ${todoPosters}   (${alreadyPoster} stubs already have one)`);
  console.log(`Review pictures to add   ${todoCoverage}   on ${todo.filter((j) => j.addCoverage).length} stubs (${alreadyCoverage} already have theirs)`);
  console.log(`Upload                   ${megabytes(todoBytes)}`);
  console.log(`On stubs others can see  ${visible.length}   (other people will see these, with their credits)`);
  for (const j of visible) console.log(`  ${j.visibility}  ${j.art.show.date}  ${j.art.show.artist}  (${j.addPoster ? 'poster' : 'no poster'}${j.addCoverage ? `, ${j.art.coverage.length} review pictures` : ''})`);
}
if (noStub.length > 0) {
  console.log(`No stub for the show     ${noStub.length}   (import the shows first: npm run import:showbook)`);
  for (const line of noStub.slice(0, 10)) console.log(`  ${line}`);
}

if (!args.write) {
  console.log(`\nNothing was uploaded or changed. Add --write to ${args.remove ? 'remove them' : 'upload'}.`);
  process.exit(0);
}
if (todo.length === 0) {
  console.log('\nNothing to do.');
  process.exit(0);
}

async function eachLimited<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  }));
}

// ---- 3a. Remove: the stub first, so nothing points at a file that is gone ----

if (args.remove) {
  let files = 0;
  for (const job of todo) {
    const names = job.art.coverage.map((c) => c.planned.fileName);
    const gone = await db.runTransaction(async (tx) => {
      const data = (await tx.get(job.ref)).data() ?? {};
      const poster = data.poster as StubPoster | undefined;
      const coverage = (data.coveragePhotos ?? []) as StubPhoto[];
      const dropPoster = isImported(poster?.storageRef, job.stubId, [POSTER_FILE]);
      const dropped = coverage.filter((p) => isImported(p.storageRef, job.stubId, names));
      const kept = coverage.filter((p) => !dropped.includes(p));
      tx.update(job.ref, {
        ...(dropPoster ? { poster: FieldValue.delete() } : {}),
        ...(dropped.length > 0 ? { coveragePhotos: kept.length > 0 ? kept : FieldValue.delete() } : {}),
      });
      return [...(dropPoster && poster ? [poster.storageRef, poster.thumbRef] : []), ...dropped.flatMap((p) => [p.storageRef, p.thumbRef])].filter((p): p is string => !!p);
    });
    await eachLimited(gone, async (p) => { await bucket.file(p).delete({ ignoreNotFound: true }); files += 1; });
    console.log(`  cleared ${job.art.show.date}  ${job.art.show.artist}`);
  }
  console.log(`\nCleared ${todo.length} stubs and deleted ${files} files.`);
  process.exit(0);
}

// ---- 3. Upload, one stub at a time: its files first, then the stub ----

const emulatorHost = args.emulator ? EMULATOR_STORAGE : undefined;
async function put(file: string, destination: string): Promise<string> {
  const token = randomUUID();
  const bytes = readFileSync(file);
  // The service now and then answers "internal error, try again". So it is tried again.
  for (let attempt = 1; ; attempt++) {
    try {
      await bucket.file(destination).save(bytes, {
        resumable: false,
        contentType: 'image/jpeg',
        metadata: { cacheControl: 'private, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } },
      });
      return downloadUrl(bucketName, destination, token, emulatorHost);
    } catch (err) {
      if (attempt >= 5) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}
async function store(checked: CheckedFile, folder: string, name: string, thumbName: string | null): Promise<{ path: string; url: string; thumbPath: string | null; thumbUrl: string | null; width: number; height: number }> {
  const filePath = `${folder}/${name}`;
  const thumbPath = checked.thumbFile && thumbName ? `${folder}/${thumbName}` : null;
  const url = await put(checked.file, filePath);
  const thumbUrl = checked.thumbFile && thumbPath ? await put(checked.thumbFile, thumbPath) : null;
  return { path: filePath, url, thumbPath, thumbUrl, width: checked.width, height: checked.height };
}

let donePosters = 0;
let doneCoverage = 0;
let stubsDone = 0;
for (const job of todo) {
  const folder = folderOf(job.stubId);
  const poster = job.addPoster && job.art.poster ? toStubPoster(job.art.poster.planned, await store(job.art.poster, folder, POSTER_FILE, job.art.poster.thumbFile ? POSTER_THUMB_FILE : null)) : null;
  const coverage: StubPhoto[] = new Array(job.addCoverage ? job.art.coverage.length : 0);
  if (job.addCoverage) {
    await eachLimited(job.art.coverage.map((c, i) => ({ c, i })), async ({ c, i }) => {
      const stored = await store(c, folder, c.planned.fileName, c.planned.thumbName);
      coverage[i] = toStubPhoto({ planned: c.planned, ...stored });
    });
  }
  // Checked again at the moment of writing: a poster or review pictures added meanwhile are kept.
  const wrote = await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(job.ref);
    if (!snapshot.exists) return { poster: false, coverage: false };
    const data = snapshot.data() ?? {};
    const writePoster = !!poster && !(data.poster as StubPoster | undefined)?.url;
    const writeCoverage = coverage.length > 0 && !(Array.isArray(data.coveragePhotos) && data.coveragePhotos.length > 0);
    if (writePoster || writeCoverage) tx.update(job.ref, { ...(writePoster ? { poster } : {}), ...(writeCoverage ? { coveragePhotos: coverage } : {}) });
    return { poster: writePoster, coverage: writeCoverage };
  });
  const orphans = [
    ...(poster && !wrote.poster ? [poster.storageRef, poster.thumbRef] : []),
    ...(coverage.length > 0 && !wrote.coverage ? coverage.flatMap((p) => [p.storageRef, p.thumbRef]) : []),
  ].filter((p): p is string => !!p);
  await eachLimited(orphans, async (p) => { await bucket.file(p).delete({ ignoreNotFound: true }); });
  if (wrote.poster) donePosters += 1;
  if (wrote.coverage) doneCoverage += coverage.length;
  stubsDone += 1;
  console.log(`  ${String(stubsDone).padStart(3)}/${todo.length}  ${job.art.show.date}  ${job.art.show.artist}  (${wrote.poster ? 'poster' : 'no poster'}${wrote.coverage ? `, ${coverage.length} review pictures` : ''})`);
}

console.log(`\nAdded ${donePosters} posters and ${doneCoverage} review pictures.`);
