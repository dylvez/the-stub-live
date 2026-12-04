// The venue reader's parsing (functions/venueReader.js), on small made-up pages shaped like the
// real ones: an Etix/RHP WordPress show page, a Tixr listing, a Squarespace calendar, Reveler's
// Webflow show page and calendar, and robots.txt files. No third-party page is stored here.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const r = require('../../functions/venueReader.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { ROOMS, SOURCES } = require('../../functions/venueSources.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const source = (id: string) => SOURCES.find((s: any) => s.id === id);
const now = new Date('2026-12-04T12:00:00Z');

const ld = (obj: unknown) => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;

describe('dates in Richmond', () => {
  it('reads offsets with and without a colon, UTC, and bare wall-clock times', () => {
    expect(r.parseEventDate('2026-12-08T20:00:00-0500').date.toISOString()).toBe('2026-12-09T01:00:00.000Z');
    expect(r.parseEventDate('2026-12-12T23:30:00+00:00').date.toISOString()).toBe('2026-12-12T23:30:00.000Z');
    expect(r.parseEventDate('2026-07-04T20:00').date.toISOString()).toBe('2026-07-05T00:00:00.000Z'); // summer: UTC-4
    expect(r.parseEventDate('2026-12-08')).toMatchObject({ hasTime: false });
    expect(r.parseEventDate('next friday')).toBeNull();
  });

  it('gives the day and time as Richmond sees them', () => {
    expect(r.localParts(new Date('2026-12-12T23:30:00Z'))).toEqual({ day: '2026-12-12', time: '18:30' });
    expect(r.localParts(new Date('2026-12-13T03:30:00Z'))).toEqual({ day: '2026-12-12', time: '22:30' });
  });
});

describe('schema.org Event data', () => {
  const page = `<html><head>${ld({
    '@context': 'https://schema.org', '@type': 'Event', name: 'Test Band w/ The Openers and Friends',
    startDate: '2026-12-08T20:00:00-0500', url: 'https://thebroadberry.com/event/test-band/',
    location: { '@type': 'Place', name: 'Richmond Music Hall' },
    image: 'https://thebroadberry.com/img.jpg',
    offers: { '@type': 'Offer', url: 'https://www.etix.com/ticket/p/1/test', price: 15, availability: 'https://schema.org/SoldOut' },
  })}${ld({ '@type': 'Organization', name: 'Not an event' })}<script type="application/ld+json">{ broken</script></head></html>`;

  it('finds events, skips other types and unreadable blocks', () => {
    const items = r.extractJsonLd(page);
    expect(items.filter(r.isEvent)).toHaveLength(1);
  });

  it('becomes a record in the right room, with the act split and the venue\'s own ticket link', () => {
    const raw = r.fromJsonLd(r.extractJsonLd(page).find(r.isEvent), 'https://thebroadberry.com/event/test-band/');
    const rec = r.toRecord(raw, r.roomFor(raw, source('broadberry'), ROOMS), source('broadberry'), now);
    expect(rec).toMatchObject({
      id: 'richmondmusichall-2026-12-08-test-band',
      venueName: 'Richmond Music Hall', tmVenueId: 'tm-KovZpZA6eFIA',
      headliner: 'Test Band', support: ['The Openers and Friends'],
      day: '2026-12-08', time: '20:00', priceMin: 15, soldOut: true, status: 'scheduled',
      ticketUrl: 'https://www.etix.com/ticket/p/1/test',
    });
    expect(rec.actKeys).toEqual(['testband', 'openersandfriends']);
  });

  it('reads a page listing many events, as Tixr\'s does, and uses named performers', () => {
    const list = ld([
      { '@type': 'Event', name: 'Night One', startDate: '2026-12-12T23:30:00+00:00', location: { name: 'The Canal Club' }, performer: [{ '@type': 'MusicGroup', name: 'Real Act' }, { name: 'Opener' }] },
      { '@type': 'MusicEvent', name: 'Night Two', startDate: '2026-12-13T00:00:00+00:00', location: { name: 'The Canal Club' }, eventStatus: 'https://schema.org/EventCancelled' },
    ]);
    const recs = r.extractJsonLd(list).filter(r.isEvent)
      .map((x: unknown) => r.fromJsonLd(x, 'https://thecanalclub.com/'))
      .map((raw: unknown) => r.toRecord(raw, r.roomFor(raw, source('canalclub'), ROOMS), source('canalclub'), now));
    expect(recs.map((x: { headliner: string; status: string; time: string }) => [x.headliner, x.status, x.time])).toEqual([
      ['Real Act', 'scheduled', '18:30'],
      ['Night Two', 'cancelled', '19:00'],
    ]);
  });

  it('refuses shows already over, too far out, or with unsafe links', () => {
    const raw = r.fromJsonLd({ '@type': 'Event', name: 'Old', startDate: '2026-11-01T20:00:00-0400', url: 'javascript:alert(1)' }, 'https://x.test/');
    expect(raw.pageUrl).toBe('https://x.test/');
    expect(r.toRecord(raw, ROOMS.ember, source('ember'), now)).toBeNull();
    const far = r.fromJsonLd({ '@type': 'Event', name: 'Far', startDate: '2028-06-01T20:00:00-0400' }, 'https://x.test/');
    expect(r.toRecord(far, ROOMS.ember, source('ember'), now)).toBeNull();
  });
});

