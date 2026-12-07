// Fixing one listing (functions/listingFixLogic.js): which shows can be fixed, what a fix must
// say, and how a Ticketmaster show is placed. Pure parts only; the rest runs against the
// emulator in tests/rules/listing-fix.test.ts.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const f = require('../../functions/listingFixLogic.js') as any;

describe('which listings can be fixed', () => {
  it.each([
    ['vv-camel-2026-12-08-voodoo-mother', 'venue-site'],
    ['tm-Z7r9jZaeES', 'ticketmaster'],
    ['tm-vvG1zZ9Kv4rS2a', 'ticketmaster'],
  ])('%s is %s', (id, kind) => { expect(f.eventKind(id)).toBe(kind); });

  it.each(['bit-12345', 'sg-1', 'eb-2', 'tm-', 'vv-', 'tm-../../admins', 'vv-a/b', '', null, 'tm-' + 'x'.repeat(70)])('%s cannot be', (id) => {
    expect(f.eventKind(id)).toBeNull();
  });
});

describe('what a fix must say', () => {
  it('takes one of hide, sold out or cancelled, with a reason to hide', () => {
    expect(f.validFix({ hidden: true, reason: ' A duplicate of another listing ' })).toEqual({ hidden: true, soldOut: false, cancelled: false, reason: 'A duplicate of another listing' });
    expect(f.validFix({ soldOut: true })).toEqual({ hidden: false, soldOut: true, cancelled: false, reason: '' });
    expect(f.validFix({ cancelled: true, reason: 'The venue posted it', title: 'reworded', venueName: 'x' })).toEqual({ hidden: false, soldOut: false, cancelled: true, reason: 'The venue posted it' });
  });

  it('refuses a fix that does nothing, or hides with no reason', () => {
    expect(() => f.validFix({})).toThrow(/Choose what to do/);
    expect(() => f.validFix({ hidden: 'yes' })).toThrow(/Choose what to do/);
    expect(() => f.validFix({ hidden: true, reason: '  ' })).toThrow(/Say why/);
  });
});

describe('a Ticketmaster show', () => {
  const tm = { name: 'A Touring Band', dates: { start: { dateTime: '2026-12-20T01:00:00Z' } }, _embedded: { venues: [{ name: 'The Arena', location: { latitude: '37.54', longitude: '-77.43' } }] } };
  const richmond = { name: 'Richmond', lat: 37.5407, lng: -77.436, radiusMiles: 50 };

  it('is read for its facts and its place, and placed in a region by its venue', () => {
    const found = f.showOfTicketmaster(tm);
    expect(found).toMatchObject({ show: { title: 'A Touring Band', venueName: 'The Arena' }, lat: 37.54, lng: -77.43 });
    expect(found.show.start.toISOString()).toBe('2026-12-20T01:00:00.000Z');
    expect(f.inRegion(richmond, found.lat, found.lng)).toBe(true);
    expect(f.inRegion(richmond, 36.85, -76.29)).toBe(false); // Norfolk
  });

  it('with a day and no time still has a start, and one with no venue or date is not read', () => {
    expect(f.showOfTicketmaster({ ...tm, dates: { start: { localDate: '2026-12-20' } } }).show.start.toISOString()).toBe('2026-12-20T20:00:00.000Z');
    expect(f.showOfTicketmaster({ ...tm, _embedded: {} })).toBeNull();
    expect(f.showOfTicketmaster({ ...tm, dates: {} })).toBeNull();
    expect(f.showOfTicketmaster(null)).toBeNull();
  });
});
