// What an admin may save about a region, a room and a source (functions/regionConfigLogic.js),
// time zones per region and address prefixes (functions/venueReader.js), and the move of
// Richmond's own list to the database (functions/richmondMoveLogic.js). Pure: no database.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const c = require('../../functions/regionConfigLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const r = require('../../functions/venueReader.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { richmondMove, LINK_PREFIX } = require('../../functions/richmondMoveLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { ROOMS, SOURCES } = require('../../functions/venueSources.js') as any;

const norfolk = { name: ' Norfolk ', state: 'va', lat: '36.8508', lng: -76.2859, radiusMiles: 40, timeZone: 'America/New_York', status: 'draft' };
const roomKeys = ['norva-norfolk-va', 'the-annex-norfolk-va'];
const pages = { kind: 'jsonld-pages', listUrls: ['https://www.thenorva.com/events'], linkPrefix: 'https://www.thenorva.com/events/', roomMap: { 'The NorVa': 'norva-norfolk-va' }, defaultRoom: '' };

describe('a region', () => {
  it('is tidied and given an id from its name and state', () => {
    const region = c.validRegion(norfolk);
    expect(region).toEqual({ name: 'Norfolk', state: 'VA', lat: 36.8508, lng: -76.2859, radiusMiles: 40, timeZone: 'America/New_York', status: 'draft' });
    expect(c.regionIdFor(region)).toBe('norfolk-va');
  });

  it.each([
    [{ name: '' }, /name/],
    [{ state: 'Virginia' }, /two letters/],
    [{ timeZone: 'Eastern' }, /time zone/],
    [{ timeZone: 'America/Nowhere' }, /time zone/],
    [{ lat: 95 }, /Latitude/],
    [{ lng: 'west' }, /Longitude/],
    [{ radiusMiles: 0 }, /radius/],
    [{ radiusMiles: 500 }, /radius/],
    [{ status: 'open' }, /draft or live/],
  ])('refuses %j', (change, why) => {
    expect(() => c.validRegion({ ...norfolk, ...change })).toThrow(why);
  });
});

describe('a room', () => {
  const room = { name: 'The NorVa', address: '317 Monticello Ave', city: 'Norfolk', state: 'va', lat: 36.8497, lng: -76.2893 };

  it('is tidied, and its key names its region', () => {
    const valid = c.validRoom({ ...room, tmVenueId: 'tm-not-taken-from-the-app', extra: 'dropped' });
    expect(valid).toEqual({ name: 'The NorVa', address: '317 Monticello Ave', city: 'Norfolk', state: 'VA', lat: 36.8497, lng: -76.2893 });
    expect(c.roomKeyFor('norfolk-va', valid)).toBe('the-norva-norfolk-va');
  });

  it('must have a name, a city, a state and a real position', () => {
    expect(() => c.validRoom({ ...room, name: ' ' })).toThrow(/name/);
    expect(() => c.validRoom({ ...room, city: '' })).toThrow(/city/);
    expect(() => c.validRoom({ ...room, state: 'V' })).toThrow(/two letters/);
    expect(() => c.validRoom({ ...room, lat: null })).toThrow(/Latitude/);
  });

  it('must be inside its region', () => {
    const region = c.validRegion(norfolk);
    expect(() => c.assertInRegion(c.validRoom(room), region)).not.toThrow();
    // Richmond is about 80 miles from Norfolk: a mistyped position, or the wrong region.
    expect(() => c.assertInRegion(c.validRoom({ ...room, lat: 37.5407, lng: -77.436 }), region)).toThrow(/outside its 40 miles/);
  });
});

