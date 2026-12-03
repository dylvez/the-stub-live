import { describe, expect, it } from 'vitest';
import {
  MAX_COVERAGE_PHOTOS, MAX_STUB_PHOTOS, canReceivePhotos, coveragePhotos, downloadUrl, importedPhotosOn, isPrivateStub, jpegInfo, ownPhotos, posterOf,
  toStubPhoto, toStubPoster,
} from './photos.ts';

const own = (id: string, takenAt: string, extra: Record<string, unknown> = {}) => ({
  type: 'image', source: 'amazon-photos', nodeId: id, src: `media/show/${id}.jpg`, thumb: `media/show/${id}-t.jpg`, takenAt, alt: `Photo ${id}`, ...extra,
});

describe('ownPhotos', () => {
  it('takes only the owner\'s photos, never posters, review photos or videos', () => {
    const media = [
      own('b', '2023-02-21T21:10'),
      { type: 'image', source: 'web', src: 'media/show/review.jpg', alt: 'From a review' },
      { type: 'video', provider: 'youtube', videoId: 'x' },
      own('a', '2023-02-21T20:05'),
    ];
    expect(ownPhotos(media).map((p) => p.fileName)).toEqual(['a.jpg', 'b.jpg']);
  });

  it('keeps the order taken, the description, the time and the featured mark', () => {
    const [first, second] = ownPhotos([own('late', '2023-02-21T22:00', { featured: true }), own('early', '2023-02-21T20:00')]);
    expect(first).toEqual({
      src: 'media/show/early.jpg', thumb: 'media/show/early-t.jpg', fileName: 'early.jpg', thumbName: 'early-t.jpg',
      alt: 'Photo early', takenAt: '2023-02-21T20:00', featured: false,
    });
    expect(second.featured).toBe(true);
  });

  it('drops repeats, entries with no file or id, and files that are not JPEGs', () => {
    const media = [own('a', '1'), own('a', '2'), own('', '3'), own('c', '4', { src: '' }), own('d', '5', { src: 'media/show/d.png' })];
    expect(ownPhotos(media).map((p) => p.fileName)).toEqual(['a.jpg']);
  });

  it('makes a safe file name from the id', () => {
    expect(ownPhotos([own('../../etc/x y', '1')])[0].fileName).toBe('etcxy.jpg');
  });

  it('copes with a photo that has no thumbnail', () => {
    expect(ownPhotos([own('a', '1', { thumb: null })])[0]).toMatchObject({ thumb: null, thumbName: null });
  });

  it('keeps the featured photo and the earliest others when a show has more than the limit', () => {
    const many = Array.from({ length: 70 }, (_, i) => own(`p${String(i).padStart(2, '0')}`, `2023-02-21T${String(10 + Math.floor(i / 6)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`, i === 68 ? { featured: true } : {}));
    const kept = ownPhotos(many);
    expect(kept).toHaveLength(MAX_STUB_PHOTOS);
    expect(kept.filter((p) => p.featured).map((p) => p.fileName)).toEqual(['p68.jpg']);
    expect(kept.slice(0, 59).map((p) => p.fileName)).toEqual(Array.from({ length: 59 }, (_, i) => `p${String(i).padStart(2, '0')}.jpg`));
    expect(kept[59].fileName).toBe('p68.jpg');
  });

  it('copes with a show that has no media', () => {
    expect(ownPhotos(null)).toEqual([]);
    expect(ownPhotos(undefined)).toEqual([]);
  });
});

