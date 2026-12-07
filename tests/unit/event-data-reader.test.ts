// The reader for show pages that carry a block of show details (functions/venueReader.js,
// fromEventDataPage), as The Camel's do, on made-up pages of the same shape. No third-party
// page is stored here.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const r = require('../../functions/venueReader.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { readSource } = require('../../functions/venueEvents.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { previewSource } = require('../../functions/sourcePreviewLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const config = require('../../functions/regionConfigLogic.js') as any;

const SITE = 'https://venue.example.org';
const now = new Date('2026-12-07T15:00:00Z');

interface Made { name: string; start: string; show?: string; doors?: string; price?: string; image?: string; venue?: string }

/** A show page shaped like The Camel's: the block, the visible times, and the script that writes the wrong time. */
function showPage({ name, start, show, doors, price = '$15.00', image = `${SITE}/img/a.jpeg`, venue = 'The Made-Up Room' }: Made): string {
  const slot = (label: string, time?: string): string => (time === undefined ? '' :
    `<div class="row"><div class="uui-text-size-xlarge">${label}</div><div class="uui-text-size-large pad"></div><div class="uui-text-size-xlarge">${time}</div></div>`);
  return `<html><body>
    <div id="event-data" data-id="${SITE}/shows/x" data-name=" ${name}" data-start="${start}" data-end="" data-venue="${venue}"
      data-image="${image}" data-ticket-url="${SITE}/shows/x" data-price="${price}" data-currency="USD" data-description=""></div>
    <h1 class="uui-heading-large">${name}</h1>
    ${slot('Doors:', doors)}${slot('Show:', show)}
    <script>var s = document.createElement('script'); s.type = 'application/ld+json';
      s.text = JSON.stringify({ "@type": "MusicEvent", "startDate": "WRITTEN-BY-THE-BROWSER" }); document.head.appendChild(s);</script>
  </body></html>`;
}

const local = (d: Date): string => { const p = r.localParts(d, 'America/New_York'); return `${p.day} ${p.time}`; };

describe('a show page with a block of show details', () => {
  it('takes the date from the block and the time from the visible "Show:" line', () => {
    const raw = r.fromEventDataPage(showPage({ name: 'A Made-Up Band, Another Act', start: 'Dec 08, 2026', doors: '7:00 pm', show: '7:30 pm' }), `${SITE}/shows/x`);
    expect(local(raw.start)).toBe('2026-12-08 19:30');
    expect(raw).toMatchObject({
      title: 'A Made-Up Band, Another Act', hasTime: true, priceMin: 15, priceMax: 15, locationName: 'The Made-Up Room',
      pageUrl: `${SITE}/shows/x`, ticketUrl: `${SITE}/shows/x`, image: `${SITE}/img/a.jpeg`, status: 'scheduled', soldOut: false,
    });
  });

  it('keeps the right clock across the change to summer time, and in another region', () => {
    expect(local(r.fromEventDataPage(showPage({ name: 'Spring', start: 'Mar 23, 2027', show: '8:00 pm' }), SITE).start)).toBe('2027-03-23 20:00');
    const central = r.fromEventDataPage(showPage({ name: 'Elsewhere', start: 'Dec 08, 2026', show: '8:00 pm' }), SITE, 'America/Chicago');
    expect(central.start.toISOString()).toBe('2026-12-09T02:00:00.000Z');
  });

  it('falls back to the doors time, and then to the day alone', () => {
    expect(local(r.fromEventDataPage(showPage({ name: 'Doors only', start: 'Dec 10, 2026', doors: '6 PM' }), SITE).start)).toBe('2026-12-10 18:00');
    const dayOnly = r.fromEventDataPage(showPage({ name: 'No time', start: 'December 9, 2026', show: '' }), SITE);
    expect(dayOnly.hasTime).toBe(false);
    expect(local(dayOnly.start)).toBe('2026-12-09 00:00');
  });

  it('never uses the schema.org data the page\'s own script writes', () => {
    expect(r.extractJsonLd(showPage({ name: 'X', start: 'Dec 08, 2026', show: '9:00 pm' }))).toEqual([]);
  });

  it('reads a free show as having no price, and a cancelled one as cancelled', () => {
    expect(r.fromEventDataPage(showPage({ name: 'Free Night', start: 'Dec 07, 2026', show: '7:30 pm', price: 'FREE' }), SITE)).toMatchObject({ priceMin: null, priceMax: null });
    expect(r.fromEventDataPage(showPage({ name: 'CANCELLED: A Band', start: 'Dec 07, 2026', show: '8 pm' }), SITE).status).toBe('cancelled');
  });

  it('keeps only safe links, and returns nothing for a page that is not one', () => {
    const raw = r.fromEventDataPage(showPage({ name: 'X', start: 'Dec 08, 2026', show: '8:00 pm', image: 'javascript:alert(1)' }), SITE);
    expect(raw.image).toBeNull();
    expect(r.fromEventDataPage('<html><h1>A redesigned page</h1></html>', SITE)).toBeNull();
    expect(r.fromEventDataPage(showPage({ name: '', start: 'Dec 08, 2026' }), SITE)).toBeNull();
    expect(r.fromEventDataPage(showPage({ name: 'X', start: 'soon' }), SITE)).toBeNull();
  });
});