describe('links, Squarespace and splitting acts', () => {
  it('finds show links by pattern, absolute or relative, once each', () => {
    const html = '<a href="https://thebroadberry.com/event/a/the-broadberry/">A</a><a href="https://thebroadberry.com/event/a/the-broadberry/#x">A again</a><a href="/about">About</a>';
    expect(r.extractLinks(html, 'https://thebroadberry.com/', source('broadberry').linkPattern)).toEqual(['https://thebroadberry.com/event/a/the-broadberry/']);
  });

  it('reads a Squarespace calendar\'s upcoming list', () => {
    const json = { upcoming: [{ title: 'Art &amp; Music Night', startDate: Date.parse('2026-12-05T00:00:00Z'), fullUrl: '/calendar/night', assetUrl: 'https://images.test/a.jpg' }, { title: 'No date' }] };
    const recs = r.fromSquarespace(json, 'https://gallery5arts.org/calendar?format=json').map((raw: unknown) => r.toRecord(raw, ROOMS.gallery5, source('gallery5'), now));
    expect(recs).toHaveLength(1);
    expect(recs[0]).toMatchObject({ title: 'Art & Music Night', day: '2026-12-04', time: '19:00', ticketUrl: 'https://gallery5arts.org/calendar/night' });
  });

  it('splits titles into headliner and support, dropping a presenter', () => {
    expect(r.splitActs('Secret Planet Presents: Eastern Standard Time + steelboy')).toEqual({ headliner: 'Eastern Standard Time', support: ['steelboy'] });
    expect(r.splitActs('Mumford & Sons')).toEqual({ headliner: 'Mumford & Sons', support: [] });
    expect(r.actKey('The Crimson Armada')).toBe(r.actKey('crimson armada'));
  });
});

describe('Reveler (no Event data: read by labelled elements)', () => {
  const page = `<div class="w-layout-blockcontainer hero"><div class="inner">
    <h1 class="headliner-26">BLACK JANIS</h1><h2 class="support-25">SAM REED PERFORMS JANIS JOPLIN</h2>
    <div class="day">FRI</div><div class="full-date">DECEMBER 4, 2026</div><div class="genre-label-2">ROCK + SOUL</div>
    <div class="custom-message">FEW SEATS LEFT</div></div>
    <a class="set-1 w-button" href="https://buytickets.at/reveler/1">7:30PM / BUY TICKETS</a>
    <a class="set-2-sold-out w-condition-invisible w-button" href="https://buytickets.at/reveler/2">9:30PM / BUY TICKETS</a>
    <a class="set-2 w-button" href="https://buytickets.at/reveler/2">9:30PM / BUY TICKETS</a>
    <p class="note-5---pricing">Admission: $20</p><h3 class="event-headline">A soulful tribute.</h3></div>`;

  it('reads the show, both sets and the price', () => {
    const raw = r.fromRevelerPage(page, 'https://revelerexperiences.com/event/black-janis-122026', 'https://img.test/tile.png');
    expect(raw).toMatchObject({
      title: 'Black Janis', subtitle: 'Sam Reed Performs Janis Joplin', setTimes: ['7:30PM', '9:30PM'],
      ticketUrl: 'https://buytickets.at/reveler/1', priceMin: 20, soldOut: false, genre: 'Rock + Soul', image: 'https://img.test/tile.png',
    });
    expect(r.toRecord(raw, ROOMS.reveler, source('reveler'), now)).toMatchObject({ id: 'reveler-2026-12-04-black-janis', day: '2026-12-04', time: '19:30' });
  });

  it('returns nothing for a page it does not recognise (a redesign), rather than guessing', () => {
    expect(r.fromRevelerPage('<h1>Something else</h1>', 'https://revelerexperiences.com/event/x')).toBeNull();
  });

  it('lists the calendar\'s show links with their tile pictures', () => {
    const cal = '<a href="/event/black-janis-122026" class="link"><img src="https://cdn.test/t.png"></a><a href="/about">About</a>';
    expect(r.revelerCalendar(cal, 'https://revelerexperiences.com/calendar')).toEqual([{ link: 'https://revelerexperiences.com/event/black-janis-122026', image: 'https://cdn.test/t.png' }]);
  });
});

describe('robots.txt', () => {
  it('follows the rules for everyone, or for this reader by name, longest rule first', () => {
    const txt = 'User-agent: *\nDisallow: /private/\nAllow: /private/events/\n\nUser-agent: BadBot\nDisallow: /';
    expect(r.robotsAllows(txt, '/event/x')).toBe(true);
    expect(r.robotsAllows(txt, '/private/x')).toBe(false);
    expect(r.robotsAllows(txt, '/private/events/x')).toBe(true);
    expect(r.robotsAllows('User-agent: TheStubLive\nDisallow: /', '/calendar')).toBe(false);
    expect(r.robotsAllows('', '/anything')).toBe(true);
    // Squarespace's: the JSON and calendar-file forms are off limits, the pages are not
    const sq = 'User-agent: *\nDisallow:/*?format=json\nDisallow:/*?format=ical';
    expect(r.robotsAllows(sq, '/calendar?format=json')).toBe(false);
    expect(r.robotsAllows(sq, '/calendar/night?format=ical')).toBe(false);
    expect(r.robotsAllows(sq, '/calendar/night')).toBe(true);
  });

  it('takes only Gallery5\'s event pages, not their calendar files', () => {
    const html = '<a href="/calendar/night">Night</a><a href="/calendar/night?format=ical">ICS</a>';
    expect(r.extractLinks(html, 'https://gallery5arts.org/calendar', source('gallery5').linkPattern)).toEqual(['https://gallery5arts.org/calendar/night']);
  });
});