/** A tiny JPEG: just the parts jpegInfo reads. */
function jpeg(width: number, height: number, options: { exif?: 'plain' | 'gps'; orientation?: number; xmp?: string } = {}): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  const segment = (marker: number, body: number[]): void => { parts.push(0xff, marker, ((body.length + 2) >> 8) & 0xff, (body.length + 2) & 0xff, ...body); };
  const chars = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));
  if (options.exif) {
    const entries: number[][] = [];
    if (options.orientation) entries.push([0x01, 0x12, 0x00, 0x03, 0, 0, 0, 1, 0x00, options.orientation, 0, 0]);
    if (options.exif === 'gps') entries.push([0x88, 0x25, 0x00, 0x04, 0, 0, 0, 1, 0, 0, 0, 0x40]);
    segment(0xe1, [...chars('Exif\0\0'), ...chars('MM'), 0x00, 0x2a, 0, 0, 0, 8, 0x00, entries.length, ...entries.flat(), 0, 0, 0, 0]);
  }
  if (options.xmp) segment(0xe1, [...chars('http://ns.adobe.com/xap/1.0/\0'), ...chars(options.xmp)]);
  segment(0xe0, chars('JFIF\0'));
  segment(0xc0, [8, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  parts.push(0xff, 0xda, 0x00, 0x02, 0x00, 0xff, 0xd9);
  return new Uint8Array(parts);
}

describe('jpegInfo', () => {
  it('reads the size of a plain JPEG', () => {
    expect(jpegInfo(jpeg(1600, 1200))).toEqual({ width: 1600, height: 1200, hasExif: false, hasLocation: false });
  });

  it('notices camera data, and location data in particular', () => {
    expect(jpegInfo(jpeg(800, 600, { exif: 'plain' }))).toMatchObject({ hasExif: true, hasLocation: false });
    expect(jpegInfo(jpeg(800, 600, { exif: 'gps' }))).toMatchObject({ hasExif: true, hasLocation: true });
  });

  it('notices a location written as XMP', () => {
    expect(jpegInfo(jpeg(800, 600, { xmp: '<x:xmpmeta><exif:GPSLatitude>37,32N</exif:GPSLatitude></x:xmpmeta>' }))?.hasLocation).toBe(true);
    expect(jpegInfo(jpeg(800, 600, { xmp: '<x:xmpmeta><dc:title>Stage</dc:title></x:xmpmeta>' }))?.hasLocation).toBe(false);
  });

  it('gives the size as the picture is seen when it is stored turned on its side', () => {
    expect(jpegInfo(jpeg(1600, 1200, { exif: 'plain', orientation: 6 }))).toMatchObject({ width: 1200, height: 1600 });
    expect(jpegInfo(jpeg(1600, 1200, { exif: 'plain', orientation: 3 }))).toMatchObject({ width: 1600, height: 1200 });
  });

  it('refuses what is not a JPEG, or is cut short', () => {
    expect(jpegInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(jpegInfo(new Uint8Array([]))).toBeNull();
    expect(jpegInfo(jpeg(800, 600).subarray(0, 12))).toBeNull();
  });
});

describe('what is stored', () => {
  const planned = ownPhotos([own('a', '2023-02-21T20:05', { featured: true }), own('b', '2023-02-21T21:10', { alt: '', thumb: null })]);

  it('builds the address of a stored file, for the real service and for the emulator', () => {
    expect(downloadUrl('the-bucket', 'users/u1/stubs/s1/a.jpg', 'tok')).toBe('https://firebasestorage.googleapis.com/v0/b/the-bucket/o/users%2Fu1%2Fstubs%2Fs1%2Fa.jpg?alt=media&token=tok');
    expect(downloadUrl('the-bucket', 'a b.jpg', 'tok', '127.0.0.1:9199')).toBe('http://127.0.0.1:9199/v0/b/the-bucket/o/a%20b.jpg?alt=media&token=tok');
  });

  it('writes a stub photo with its thumbnail, description, time, size and featured mark', () => {
    expect(toStubPhoto({ planned: planned[0], path: 'p/a.jpg', url: 'https://x/a', thumbPath: 'p/a-t.jpg', thumbUrl: 'https://x/a-t', width: 1600, height: 1200 })).toEqual({
      url: 'https://x/a', storageRef: 'p/a.jpg', thumbUrl: 'https://x/a-t', thumbRef: 'p/a-t.jpg', alt: 'Photo a', takenAt: '2023-02-21T20:05', width: 1600, height: 1200, featured: true,
    });
  });

  it('leaves out what a photo does not have', () => {
    expect(toStubPhoto({ planned: planned[1], path: 'p/b.jpg', url: 'https://x/b', thumbPath: null, thumbUrl: null, width: 1200, height: 1600 })).toEqual({
      url: 'https://x/b', storageRef: 'p/b.jpg', takenAt: '2023-02-21T21:10', width: 1200, height: 1600,
    });
  });

  it('adds photos only to a stub that has none', () => {
    expect(canReceivePhotos({})).toBe(true);
    expect(canReceivePhotos({ photos: [] })).toBe(true);
    expect(canReceivePhotos({ photos: [{ url: 'mine' }] })).toBe(false);
    expect(canReceivePhotos(undefined)).toBe(false);
  });

  it('adds photos only to a stub nobody else can see', () => {
    expect(isPrivateStub({ visibility: 'private' })).toBe(true);
    expect(isPrivateStub({ visibility: 'public' })).toBe(false);
    expect(isPrivateStub({ visibility: 'friends' })).toBe(false);
    expect(isPrivateStub({})).toBe(false);
    expect(isPrivateStub(undefined)).toBe(false);
  });

  it('can tell the photos it imported from ones the owner added', () => {
    const stub = { photos: [{ url: '1', storageRef: 'users/u1/stubs/s1/a.jpg' }, { url: '2', storageRef: 'users/u1/stubs/s1/1700000000-abc.jpg' }, { url: '3' }] };
    expect(importedPhotosOn(stub, 'users/u1/stubs/s1', planned).map((p) => p.url)).toEqual(['1']);
    expect(importedPhotosOn(stub, 'users/u2/stubs/s1', planned)).toEqual([]);
    expect(importedPhotosOn({}, 'users/u1/stubs/s1', planned)).toEqual([]);
  });
});

describe('pictures other people took', () => {
  const web = (id: string, extra: Record<string, unknown> = {}) => ({
    type: 'image', source: 'web', nodeId: id, src: `media/show/${id}.jpg`, thumb: `media/show/${id}-t.jpg`, takenAt: '', alt: `Review photo ${id}`,
    credit: 'Jane Roe', sourceUrl: 'https://example.test/review', sourceName: 'Example Review', ...extra,
  });

  it('takes pictures from reviews with their credit and source, and none of the owner\'s', () => {
    const found = coveragePhotos([own('mine', '2023-02-21T20:00'), web('r1'), { type: 'video', provider: 'youtube', videoId: 'x' }]);
    expect(found).toEqual([{
      src: 'media/show/r1.jpg', thumb: 'media/show/r1-t.jpg', fileName: 'c-r1.jpg', thumbName: 'c-r1-t.jpg', alt: 'Review photo r1', takenAt: '', featured: false,
      credit: 'Jane Roe', sourceUrl: 'https://example.test/review', sourceName: 'Example Review',
    }]);
  });

  it('keeps only a real web address as the source link', () => {
    expect(coveragePhotos([web('r1', { sourceUrl: 'javascript:alert(1)' })])[0]).not.toHaveProperty('sourceUrl');
    expect(coveragePhotos([web('r1', { sourceUrl: null, credit: '' })])[0]).toMatchObject({ sourceName: 'Example Review' });
  });

  it('never mixes with the owner\'s photos, whose list stays the owner\'s alone', () => {
    const media = [own('mine', '2023-02-21T20:00'), web('r1')];
    expect(ownPhotos(media).map((p) => p.fileName)).toEqual(['mine.jpg']);
    expect(coveragePhotos(media).map((p) => p.fileName)).toEqual(['c-r1.jpg']);
  });

  it('stops at the limit', () => {
    expect(coveragePhotos(Array.from({ length: 50 }, (_, i) => web(`r${i}`)))).toHaveLength(MAX_COVERAGE_PHOTOS);
  });

  it('carries the credit onto the stub', () => {
    const [planned] = coveragePhotos([web('r1')]);
    expect(toStubPhoto({ planned, path: 'p/c-r1.jpg', url: 'https://x/r1', thumbPath: 'p/c-r1-t.jpg', thumbUrl: 'https://x/r1-t', width: 1200, height: 800 })).toEqual({
      url: 'https://x/r1', storageRef: 'p/c-r1.jpg', thumbUrl: 'https://x/r1-t', thumbRef: 'p/c-r1-t.jpg', alt: 'Review photo r1', width: 1200, height: 800,
      credit: 'Jane Roe', sourceUrl: 'https://example.test/review', sourceName: 'Example Review',
    });
  });
});

describe('posters', () => {
  const poster = { src: 'media/show/poster.jpg', thumb: 'media/show/poster-t.jpg', w: 1800, h: 491, kind: 'event art', sourceUrl: 'https://example.test/art', sourceName: 'Example', note: 'Festival banner', alt: 'Festival banner art', private: true };

  it('reads a poster with what it is and where it came from', () => {
    expect(posterOf(poster)).toEqual({ src: 'media/show/poster.jpg', thumb: 'media/show/poster-t.jpg', alt: 'Festival banner art', kind: 'event art', sourceUrl: 'https://example.test/art', sourceName: 'Example', note: 'Festival banner' });
    expect(posterOf(null)).toBeNull();
    expect(posterOf({ src: '' })).toBeNull();
    expect(posterOf({ src: 'media/show/poster.png' })).toBeNull();
  });

  it('writes the stub\'s poster, leaving out what it lacks', () => {
    const stored = { path: 'p/poster.jpg', url: 'https://x/p', thumbPath: 'p/poster-t.jpg', thumbUrl: 'https://x/p-t', width: 1800, height: 491 };
    expect(toStubPoster(posterOf(poster)!, stored)).toEqual({
      url: 'https://x/p', storageRef: 'p/poster.jpg', thumbUrl: 'https://x/p-t', thumbRef: 'p/poster-t.jpg', alt: 'Festival banner art', width: 1800, height: 491,
      kind: 'event art', sourceUrl: 'https://example.test/art', sourceName: 'Example', note: 'Festival banner',
    });
    expect(toStubPoster(posterOf({ src: 'media/show/poster.jpg' })!, { ...stored, thumbPath: null, thumbUrl: null })).toEqual({ url: 'https://x/p', storageRef: 'p/poster.jpg', width: 1800, height: 491 });
  });
});
