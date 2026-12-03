// Showbook's own photos as stub photos. Pure: no file system, no network. The script that uses
// this (import-showbook.ts) reads the files and does the uploading.

import type { StubPhoto, StubPoster } from '../../src/types/stub.ts';

/** A stub holds at most this many photos (firestore.rules says the same). */
export const MAX_STUB_PHOTOS = 60;
/** And at most this many pictures from reviews and the web. */
export const MAX_COVERAGE_PHOTOS = 40;

interface ShowbookMedia {
  type?: string;
  source?: string;
  provider?: string;
  videoId?: string;
  nodeId?: string;
  src?: string;
  thumb?: string;
  takenAt?: string;
  alt?: string;
  featured?: boolean;
  credit?: string;
  sourceUrl?: string | null;
  sourceName?: string;
}

export interface PlannedPhoto {
  /** Paths inside the Showbook folder, as its catalog gives them. */
  src: string;
  thumb: string | null;
  /** File names in storage: "<id>.jpg" and "<id>-t.jpg". */
  fileName: string;
  thumbName: string | null;
  alt: string;
  takenAt: string;
  featured: boolean;
  /** Only for pictures someone else took. */
  credit?: string;
  sourceUrl?: string;
  sourceName?: string;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const safeId = (value: string): string => value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);

/**
 * The owner's own photos for one show, in the order they were taken. Posters and photos from
 * reviews are other people's work and are never included. A show with more than the limit
 * keeps its featured photo and then the earliest ones.
 */
export function ownPhotos(media: readonly ShowbookMedia[] | null | undefined): PlannedPhoto[] {
  const own: PlannedPhoto[] = [];
  const seen = new Set<string>();
  for (const m of media ?? []) {
    if (m?.type !== 'image' || m.source !== 'amazon-photos') continue;
    const src = text(m.src);
    const id = safeId(text(m.nodeId));
    if (!src || !id || seen.has(id) || !/\.jpe?g$/i.test(src)) continue;
    seen.add(id);
    const thumb = text(m.thumb);
    own.push({
      src,
      thumb: thumb || null,
      fileName: `${id}.jpg`,
      thumbName: thumb ? `${id}-t.jpg` : null,
      alt: text(m.alt),
      takenAt: text(m.takenAt),
      featured: m.featured === true,
    });
  }
  const byTime = (a: PlannedPhoto, b: PlannedPhoto): number => (a.takenAt < b.takenAt ? -1 : a.takenAt > b.takenAt ? 1 : 0);
  const sorted = own.map((p, i) => ({ p, i })).sort((a, b) => byTime(a.p, b.p) || a.i - b.i).map((x) => x.p);
  if (sorted.length <= MAX_STUB_PHOTOS) return sorted;
  const featured = sorted.filter((p) => p.featured).slice(0, 1);
  const rest = sorted.filter((p) => !featured.includes(p)).slice(0, MAX_STUB_PHOTOS - featured.length);
  return sorted.filter((p) => featured.includes(p) || rest.includes(p));
}

