// The venue reader reads sources side by side (functions/venueEvents.js): each site is still
// asked for one page at a time, with the pause between; a source still reading when its time
// is up is stopped and keeps its last read; Ticketmaster lookups are spaced across every
// source and an act is asked for once. Nothing is fetched: the tests pass their own fetch.

import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { politeFetcher, readSource, actLookup, atMost } = require('../../functions/venueEvents.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { actKey } = require('../../functions/venueReader.js') as any;

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Visit { url: string; start: number; end: number }

/** A fetch that takes `ms` to answer every page and records when each was asked and answered. */
function slowSite(ms: number): { fetchImpl: (url: string) => Promise<Response>; visits: Visit[]; robots: string[] } {
  const visits: Visit[] = [];
  const robots: string[] = [];
  return {
    visits,
    robots,
    fetchImpl: async (url: string): Promise<Response> => {
      if (url.endsWith('/robots.txt')) {
        robots.push(url);
        await wait(ms);
        return new Response('');
      }
      const start = Date.now();
      await wait(ms);
      visits.push({ url, start, end: Date.now() });
      return new Response(`<p>${url}</p>`);
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe('one site, asked by two sources at once', () => {
  it('gets one request at a time, in the order asked, with the pause between', async () => {
    const { fetchImpl, visits, robots } = slowSite(20);
    const { get } = politeFetcher(fetchImpl, { pauseMs: 40 });
    const a = ['https://one.example.org/a1', 'https://one.example.org/a2'];
    const b = ['https://one.example.org/b1', 'https://one.example.org/b2'];
    const readAll = async (urls: string[]): Promise<void> => { for (const u of urls) await get(u); };
    await Promise.all([readAll(a), readAll(b)]);

    expect(visits).toHaveLength(4);
    expect(robots).toEqual(['https://one.example.org/robots.txt']); // asked once, not once per source
    for (let i = 1; i < visits.length; i += 1) {
      expect(visits[i].start).toBeGreaterThanOrEqual(visits[i - 1].end); // never two at once
      expect(visits[i].start - visits[i - 1].start).toBeGreaterThanOrEqual(38); // the pause, give or take a tick
    }
  });
});

describe('different sites', () => {
  it('are read at the same time, so three take about as long as one', async () => {
    const { fetchImpl, visits } = slowSite(5);
    const { get } = politeFetcher(fetchImpl, { pauseMs: 60 });
    const site = (name: string): string[] => [1, 2, 3, 4].map((n) => `https://${name}.example.org/show/${n}`);
    const readAll = async (urls: string[]): Promise<void> => { for (const u of urls) await get(u); };

    const began = Date.now();
    await Promise.all([readAll(site('one')), readAll(site('two')), readAll(site('three'))]);
    const took = Date.now() - began;

    expect(visits).toHaveLength(12);
    // One site alone: four pages at least 60 ms apart, about 200 ms. One after another, the
    // three would take at least 3 x 180 = 540 ms.
    expect(took).toBeLessThan(450);
  });
});

describe('a source still reading when its time is up', () => {
  const source = {
    id: 'slow-hall',
    kind: 'jsonld-pages',
    listUrls: ['https://slow.example.org/shows'],
    linkPrefix: 'https://slow.example.org/shows/',
    defaultRoom: 'slow-hall',
  };
  const listing = '<a href="/shows/one">One</a><a href="/shows/two">Two</a>';

  it('is stopped before its next page, and says so', async () => {
    let clock = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
    const asked: string[] = [];
    const get = async (url: string): Promise<string> => {
      asked.push(url);
      clock += 90_000; // every page takes a minute and a half
      return listing;
    };
    const log = { warn: vi.fn(), error: vi.fn(), log: vi.fn() };
    await expect(readSource(source, get, new Date(), log, { stopAt: 1_000_000 + 60_000 }))
      .rejects.toThrow('stopped after 2 minutes with pages still to read, so the last read is kept');
    expect(asked).toEqual(['https://slow.example.org/shows']); // the listing, then nothing
  });

  it('is not stopped when it finishes in time', async () => {
    const get = async (url: string): Promise<string> => (url.endsWith('/shows') ? listing : '<p>no data</p>');
    const log = { warn: vi.fn(), error: vi.fn(), log: vi.fn() };
    const { notes } = await readSource(source, get, new Date(), log, { stopAt: Date.now() + 60_000 });
    expect(notes.pages).toBe(3);
    expect(notes.unrecognised).toBe(2);
  });
});

describe('Ticketmaster lookups for a whole run', () => {
  function ticketmaster(answer: (name: string) => Response | Error): { fetchImpl: (url: string) => Promise<Response>; asked: { name: string; at: number }[] } {
    const asked: { name: string; at: number }[] = [];
    return {
      asked,
      fetchImpl: async (url: string): Promise<Response> => {
        const name = new URL(url).searchParams.get('keyword') ?? '';
        asked.push({ name, at: Date.now() });
        const next = answer(name);
        if (next instanceof Error) throw next;
        return next;
      },
    };
  }
  const found = (name: string, id: string): Response => new Response(JSON.stringify({ _embedded: { attractions: [{ name, id }] } }));

  it('ask for an act once, however many sources list it', async () => {
    const { fetchImpl, asked } = ticketmaster((name) => found(name, 'K1'));
    const lookUp = actLookup({ key: 'test', fetchImpl, spacingMs: 0 });
    const band = 'The Made-Up Band';
    const answers = await Promise.all([lookUp(actKey(band), band), lookUp(actKey(band), band)]);
    expect(answers).toEqual(['tm-K1', 'tm-K1']);
    expect(asked).toHaveLength(1);
  });

  it('are spaced across every source together', async () => {
    const { fetchImpl, asked } = ticketmaster((name) => found(name, 'K2'));
    const lookUp = actLookup({ key: 'test', fetchImpl, spacingMs: 50 });
    await Promise.all(['One', 'Two', 'Three'].map((n) => lookUp(actKey(n), n)));
    expect(asked).toHaveLength(3);
    for (let i = 1; i < asked.length; i += 1) expect(asked[i].at - asked[i - 1].at).toBeGreaterThanOrEqual(48);
  });

  it('store no answer when Ticketmaster is busy or failing, so the act is asked again next run', async () => {
    const lookUp = actLookup({ key: 'test', fetchImpl: ticketmaster(() => new Response('slow down', { status: 429 })).fetchImpl, spacingMs: 0 });
    expect(await lookUp('busy', 'Busy')).toBeUndefined();
    const failing = actLookup({ key: 'test', fetchImpl: ticketmaster(() => new Error('timed out')).fetchImpl, spacingMs: 0 });
    expect(await failing('down', 'Down')).toBeUndefined();
    const none = actLookup({ key: 'test', fetchImpl: ticketmaster(() => new Response(JSON.stringify({}))).fetchImpl, spacingMs: 0 });
    expect(await none('nobody', 'Nobody')).toBeNull(); // a real "no such act" is an answer
  });
});

describe('sources at a time', () => {
  it('never more than the limit, and every one done', async () => {
    let running = 0;
    let most = 0;
    const done: number[] = [];
    await atMost(3, [1, 2, 3, 4, 5, 6, 7], async (n: number) => {
      running += 1;
      most = Math.max(most, running);
      await wait(5 + (n % 3) * 5);
      running -= 1;
      done.push(n);
    });
    expect(most).toBe(3);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