describe('a source', () => {
  it('keeps what the reader needs and names itself after the site', () => {
    expect(c.validSource(pages, { roomKeys })).toEqual({
      label: 'thenorva.com', kind: 'jsonld-pages', listUrls: ['https://www.thenorva.com/events'],
      linkPrefix: 'https://www.thenorva.com/events/', roomMap: { 'the norva': 'norva-norfolk-va' }, defaultRoom: null,
    });
    expect(c.sourceIdFor('norfolk-va', 'thenorva.com')).toBe('norfolk-va.thenorva-com');
  });

  it('never takes a pattern, whatever is sent', () => {
    const saved = c.validSource({ ...pages, linkPattern: '^(a+)+$', customReader: 'reveler' }, { roomKeys });
    expect(saved).not.toHaveProperty('linkPattern');
    expect(saved).not.toHaveProperty('customReader');
  });

  it('asks a Squarespace calendar for its data form, and needs no prefix', () => {
    const saved = c.validSource({ kind: 'squarespace', listUrls: ['https://venue.org/calendar'], defaultRoom: roomKeys[0] }, { roomKeys });
    expect(saved.listUrls).toEqual(['https://venue.org/calendar?format=json']);
    expect(saved.linkPrefix).toBeNull();
  });

  it.each([
    [{ kind: 'reveler' }, /Try the address first/],
    [{ kind: 'made-up' }, /Try the address first/],
    [{ listUrls: [] }, /between 1 and 4/],
    [{ listUrls: ['https://a.com/', 'https://b.com/', 'https://c.com/', 'https://d.com/', 'https://e.com/'] }, /between 1 and 4/],
    [{ listUrls: ['http://thenorva.com/events'] }, /https/],
    [{ listUrls: ['https://10.0.0.1/events'] }, /number/],
    [{ listUrls: ['https://metadata.google.internal/'] }, /public website/],
    [{ linkPrefix: '' }, /where the show pages are/],
    [{ linkPrefix: 'https://www.thenorva.com/' }, /where the show pages are/],
    [{ linkPrefix: '^https://thenorva\\.com/events/' }, /where the show pages are/],
    [{ linkPrefix: 'https://192.168.0.1/events/' }, /number/],
    [{ roomMap: { 'the norva': 'a-room-in-another-region' } }, /does not exist/],
    [{ roomMap: {}, defaultRoom: '' }, /Choose the room/],
    [{ defaultRoom: 'nowhere' }, /does not exist/],
  ])('refuses %j', (change, why) => {
    expect(() => c.validSource({ ...pages, ...change }, { roomKeys })).toThrow(why);
  });

  it('is public only when both it and its region are live', () => {
    expect(c.isPublic({ status: 'live' }, { status: 'live' })).toBe(true);
    expect(c.isPublic({ status: 'draft' }, { status: 'live' })).toBe(false);
    expect(c.isPublic({ status: 'live' }, { status: 'trial' })).toBe(false);
    expect(c.isPublic({ status: 'live' }, { status: 'paused' })).toBe(false);
  });
});

describe('a stored source, as the reader takes it', () => {
  const rooms = { a: { key: 'a', name: 'Room A' } };

  it('is read when it is whole', () => {
    const { source } = c.readableSource('s1', { label: 'v.com', kind: 'jsonld-pages', listUrls: ['https://v.com/'], linkPrefix: 'https://v.com/event/', roomMap: { 'room a': 'a', gone: 'removed-room' }, defaultRoom: 'a', status: 'live' }, rooms);
    expect(source).toEqual({ id: 's1', label: 'v.com', kind: 'jsonld-pages', listUrls: ['https://v.com/'], linkPrefix: 'https://v.com/event/', rooms: { 'room a': 'a' }, defaultRoom: 'a', status: 'live' });
  });

  it('never has a pattern, even if one was written into the database by hand', () => {
    const { source, why } = c.readableSource('s1', { kind: 'jsonld-pages', listUrls: ['https://v.com/'], linkPattern: '^(a+)+$', defaultRoom: 'a' }, rooms);
    expect(source).toBeNull();
    expect(why).toMatch(/where its show pages are/);
  });

  it.each([
    [{ kind: 'shell' }, /kind/],
    [{ listUrls: [] }, /calendar address/],
    [{ defaultRoom: 'gone', roomMap: {} }, /rooms/],
  ])('is skipped, with a reason, when %j', (change, why) => {
    const result = c.readableSource('s1', { kind: 'jsonld-list', listUrls: ['https://v.com/'], defaultRoom: 'a', ...change }, rooms);
    expect(result.source).toBeNull();
    expect(result.why).toMatch(why);
  });
});

describe('time zones', () => {
  it('reads a time with no zone as the region\'s own clock', () => {
    expect(r.parseEventDate('2026-07-04T20:00', 'America/Chicago').date.toISOString()).toBe('2026-07-05T01:00:00.000Z');
    expect(r.parseEventDate('2026-07-04T20:00', 'America/Los_Angeles').date.toISOString()).toBe('2026-07-05T03:00:00.000Z');
    expect(r.parseEventDate('2026-07-04T20:00').date.toISOString()).toBe('2026-07-05T00:00:00.000Z'); // Richmond, as before
    // A time that names its zone means the same moment everywhere.
    expect(r.parseEventDate('2026-07-04T20:00:00-0400', 'America/Los_Angeles').date.toISOString()).toBe('2026-07-05T00:00:00.000Z');
  });

  it('gives a show the day and time its own region sees, and its region\'s id', () => {
    const raw = { title: 'Late Show', performers: [], start: new Date('2026-07-05T04:30:00Z'), hasTime: true, pageUrl: 'https://v.com/e/1' };
    const room = { key: 'room', name: 'Room', address: '', city: 'Austin', state: 'TX', lat: 30, lng: -97 };
    const source = { id: 'austin-tx.v-com', label: 'v.com' };
    const now = new Date('2026-07-01T00:00:00Z');
    const central = r.toRecord(raw, room, source, now, { timeZone: 'America/Chicago', regionId: 'austin-tx' });
    expect(central).toMatchObject({ id: 'room-2026-07-04-late-show', day: '2026-07-04', time: '23:30', regionId: 'austin-tx' });
    const eastern = r.toRecord(raw, room, source, now);
    expect(eastern).toMatchObject({ day: '2026-07-05', time: '00:30', regionId: null });
  });

  it('knows a real zone from a made-up one', () => {
    expect(r.isTimeZone('America/Denver')).toBe(true);
    expect(r.isTimeZone('America/Indiana/Indianapolis')).toBe(true);
    for (const bad of ['Mountain', 'America/Nowhere', '', null, 'UTC+5', 'America/New_York; drop']) expect(r.isTimeZone(bad)).toBe(false);
  });
});