describe('shows the address says are over', () => {
  it.each([
    ['-07-nov', true], ['-01-dec', true], ['-05-dec', false], ['-08-dec', false],
    ['-23-mar', false], ['-04-feb', false], ['-15-sep', true], ['-15-jun', false], ['-30-aug', false], ['', false], ['-99-xyz', false],
  ])('%s is past: %s', (end, past) => {
    expect(r.pastByAddress(`${SITE}/shows/a-band${end}`, now)).toBe(past);
  });
});

describe('placeholders are not acts', () => {
  it('drops "TBA support" and "special guests"', () => {
    expect(r.splitActs('DUG w/ TBA support')).toEqual({ headliner: 'DUG', support: [] });
    expect(r.splitActs('A Band + special guests')).toEqual({ headliner: 'A Band', support: [] });
    expect(r.splitActs('A Band w/ Real Act, TBD')).toEqual({ headliner: 'A Band', support: ['Real Act'] });
    expect(r.splitActs('Moreland w/ Supportive Friends')).toEqual({ headliner: 'Moreland', support: ['Supportive Friends'] });
  });
});

describe('reading a whole source of this kind', () => {
  const listing = ['a-band-07-nov', 'b-band-08-dec', 'c-band-23-mar', 'no-date-here'].map((s) => `<a href="/shows/${s}">${s}</a>`).join('') + '<a href="/about/us">about</a>';
  const pages: Record<string, string> = {
    [`${SITE}/shows`]: listing,
    [`${SITE}/shows/b-band-08-dec`]: showPage({ name: 'B Band w/ TBA support', start: 'Dec 08, 2026', show: '8:00 pm' }),
    [`${SITE}/shows/c-band-23-mar`]: showPage({ name: 'C Band', start: 'Mar 23, 2027', show: '7:00 pm' }),
    [`${SITE}/shows/no-date-here`]: '<html><p>redesigned</p></html>',
  };
  const site = (): { get: (url: string) => Promise<string>; asked: string[] } => {
    const asked: string[] = [];
    return { asked, get: async (url: string): Promise<string> => { asked.push(url); if (!(url in pages)) throw new Error(`404 for ${url}`); return pages[url]; } };
  };
  const source = { id: 'room-site', label: 'venue.example.org', kind: 'event-data', listUrls: [`${SITE}/shows`], linkPrefix: `${SITE}/shows/`, rooms: { 'the made-up room': 'room' }, defaultRoom: 'room' };
  const rooms = { room: { key: 'room', name: 'The Made-Up Room', address: '1 St', city: 'Richmond', state: 'VA', lat: 37.5, lng: -77.4 } };
  const quiet = { log: () => undefined, warn: () => undefined, error: () => undefined };

  it('skips the past show without reading it, and records the rest', async () => {
    const { get, asked } = site();
    const { records, notes } = await readSource(source, get, now, quiet, { region: { id: 'richmond-va', timeZone: 'America/New_York' }, rooms });
    expect(asked).not.toContain(`${SITE}/shows/a-band-07-nov`);
    expect(notes).toEqual({ pages: 4, unrecognised: 1, failed: 0 });
    expect(records.map((x: { id: string; time: string; support: string[] }) => [x.id, x.time, x.support])).toEqual([
      ['room-2026-12-08-b-band', '20:00', []],
      ['room-2027-03-23-c-band', '19:00', []],
    ]);
  });

  it('is recognised by "Try it", which says so and samples shows still to come', async () => {
    const { get } = site();
    const found = await previewSource({ url: `${SITE}/shows`, linkPrefix: `${SITE}/shows/`, get, now, timeZone: 'America/New_York' });
    expect(found).toMatchObject({ kind: 'event-data', found: 4, upcoming: 2, unrecognised: 1 });
    expect(found.sample.map((x: { title: string; time: string }) => `${x.title} ${x.time}`)).toEqual(['B Band w/ TBA support 20:00', 'C Band 19:00']);
  });

  it('can be saved from the admin, and needs to be told where the show pages are', () => {
    const roomKeys = ['room'];
    const base = { kind: 'event-data', listUrls: [`${SITE}/shows`], roomMap: {}, defaultRoom: 'room' };
    expect(config.validSource({ ...base, linkPrefix: `${SITE}/shows/` }, { roomKeys })).toMatchObject({ kind: 'event-data', linkPrefix: `${SITE}/shows/` });
    expect(() => config.validSource({ ...base, linkPrefix: '' }, { roomKeys })).toThrow(/where the show pages are/);
    expect(config.readableSource('s', { ...base, linkPrefix: `${SITE}/shows/`, status: 'trial' }, rooms).source).toMatchObject({ kind: 'event-data' });
    expect(config.readableSource('s', { ...base, status: 'trial' }, rooms).why).toMatch(/where its show pages are/);
  });
});