const webAddress = (value: unknown): string => (/^https?:\/\//i.test(text(value)) ? text(value) : '');

/**
 * Pictures of a show that other people took, found in reviews and on the web, in Showbook's
 * order. Each keeps its credit and where it was found. The owner's own photos are not here.
 */
export function coveragePhotos(media: readonly ShowbookMedia[] | null | undefined): PlannedPhoto[] {
  const found: PlannedPhoto[] = [];
  const seen = new Set<string>();
  for (const m of media ?? []) {
    if (m?.type !== 'image' || m.source === 'amazon-photos') continue;
    const src = text(m.src);
    const id = safeId(text(m.nodeId));
    if (!src || !id || seen.has(id) || !/\.jpe?g$/i.test(src)) continue;
    seen.add(id);
    const thumb = text(m.thumb);
    const credit = text(m.credit);
    const sourceUrl = webAddress(m.sourceUrl);
    const sourceName = text(m.sourceName);
    found.push({
      src,
      thumb: thumb || null,
      // "c-" keeps these apart from the owner's photos in the same folder.
      fileName: `c-${id}.jpg`,
      thumbName: thumb ? `c-${id}-t.jpg` : null,
      alt: text(m.alt),
      takenAt: '',
      featured: false,
      ...(credit ? { credit } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(sourceName ? { sourceName } : {}),
    });
  }
  return found.slice(0, MAX_COVERAGE_PHOTOS);
}

interface ShowbookPoster {
  src?: string;
  thumb?: string;
  w?: number;
  h?: number;
  kind?: string;
  sourceUrl?: string | null;
  sourceName?: string;
  note?: string;
  alt?: string;
}

export interface PlannedPoster {
  src: string;
  thumb: string | null;
  alt: string;
  kind: string;
  sourceUrl: string;
  sourceName: string;
  note: string;
}

/** The show's poster as Showbook has it, or null when it has none. */
export function posterOf(poster: ShowbookPoster | null | undefined): PlannedPoster | null {
  const src = text(poster?.src);
  if (!poster || !src || !/\.jpe?g$/i.test(src)) return null;
  return {
    src,
    thumb: text(poster.thumb) || null,
    alt: text(poster.alt),
    kind: text(poster.kind),
    sourceUrl: webAddress(poster.sourceUrl),
    sourceName: text(poster.sourceName),
    note: text(poster.note),
  };
}

export const POSTER_FILE = 'poster.jpg';
export const POSTER_THUMB_FILE = 'poster-t.jpg';

/** A stub's `poster` for an uploaded poster. Empty fields are left out. */
export function toStubPoster(planned: PlannedPoster, stored: { path: string; url: string; thumbPath: string | null; thumbUrl: string | null; width: number; height: number }): StubPoster {
  return {
    url: stored.url,
    storageRef: stored.path,
    ...(stored.thumbUrl && stored.thumbPath ? { thumbUrl: stored.thumbUrl, thumbRef: stored.thumbPath } : {}),
    ...(planned.alt ? { alt: planned.alt } : {}),
    width: stored.width,
    height: stored.height,
    ...(planned.kind ? { kind: planned.kind } : {}),
    ...(planned.sourceUrl ? { sourceUrl: planned.sourceUrl } : {}),
    ...(planned.sourceName ? { sourceName: planned.sourceName } : {}),
    ...(planned.note ? { note: planned.note } : {}),
  };
}

export interface JpegInfo {
  /** As the picture is meant to be seen, after any stored rotation. */
  width: number;
  height: number;
  hasExif: boolean;
  /** True when the file says where it was taken (EXIF GPS, or GPS fields in XMP). */
  hasLocation: boolean;
}

const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** Read a JPEG's size and whether it carries camera or location data. Returns null if it is not a JPEG. */
export function jpegInfo(bytes: Uint8Array): JpegInfo | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number, length: number): string => String.fromCharCode(...bytes.subarray(start, Math.min(bytes.length, start + length)));
  let width = 0;
  let height = 0;
  let hasExif = false;
  let hasLocation = false;
  let orientation = 1;

  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) { at += 1; continue; } // padding
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { at += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) break; // end, or start of the picture data
    const length = view.getUint16(at + 2);
    if (length < 2 || at + 2 + length > bytes.length) return null;
    const body = at + 4;

    if (SOF.has(marker) && length >= 7) {
      height = view.getUint16(body + 1);
      width = view.getUint16(body + 3);
    } else if (marker === 0xe1 && ascii(body, 6) === 'Exif\0\0') {
      hasExif = true;
      const tiff = body + 6;
      const little = ascii(tiff, 2) === 'II';
      const u16 = (o: number): number => view.getUint16(o, little);
      const u32 = (o: number): number => view.getUint32(o, little);
      const end = at + 2 + length;
      const ifd = tiff + u32(tiff + 4);
      if (ifd + 2 <= end) {
        const entries = u16(ifd);
        for (let i = 0; i < entries && ifd + 2 + (i + 1) * 12 <= end; i++) {
          const entry = ifd + 2 + i * 12;
          const tag = u16(entry);
          if (tag === 0x8825) hasLocation = true; // GPS
          if (tag === 0x0112) orientation = u16(entry + 8);
        }
      }
    } else if (marker === 0xe1 && ascii(body, 28).startsWith('http://ns.adobe.com/xap/1.0/')) {
      if (/GPS(Latitude|Longitude|Position)/.test(new TextDecoder('latin1').decode(bytes.subarray(body, at + 2 + length)))) hasLocation = true;
    }
    at += 2 + length;
  }
  if (!width || !height) return null;
  const turned = orientation >= 5 && orientation <= 8;
  return { width: turned ? height : width, height: turned ? width : height, hasExif, hasLocation };
}

/** The address a browser uses to load a stored file, given the file's own access token. */
export function downloadUrl(bucket: string, path: string, token: string, emulatorHost?: string): string {
  const base = emulatorHost ? `http://${emulatorHost}` : 'https://firebasestorage.googleapis.com';
  return `${base}/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

export interface UploadedPhoto {
  planned: PlannedPhoto;
  path: string;
  url: string;
  thumbPath: string | null;
  thumbUrl: string | null;
  width: number;
  height: number;
}

/** A stub's `photos` entry for an uploaded photo. Empty fields are left out. */
export function toStubPhoto(u: UploadedPhoto): StubPhoto {
  return {
    url: u.url,
    storageRef: u.path,
    ...(u.thumbUrl && u.thumbPath ? { thumbUrl: u.thumbUrl, thumbRef: u.thumbPath } : {}),
    ...(u.planned.alt ? { alt: u.planned.alt } : {}),
    ...(u.planned.takenAt ? { takenAt: u.planned.takenAt } : {}),
    width: u.width,
    height: u.height,
    ...(u.planned.featured ? { featured: true } : {}),
    ...(u.planned.credit ? { credit: u.planned.credit } : {}),
    ...(u.planned.sourceUrl ? { sourceUrl: u.planned.sourceUrl } : {}),
    ...(u.planned.sourceName ? { sourceName: u.planned.sourceName } : {}),
  };
}

/** True when a stub has no photos yet, so imported ones can be added without touching the owner's. */
export function canReceivePhotos(existing: { photos?: unknown } | undefined): boolean {
  return !!existing && (!Array.isArray(existing.photos) || existing.photos.length === 0);
}

/**
 * Imported photos go only on a stub that nobody else can see. A stub marked public or
 * friends, or with no marking at all, is left without them: putting personal photos where
 * other people can see them is the owner's decision, made one show at a time in the app.
 */
export function isPrivateStub(existing: { visibility?: unknown } | undefined): boolean {
  return !!existing && existing.visibility === 'private';
}

/**
 * The photos on a stub that this import put there: stored under the stub's own folder with one
 * of the planned file names. Photos the owner added in the app are never matched.
 */
export function importedPhotosOn(existing: { photos?: unknown }, folder: string, planned: readonly PlannedPhoto[]): StubPhoto[] {
  const names = new Set(planned.map((p) => `${folder}/${p.fileName}`));
  const photos = Array.isArray(existing.photos) ? (existing.photos as StubPhoto[]) : [];
  return photos.filter((p) => typeof p?.storageRef === 'string' && names.has(p.storageRef));
}