describe('show pages by the start of their address', () => {
  const html = `
    <a href="/event/one/">1</a> <a href="https://venue.com/event/two?utm=mail#tickets">2</a>
    <a href="https://www.venue.com/event/three/">3</a> <a href="/event/one/?ref=home">1 again</a>
    <a href="/event/">all events</a> <a href="/events/four">other folder</a> <a href="/about">about</a>
    <a href="https://venue.com.evil.example/event/five">another site</a> <a href="http://venue.com/event/six">not https</a>
    <a href="javascript:alert(1)">no</a>`;

  it('takes pages under the prefix on the same site, once each, without queries', () => {
    expect(r.extractLinksByPrefix(html, 'https://venue.com/', 'https://venue.com/event/')).toEqual([
      'https://venue.com/event/one/', 'https://venue.com/event/two', 'https://www.venue.com/event/three/',
    ]);
  });

  it.each(['https://venue.com/', 'https://venue.com', 'http://venue.com/event/', '^https://venue\\.com/event/', 'https://venue.com/event/?x=1', '/event/', ''])('refuses %s as a prefix', (prefix) => {
    expect(r.parseLinkPrefix(prefix)).toBeNull();
    expect(r.extractLinksByPrefix(html, 'https://venue.com/', prefix)).toEqual([]);
  });
});

describe('moving Richmond to the database', () => {
  const plan = richmondMove();

  it('carries every room and source, live, with no pattern', () => {
    expect(plan.regionId).toBe('richmond-va');
    expect(plan.region).toMatchObject({ name: 'Richmond', timeZone: 'America/New_York', status: 'live', sourcesFrom: 'database' });
    expect(Object.keys(plan.rooms).sort()).toEqual(Object.keys(ROOMS).sort());
    expect(Object.keys(plan.sources).sort()).toEqual(SOURCES.map((s: { id: string }) => s.id).sort());
    for (const source of Object.values(plan.sources) as Record<string, unknown>[]) {
      expect(source).toMatchObject({ status: 'live', managedIn: 'database' });
      expect(source).not.toHaveProperty('linkPattern');
    }
  });

  it('gives the reader the same sources as the code does', () => {
    const rooms = Object.fromEntries(Object.entries(plan.rooms).map(([key, room]) => [key, { ...(room as object), key }]));
    for (const original of SOURCES) {
      const { source, why } = c.readableSource(original.id, plan.sources[original.id], rooms);
      expect(why).toBe('');
      expect(source).toMatchObject({ id: original.id, label: original.label, kind: original.kind, listUrls: original.listUrls, rooms: original.rooms ?? {}, defaultRoom: original.defaultRoom });
    }
  });

  it('picks the same show pages by address prefix as the code picks by pattern', () => {
    const pagesBySite: Record<string, { url: string; html: string }> = {
      broadberry: { url: 'https://thebroadberry.com/', html: '<a href="https://thebroadberry.com/event/quarters/the-broadberry/richmond-virginia/">a</a><a href="/event/other-band/the-camel/richmond-virginia/">b</a><a href="https://thebroadberry.com/events/">all</a><a href="https://thebroadberry.com/richmond-music-hall/">room</a><a href="https://www.etix.com/ticket/p/1">tickets</a>' },
      ember: { url: 'https://embermusichall.com/', html: '<a href="https://embermusichall.com/event/a-band/ember-music-hall/richmond-virginia/">a</a><a href="https://www.embermusichall.com/event/b-band/ember-music-hall/richmond-virginia/">b</a><a href="/calendar/">cal</a>' },
      gallery5: { url: 'https://gallery5arts.org/calendar', html: '<a href="/calendar/2026/12/12/a-show">a</a><a href="/calendar/2026/12/19/b-show">b</a><a href="/calendar?view=list">list</a><a href="/calendar/">top</a><a href="/about">about</a>' },
    };
    for (const [id, page] of Object.entries(pagesBySite)) {
      const original = SOURCES.find((s: { id: string }) => s.id === id);
      const byPattern = r.extractLinks(page.html, page.url, original.linkPattern).sort();
      const byPrefix = r.extractLinksByPrefix(page.html, page.url, LINK_PREFIX[id]).sort();
      expect(byPrefix, id).toEqual(byPattern);
      expect(byPrefix.length, id).toBeGreaterThanOrEqual(2);
    }
  });

  it('drops the calendar-file links Gallery5\'s robots.txt forbids, by folding them into the page itself', () => {
    const html = '<a href="/calendar/2026/12/12/a-show">a</a><a href="/calendar/2026/12/12/a-show?format=ical">add to calendar</a>';
    expect(r.extractLinksByPrefix(html, 'https://gallery5arts.org/calendar', LINK_PREFIX.gallery5)).toEqual(['https://gallery5arts.org/calendar/2026/12/12/a-show']);
  });
});
