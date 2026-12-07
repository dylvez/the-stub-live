// The guard on addresses the venue reader fetches (functions/urlGuard.js). No real name is
// resolved and nothing is fetched: the tests pass their own name lookup and their own fetch.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const g = require('../../functions/urlGuard.js') as any;

const publicLookup = async (): Promise<{ address: string }[]> => [{ address: '93.184.216.34' }];

describe('an address the reader may be sent to', () => {
  it('takes an ordinary https address', () => {
    expect(g.publicHttpsUrl(' https://www.venue.com/calendar?month=12 ').toString()).toBe('https://www.venue.com/calendar?month=12');
  });

  it.each([
    ['http://venue.com/', /https/],
    ['ftp://venue.com/', /https/],
    ['javascript:alert(1)', /https/],
    ['https://user:pw@venue.com/', /user name/],
    ['https://venue.com:8443/', /port/],
    ['https://127.0.0.1/', /number/],
    ['https://169.254.169.254/latest/meta-data', /number/],
    ['https://[::1]/', /number/],
    ['https://2130706433/', /number/],
    ['https://0x7f.1/', /number/],
    ['https://localhost/', /public website/],
    ['https://intranet/', /public website/],
    ['https://metadata.google.internal/', /public website/],
    ['https://printer.local/', /public website/],
    ['https://venue.test/', /public website/],
    ['not an address', /space|web address/],
    ['', /Give the address/],
  ])('refuses %s', (value, why) => {
    expect(() => g.publicHttpsUrl(value)).toThrow(why);
  });

  it('lets a stand-in through only when it is named as one', () => {
    expect(() => g.publicHttpsUrl('http://127.0.0.1:8787/venue/')).toThrow();
    expect(g.publicHttpsUrl('http://127.0.0.1:8787/venue/', { allowOrigins: ['http://127.0.0.1:8787'] }).pathname).toBe('/venue/');
  });

  it('names stand-ins only on the emulator, and only local ones', () => {
    expect(g.testOrigins({ VENUE_TEST_ORIGINS: 'http://127.0.0.1:8787' })).toEqual([]);
    expect(g.testOrigins({ FUNCTIONS_EMULATOR: 'true', VENUE_TEST_ORIGINS: 'http://127.0.0.1:8787/, https://evil.example.com, http://10.0.0.5:80' })).toEqual(['http://127.0.0.1:8787']);
    expect(g.testOrigins({ FUNCTIONS_EMULATOR: 'true' })).toEqual([]);
  });
});

describe('private addresses', () => {
  it.each(['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', 'ff02::1', '::ffff:10.0.0.1', '::ffff:169.254.169.254', '64:ff9b::7f00:1', '2001:db8::1', 'nonsense'])('treats %s as private', (ip) => {
    expect(g.isPrivateAddress(ip)).toBe(true);
  });

  it.each(['93.184.216.34', '8.8.8.8', '172.15.0.1', '172.32.0.1', '100.63.0.1', '2606:4700:4700::1111', '::ffff:93.184.216.34'])('treats %s as public', (ip) => {
    expect(g.isPrivateAddress(ip)).toBe(false);
  });

  it('refuses a name that resolves to a private address, even alongside a public one', async () => {
    await expect(g.assertPublicHost('venue.com', publicLookup)).resolves.toBeUndefined();
    await expect(g.assertPublicHost('rebind.example.org', async () => [{ address: '93.184.216.34' }, { address: '10.0.0.5' }])).rejects.toThrow(/public website/);
    await expect(g.assertPublicHost('gone.example.org', async () => { throw new Error('ENOTFOUND'); })).rejects.toThrow(/could not be found/);
    await expect(g.assertPublicHost('empty.example.org', async () => [])).rejects.toThrow(/could not be found/);
  });
});

describe('a guarded fetch', () => {
  const page = (body: string): Response => new Response(body, { status: 200 });
  const redirect = (to: string): Response => new Response('', { status: 302, headers: { location: to } });

  it('follows a redirect to another public site, checking it too', async () => {
    const asked: string[] = [];
    const looked: string[] = [];
    const fetchImpl = async (url: string, init: RequestInit): Promise<Response> => {
      asked.push(url);
      expect(init.redirect).toBe('manual');
      return url.startsWith('https://venue.com') ? redirect('https://www.venue.com/calendar') : page('ok');
    };
    const lookup = async (host: string): Promise<{ address: string }[]> => { looked.push(host); return [{ address: '93.184.216.34' }]; };
    const res = await g.guardedFetch(fetchImpl, { lookup })('https://venue.com/calendar');
    expect(await res.text()).toBe('ok');
    expect(asked).toEqual(['https://venue.com/calendar', 'https://www.venue.com/calendar']);
    expect(looked).toEqual(['venue.com', 'www.venue.com']);
  });

  it.each([
    'http://169.254.169.254/computeMetadata/v1/',
    'https://127.0.0.1/admin',
    'http://venue.com/plain',
    'https://localhost/',
  ])('refuses a redirect to %s without fetching it', async (to) => {
    const asked: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => { asked.push(url); return redirect(to); };
    await expect(g.guardedFetch(fetchImpl, { lookup: publicLookup })('https://venue.com/')).rejects.toBeInstanceOf(g.AddressRefused);
    expect(asked).toEqual(['https://venue.com/']);
  });

  it('refuses a redirect to a name that resolves privately', async () => {
    const fetchImpl = async (): Promise<Response> => redirect('https://inside.example.org/');
    const lookup = async (host: string): Promise<{ address: string }[]> => [{ address: host === 'inside.example.org' ? '192.168.0.10' : '93.184.216.34' }];
    await expect(g.guardedFetch(fetchImpl, { lookup })('https://venue.com/')).rejects.toThrow(/public website/);
  });

  it('gives up on a site that redirects for ever', async () => {
    let n = 0;
    const fetchImpl = async (): Promise<Response> => redirect(`https://venue.com/${n += 1}`);
    await expect(g.guardedFetch(fetchImpl, { lookup: publicLookup })('https://venue.com/')).rejects.toThrow(/circles/);
    expect(n).toBe(g.MAX_REDIRECTS + 1);
  });
});
