// Adds your own Showbook photos to the stubs that were imported from Showbook.
//
//   npm run import:photos -- --emulator --email <you>              what it would do, on the emulator
//   npm run import:photos -- --project <id> --email <you>          what it would do, for real
//   npm run import:photos -- --project <id> --email <you> --write  upload
//
// It only reads Showbook. It uploads only your own photos (never posters or photos from
// reviews), each with its thumbnail, to users/<you>/stubs/<stub>/ where only you can read
// them, and lists them on the stub with their descriptions, times and featured mark. A stub
// that already has photos is never touched, so running it again only does what is left.
// A stub that is not private (public or friends) never gets photos from this script.
// A photo that says where it was taken is refused: nothing is uploaded until that is fixed.
//
//   --only <showId,showId>   just these shows (to try a few first)
//   --remove                 the opposite: take the imported photos off again and delete the
//                            files. Photos you added in the app are left alone. Needs --write.
//   --set-cors <origins>     let pages at these addresses (comma-separated) draw your photos on
//                            a canvas, which Wrapped needs. Needs --write. Without it the
//                            current setting is only shown.
// See docs/superpowers/specs/2026-12-03-showbook-archive-design.md, section 7 and Phase 7.

import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { DocumentReference, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { stubIdFor, type ShowbookShow } from './lib/showbook.ts';
import {
  canReceivePhotos, downloadUrl, importedPhotosOn, isPrivateStub, jpegInfo, ownPhotos, toStubPhoto, type PlannedPhoto, type UploadedPhoto,
} from './lib/photos.ts';

const EMULATOR_PROJECT = 'demo-stub-live';
const EMULATOR_BUCKET = 'demo-stub-live.appspot.com';
const EMULATOR_FIRESTORE = '127.0.0.1:8686';
const EMULATOR_AUTH = '127.0.0.1:9099';
const EMULATOR_STORAGE = '127.0.0.1:9199';
/** The storage rules' limit for one file. */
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
    'set-cors': { type: 'string' },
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
if (args.remove && args['set-cors']) fail('use --remove or --set-cors, not both.');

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

interface Checked { planned: PlannedPhoto; file: string; thumbFile: string | null; width: number; height: number; bytes: number }
interface ShowPhotos { show: ShowbookShow; photos: Checked[] }

const withPhotos: ShowPhotos[] = [];
const problems: string[] = [];
let otherPictures = 0;
for (const show of shows) {
  if (only && !only.has(show.id)) continue;
  const all = (show.media ?? []) as { type?: string; source?: string }[];
  otherPictures += all.filter((m) => m?.type === 'image' && m.source !== 'amazon-photos').length;
  const photos: Checked[] = [];
  for (const planned of ownPhotos(show.media as Parameters<typeof ownPhotos>[0])) {
    // Showbook's paths are relative to its own folder. Anything that points outside is refused.
    const inside = (relative: string): string | null => {
      const full = path.resolve(catalogDir, relative);
      return full.startsWith(path.join(catalogDir, 'media') + path.sep) && existsSync(full) ? full : null;
    };
    const file = inside(planned.src);
    const thumbFile = planned.thumb ? inside(planned.thumb) : null;
    if (!file) { problems.push(`${show.id}: file not found: ${planned.src}`); continue; }
    if (planned.thumb && !thumbFile) { problems.push(`${show.id}: thumbnail not found: ${planned.thumb}`); continue; }
    let bytes = 0;
    let size = { width: 0, height: 0 };
    for (const each of [file, thumbFile]) {
      if (!each) continue;
      const length = statSync(each).size;
      if (length > MAX_FILE_BYTES) problems.push(`${show.id}: over 10 MB: ${path.basename(each)}`);
      const info = jpegInfo(readFileSync(each));
      if (!info) { problems.push(`${show.id}: not a readable JPEG: ${path.basename(each)}`); continue; }
      if (info.hasLocation) problems.push(`${show.id}: says where it was taken: ${path.basename(each)}`);
      bytes += length;
      if (each === file) size = info;
    }
    photos.push({ planned, file, thumbFile, width: size.width, height: size.height, bytes });
  }
  if (photos.length > 0) withPhotos.push({ show, photos });
}

const totalPhotos = withPhotos.reduce((n, s) => n + s.photos.length, 0);
const totalBytes = withPhotos.reduce((n, s) => n + s.photos.reduce((m, p) => m + p.bytes, 0), 0);
console.log(`Showbook catalog: ${showsPath}`);
console.log(`Your own photos       ${totalPhotos}   in ${withPhotos.length} shows, ${megabytes(totalBytes)} with thumbnails`);
console.log(`  most in one show    ${Math.max(0, ...withPhotos.map((s) => s.photos.length))}`);
console.log(`  with a description  ${withPhotos.reduce((n, s) => n + s.photos.filter((p) => p.planned.alt).length, 0)}`);
console.log(`  featured            ${withPhotos.reduce((n, s) => n + s.photos.filter((p) => p.planned.featured).length, 0)}`);
console.log(`Left out              ${otherPictures}   pictures from reviews and the web, and every poster (never uploaded)`);
if (problems.length > 0) {
  console.error(`\n${problems.length} file(s) cannot be uploaded:`);
  for (const p of problems.slice(0, 20)) console.error(`  ${p}`);
  fail('fix these in Showbook first. Nothing was contacted or written.');
}
console.log('Every file is a JPEG with no camera or location data.');

// ---- 2. Connect and find the stubs ----

if (args.emulator) {
  process.env.FIRESTORE_EMULATOR_HOST = EMULATOR_FIRESTORE;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = EMULATOR_AUTH;
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = EMULATOR_STORAGE;
} else if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
  fail('an emulator address is set, but --project asks for the real project. Unset it or use --emulator.');
}

