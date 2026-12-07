// The reader's fetcher (functions/venueEvents.js, politeFetcher): a dropped connection is
// tried once more, and a read that still fails says why. Nothing is fetched: the tests pass
// their own fetch.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { politeFetcher, isDroppedConnection, failureWords } = require('../../functions/venueEvents.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { AddressRefused } = require('../../functions/urlGuard.js') as any;

const dropped = (code: string): Error => Object.assign(new TypeError('fetch failed'), { cause: { code } });
const page = (body: string, status = 200): Response => new Response(body, { status });

/** A fetch that answers from a list, one entry per call to a page (robots.txt is always empty). */
function scripted(answers: (Response | Error)[]): { fetchImpl: (url: string) => Promise<Response>; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    fetchImpl: async (url: string): Promise<Response> => {
      if (url.endsWith('/robots.txt')) return page('');
      asked.push(url);
      const next = answers.shift();
      if (!next) throw new Error('asked more often than expected');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

describe('a dropped connection', () => {
  it('is tried once more, and the second answer is used', async () => {
    const { fetchImpl, asked } = scripted([dropped('ECONNRESET'), page('<p>shows</p>')]);
    expect(await politeFetcher(fetchImpl, { pauseMs: 0 }).get('https://venue.example.org/calendar')).toBe('<p>shows</p>');
    expect(asked).toHaveLength(2);
  });

  it('is not tried a third time, and the failure says why and where', async () => {
    const { fetchImpl, asked } = scripted([dropped('ECONNRESET'), dropped('ECONNREFUSED'), page('never reached')]);
    await expect(politeFetcher(fetchImpl, { pauseMs: 0 }).get('https://venue.example.org/calendar'))
      .rejects.toThrow('fetch failed (ECONNREFUSED) for https://venue.example.org/calendar');
    expect(asked).toHaveLength(2);
  });
});

describe('other failures', () => {
  it.each([
    ['an error page', page('down', 503), /^503 for /],
    ['a missing page', page('', 404), /^404 for /],
  ])('%s is not tried again', async (_what, answer, why) => {
    const { fetchImpl, asked } = scripted([answer, page('never reached')]);
    await expect(politeFetcher(fetchImpl, { pauseMs: 0 }).get('https://venue.example.org/calendar')).rejects.toThrow(why);
    expect(asked).toHaveLength(1);
  });

  it('a refused address and a time-out are not tried again', async () => {
    const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    for (const failure of [new AddressRefused('That is not the address of a public website.'), timeout]) {
      const { fetchImpl, asked } = scripted([failure, page('never reached')]);
      await expect(politeFetcher(fetchImpl, { pauseMs: 0 }).get('https://venue.example.org/calendar')).rejects.toBe(failure);
      expect(asked).toHaveLength(1);
    }
  });

  it('are told apart from a dropped connection', () => {
    expect(isDroppedConnection(dropped('ECONNRESET'))).toBe(true);
    expect(isDroppedConnection(new TypeError('fetch failed'))).toBe(true);
    expect(isDroppedConnection(new AddressRefused('no'))).toBe(false);
    expect(isDroppedConnection(new Error('503 for https://x.example.org/'))).toBe(false);
    expect(isDroppedConnection(null)).toBe(false);
    expect(failureWords(dropped('ENOTFOUND'))).toBe('fetch failed (ENOTFOUND)');
    expect(failureWords(new TypeError('fetch failed'))).toBe('fetch failed');
  });
});
