// A room's picture (functions/roomPictureLogic.js): what counts as a picture, what must come
// with it, and that the reader carries it onto each show. Pure: no database, no storage.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const p = require('../../functions/roomPictureLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const r = require('../../functions/venueReader.js') as any;

const pad = (head: number[]): Buffer => Buffer.concat([Buffer.from(head), Buffer.alloc(32, 1)]);
const JPEG = pad([0xff, 0xd8, 0xff, 0xe0]);
const PNG = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4, 9), Buffer.from('WEBP'), Buffer.alloc(16, 1)]);
const b64 = (bytes: Buffer): string => bytes.toString('base64');

describe('what counts as a picture', () => {
  it('is decided by the file\'s first bytes', () => {
    expect(p.sniffImage(JPEG)).toEqual({ contentType: 'image/jpeg', ext: 'jpg' });
    expect(p.sniffImage(PNG)).toEqual({ contentType: 'image/png', ext: 'png' });
    expect(p.sniffImage(WEBP)).toEqual({ contentType: 'image/webp', ext: 'webp' });
  });

  it.each([
    ['a web page', Buffer.from('<!doctype html><script>alert(1)</script>')],
    ['a drawing with a script in it', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')],
    ['a GIF', Buffer.from('GIF89a' + 'x'.repeat(20))],
    ['a sound file that also begins RIFF', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(16)])],
    ['almost nothing', Buffer.from([0xff, 0xd8])],
  ])('refuses %s', (_what, bytes) => {
    expect(p.sniffImage(bytes)).toBeNull();
    expect(() => p.validPicture({ data: b64(bytes), credit: 'The venue' })).toThrow(/not a JPEG, PNG or WebP|could not be read/);
  });
});

describe('a picture as sent', () => {
  it('is taken with its credit, and where it came from if that is a web address', () => {
    const valid = p.validPicture({ data: b64(JPEG), credit: '  The Stand-In Hall  ', sourceUrl: 'https://venue.example.com/press', contentType: 'text/html', storageRef: 'users/someone/else.jpg' });
    expect(valid).toMatchObject({ contentType: 'image/jpeg', ext: 'jpg', credit: 'The Stand-In Hall', sourceUrl: 'https://venue.example.com/press' });
    expect(valid.bytes.equals(JPEG)).toBe(true);
    expect(valid).not.toHaveProperty('storageRef');
    expect(p.validPicture({ data: b64(PNG), credit: 'Me' }).sourceUrl).toBeNull();
  });

  it.each([
    [{ credit: '' }, /whose picture/],
    [{ credit: '   ' }, /whose picture/],
    [{ data: '' }, /Choose a picture/],
    [{ data: 12345 }, /Choose a picture/],
    [{ data: 'not base64 !!' }, /could not be read/],
    [{ sourceUrl: 'javascript:alert(1)' }, /not a web address/],
    [{ sourceUrl: 'https://10.0.0.1/x.jpg' }, /not a web address/],
  ])('refuses %j', (change, why) => {
    expect(() => p.validPicture({ data: b64(JPEG), credit: 'The venue', ...change })).toThrow(why);
  });

  it('refuses one that is too large, before and after decoding', () => {
    const big = Buffer.concat([JPEG, Buffer.alloc(p.MAX_BYTES, 1)]);
    expect(() => p.validPicture({ data: b64(big), credit: 'The venue' })).toThrow(/too large/);
    expect(() => p.validPicture({ data: 'A'.repeat(p.MAX_BYTES * 2), credit: 'The venue' })).toThrow(/too large/);
  });
});

describe('the reader', () => {
  const raw = { title: 'A Band', performers: [], start: new Date('2026-12-20T01:00:00Z'), hasTime: true, pageUrl: 'https://v.com/e/1' };
  const room = { key: 'hall', name: 'The Hall', address: '1 St', city: 'Richmond', state: 'VA', lat: 37.5, lng: -77.4 };
  const source = { id: 's', label: 'v.com' };
  const now = new Date('2026-12-07T00:00:00Z');

  it('carries a room\'s picture and its credit onto each of its shows', () => {
    const withPicture = { ...room, image: { url: 'https://files.example.com/hall.jpg', credit: 'The Hall', sourceUrl: 'https://hall.example.com/press', storageRef: 'regions/r/rooms/hall/picture-1.jpg' } };
    expect(r.toRecord(raw, withPicture, source, now)).toMatchObject({ venueImage: 'https://files.example.com/hall.jpg', venueImageCredit: 'The Hall', venueImageSource: 'https://hall.example.com/press' });
    expect(r.toRecord(raw, { ...room, image: { url: 'https://files.example.com/hall.jpg', credit: 'The Hall', sourceUrl: null } }, source, now).venueImageSource).toBeNull();
  });

  it('says plainly when a room has none', () => {
    expect(r.toRecord(raw, room, source, now)).toMatchObject({ venueImage: null, venueImageCredit: null, venueImageSource: null });
    expect(r.toRecord(raw, { ...room, image: null }, source, now)).toMatchObject({ venueImage: null });
  });
});