/** The real project's bucket: --bucket, or the one the app itself is built to use. */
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
const { getFirestore } = await import('firebase-admin/firestore');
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

// ---- 2a. The canvas setting, shown or changed, and nothing else ----

if (args['set-cors'] !== undefined) {
  const origins = args['set-cors'].split(',').map((s) => s.trim()).filter(Boolean);
  if (origins.some((o) => !/^https?:\/\/[^/*\s]+$/.test(o))) fail('--set-cors takes full addresses such as https://example.web.app, separated by commas.');
  if (args.emulator) { console.log('\nThe emulator already lets any page draw its pictures. Nothing to set.'); process.exit(0); }
  const [metadata] = await bucket.getMetadata();
  console.log(`\nPages that may draw these photos on a canvas now: ${JSON.stringify(metadata.cors ?? [])}`);
  if (origins.length === 0 || !args.write) { console.log('Nothing was changed. Give addresses and add --write to set it.'); process.exit(0); }
  await bucket.setCorsConfiguration([{ origin: origins, method: ['GET'], responseHeader: ['Content-Type'], maxAgeSeconds: 3600 }]);
  console.log(`Set to: ${origins.join(', ')} (read only).`);
  process.exit(0);
}

const mine = await db.collection('stubs').where('userId', '==', uid).get();
const byShowId = new Map<string, QueryDocumentSnapshot>();
for (const doc of mine.docs) {
  const imp = doc.data().import as { source?: string; sourceId?: string } | undefined;
  if (imp?.source === 'showbook' && imp.sourceId) byShowId.set(imp.sourceId, doc);
}
for (const doc of mine.docs) {
  // An imported stub is also known by its id, in case its import tag was edited away.
  for (const { show } of withPhotos) if (doc.id === stubIdFor(show.id) && !byShowId.has(show.id)) byShowId.set(show.id, doc);
}

const folderOf = (stubId: string): string => `users/${uid}/stubs/${stubId}`;

interface Job { show: ShowbookShow; photos: Checked[]; stubId: string; ref: DocumentReference }
const todo: Job[] = [];
const done: string[] = [];
const hasOwn: string[] = [];
const notPrivate: string[] = [];
const noStub: string[] = [];
for (const { show, photos } of withPhotos) {
  const doc = byShowId.get(show.id);
  const label = `${show.date}  ${show.artist}`;
  if (!doc) { noStub.push(label); continue; }
  const data = doc.data();
  const imported = importedPhotosOn(data, folderOf(doc.id), photos.map((p) => p.planned));
  if (args.remove) {
    if (imported.length > 0) todo.push({ show, photos, stubId: doc.id, ref: doc.ref });
    continue;
  }
  if (imported.length > 0) {
    // Should never be so. Said loudly if it is, because other people can see these.
    if (!isPrivateStub(data)) notPrivate.push(`${label}  (${String(data.visibility)}; HAS ${imported.length} imported photos: remove them with --only ${show.id} --remove --write)`);
    else done.push(label);
    continue;
  }
  if (!isPrivateStub(data)) { notPrivate.push(`${label}  (${String(data.visibility)}; ${photos.length} photos held back)`); continue; }
  if (!canReceivePhotos(data)) { hasOwn.push(`${label}  (${(data.photos as unknown[]).length} of your own)`); continue; }
  todo.push({ show, photos, stubId: doc.id, ref: doc.ref });
}

const todoPhotos = todo.reduce((n, j) => n + j.photos.length, 0);
const todoBytes = todo.reduce((n, j) => n + j.photos.reduce((m, p) => m + p.bytes, 0), 0);
console.log('');
if (args.remove) {
  console.log(`Stubs with imported photos   ${todo.length}   (their imported photos would be taken off and the files deleted)`);
} else {
  console.log(`Stubs to add photos to   ${todo.length}   (${todoPhotos} photos, ${megabytes(todoBytes)})`);
  console.log(`Already have them        ${done.length}`);
  if (hasOwn.length > 0) {
    console.log(`Have photos of your own  ${hasOwn.length}   (left exactly as they are)`);
    for (const line of hasOwn) console.log(`  ${line}`);
  }
}
if (notPrivate.length > 0) {
  console.log(`Not private              ${notPrivate.length}   (other people can see these stubs, so they get no photos from here)`);
  for (const line of notPrivate) console.log(`  ${line}`);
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

/** Run `work` over `items`, a few at a time. */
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
    const removed = await db.runTransaction(async (tx) => {
      const data = (await tx.get(job.ref)).data() ?? {};
      const imported = importedPhotosOn(data, folderOf(job.stubId), job.photos.map((p) => p.planned));
      const kept = ((data.photos ?? []) as { storageRef?: string }[]).filter((p) => !imported.some((i) => i.storageRef === p.storageRef));
      tx.update(job.ref, { photos: kept, photoCount: kept.length });
      return imported;
    });
    const paths = removed.flatMap((p) => [p.storageRef, p.thumbRef]).filter((p): p is string => !!p);
    await eachLimited(paths, async (p) => { await bucket.file(p).delete({ ignoreNotFound: true }); files += 1; });
    console.log(`  removed ${removed.length} from ${job.show.date}  ${job.show.artist}`);
  }
  console.log(`\nTook imported photos off ${todo.length} stubs and deleted ${files} files.`);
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
        // The browser may keep its copy; shared caches may not.
        metadata: { cacheControl: 'private, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } },
      });
      return downloadUrl(bucketName, destination, token, emulatorHost);
    } catch (err) {
      if (attempt >= 5) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

let uploadedPhotos = 0;
let uploadedStubs = 0;
let skipped = 0;
for (const job of todo) {
  const folder = folderOf(job.stubId);
  const uploaded = new Map<Checked, UploadedPhoto>();
  await eachLimited(job.photos, async (photo) => {
    const filePath = `${folder}/${photo.planned.fileName}`;
    const thumbPath = photo.thumbFile && photo.planned.thumbName ? `${folder}/${photo.planned.thumbName}` : null;
    const url = await put(photo.file, filePath);
    const thumbUrl = photo.thumbFile && thumbPath ? await put(photo.thumbFile, thumbPath) : null;
    uploaded.set(photo, { planned: photo.planned, path: filePath, url, thumbPath, thumbUrl, width: photo.width, height: photo.height });
  });
  const photos = job.photos.map((p) => toStubPhoto(uploaded.get(p)!));
  // The stub is checked again at the moment of writing: photos added meanwhile are never replaced.
  const written = await db.runTransaction(async (tx) => {
    const snapshot = await tx.get(job.ref);
    if (!snapshot.exists || !canReceivePhotos(snapshot.data()) || !isPrivateStub(snapshot.data())) return false;
    tx.update(job.ref, { photos, photoCount: photos.length });
    return true;
  });
  if (!written) {
    skipped += 1;
    await eachLimited(photos.flatMap((p) => [p.storageRef, p.thumbRef]).filter((p): p is string => !!p), async (p) => { await bucket.file(p).delete({ ignoreNotFound: true }); });
    console.log(`  skipped ${job.show.date}  ${job.show.artist}: it gained photos, stopped being private or was deleted while this ran`);
    continue;
  }
  uploadedStubs += 1;
  uploadedPhotos += photos.length;
  console.log(`  ${String(uploadedStubs).padStart(3)}/${todo.length}  ${job.show.date}  ${job.show.artist}  (${photos.length})`);
}

console.log(`\nAdded ${uploadedPhotos} photos to ${uploadedStubs} stubs.${skipped ? ` Skipped ${skipped}.` : ''}`);
