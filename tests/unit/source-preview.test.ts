// "Try it" (functions/sourcePreviewLogic.js), on made-up pages. Nothing is fetched: the tests
// hand it a `get` that serves the pages below.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { previewSource, linkGroups, PREVIEW_PAGES } = require('../../functions/sourcePreviewLogic.js') as any;

const now = new Date('2026-12-01T12:00:00Z');
const ld = (obj: unknown): string => `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
const event = (name: string, startDate: string, place = 'The Hall'): unknown => ({ '@type': 'MusicEvent', name, startDate, location: { '@type': 'Place', name: place } });

function site(pages: Record<string, string>): { get: (url: string) => Promise<string>; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    get: async (url: string): Promise<string> => {
      asked.push(url);
      if (!(url in pages)) throw new Error(`404 for ${url}`);
      return pages[url];
    },
  };
}

describe('trying an address', () => {
  it('reads a page that carries every show', async () => {
    const { get } = site({
      'https://v.com/': ld([event('First', '2026-12-08T20:00:00-05:00'), event('Second', '2026-12-09T19:00', 'The Annex'), event('Long Ago', '2025-01-01T20:00:00-05:00')]),
    });
    const found = await previewSource({ url: 'https://v.com/', get, now, timeZone: 'America/Chicago' });
    expect(found).toMatchObject({ kind: 'jsonld-list', found: 3, upcoming: 2, pagesRead: 1 });
    expect(found.sample[0]).toEqual({ title: 'First', day: '2026-12-08', time: '19:00', place: 'The Hall' }); // 8pm Eastern is 7pm Central
    expect(found.sample[1]).toEqual({ title: 'Second', day: '2026-12-09', time: '19:00', place: 'The Annex' }); // no zone: the region's clock
    expect(found.places).toEqual([{ name: 'The Hall', count: 2 }, { name: 'The Annex', count: 1 }]);
  });

  it('finds no shows on a listing page, and offers the folders it links into', async () => {
    const links = ['a', 'b', 'c', 'd'].map((x) => `<a href="/event/${x}/">${x}</a>`).join('') + '<a href="/about/us">x</a><a href="/blog/1">1</a><a href="/blog/2">2</a><a href="/blog/3">3</a><a href="https://other.com/event/z/">z</a>';
    const { get, asked } = site({ 'https://v.com/': links });
    const found = await previewSource({ url: 'https://v.com/', get, now });
    expect(found).toMatchObject({ kind: null, found: 0 });
    expect(found.groups).toEqual([{ prefix: 'https://v.com/event/', count: 4 }, { prefix: 'https://v.com/blog/', count: 3 }]);
    expect(asked).toEqual(['https://v.com/']);
  });

  it('reads a few show pages once it is told where they are, and no more', async () => {
    const pages: Record<string, string> = { 'https://v.com/': Array.from({ length: 9 }, (_, i) => `<a href="/event/s${i}/">s</a>`).join('') };
    for (let i = 0; i < 9; i += 1) pages[`https://v.com/event/s${i}/`] = i === 1 ? '<p>redesigned</p>' : ld(event(`Show ${i}`, `2026-12-1${i}T20:00:00-05:00`));
    const { get, asked } = site(pages);
    const found = await previewSource({ url: 'https://v.com/', linkPrefix: 'https://v.com/event/', get, now });
    expect(found).toMatchObject({ kind: 'jsonld-pages', found: 9, pagesRead: 1 + PREVIEW_PAGES, unrecognised: 1 });
    expect(found.sample.map((s: { title: string }) => s.title)).toEqual(['Show 0', 'Show 2', 'Show 3', 'Show 4']);
    expect(asked.length).toBe(1 + PREVIEW_PAGES);
  });

  it('says so when the show pages carry no show details', async () => {
    const { get } = site({ 'https://v.com/': '<a href="/event/a/">a</a>', 'https://v.com/event/a/': '<h1>A band</h1>' });
    expect(await previewSource({ url: 'https://v.com/', linkPrefix: 'https://v.com/event/', get, now })).toMatchObject({ kind: null, found: 1, unrecognised: 1 });
  });

  it('reads a Squarespace calendar by its data form', async () => {
    const { get } = site({
      'https://v.org/calendar': '<html><!-- This is Squarespace. --></html>',
      'https://v.org/calendar?format=json': JSON.stringify({ upcoming: [{ title: 'Opening', startDate: Date.UTC(2026, 11, 20, 0), fullUrl: '/calendar/opening', location: { addressTitle: 'Gallery' } }] }),
    });
    expect(await previewSource({ url: 'https://v.org/calendar', get, now })).toMatchObject({ kind: 'squarespace', found: 1, places: [{ name: 'Gallery', count: 1 }] });
  });

  it('gives up quietly on a Squarespace site that will not hand its data over', async () => {
    const { get } = site({ 'https://v.org/calendar': '<html>squarespace</html>' });
    expect(await previewSource({ url: 'https://v.org/calendar', get, now })).toMatchObject({ kind: null, found: 0 });
  });

  it('passes on the reason when the first page cannot be read', async () => {
    const { get } = site({});
    await expect(previewSource({ url: 'https://v.com/', get, now })).rejects.toThrow('404 for https://v.com/');
  });

  it('returns only what it recognised, never the page', async () => {
    const secret = 'INTERNAL-ONLY-TEXT';
    const { get } = site({ 'https://v.com/': `<p>${secret}</p>${ld(event('First', '2026-12-08T20:00:00-05:00'))}` });
    expect(JSON.stringify(await previewSource({ url: 'https://v.com/', get, now }))).not.toContain(secret);
  });
});

describe('folders a page links into', () => {
  it('counts different pages, not repeated links, and only on the same site', () => {
    const html = '<a href="/shows/a">a</a><a href="/shows/a">a again</a><a href="/shows/b">b</a><a href="/shows/c">c</a><a href="/shows">top</a><a href="https://tickets.example.com/shows/x">x</a>';
    expect(linkGroups(html, 'https://v.com/')).toEqual([{ prefix: 'https://v.com/shows/', count: 3 }]);
  });

  it('offers a folder inside a folder, and drops the outer one when it holds nothing more', () => {
    const shows = ['a', 'b', 'c', 'd'].map((x) => `<a href="/site/event/${x}/">${x}</a>`).join('');
    const blog = ['1', '2', '3'].map((x) => `<a href="/site/blog/${x}">${x}</a>`).join('');
    expect(linkGroups(shows + blog, 'https://v.com/site/')).toEqual([
      { prefix: 'https://v.com/site/', count: 7 }, { prefix: 'https://v.com/site/event/', count: 4 }, { prefix: 'https://v.com/site/blog/', count: 3 },
    ]);
    // Long show addresses, as on a ticketing plugin: only the folder they share is offered.
    const long = ['x', 'y', 'z'].map((x) => `<a href="/event/${x}/the-hall/richmond-virginia/">${x}</a>`).join('');
    expect(linkGroups(long, 'https://v.com/')).toEqual([{ prefix: 'https://v.com/event/', count: 3 }]);
    expect(linkGroups(shows, 'https://v.com/site/')).toEqual([{ prefix: 'https://v.com/site/event/', count: 4 }]);
  });
});
