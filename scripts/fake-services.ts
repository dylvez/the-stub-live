// Stand-ins for the outside services the Cloud Functions call, for local work and testing:
// Apple Music's catalog search, Perplexity, setlist.fm and Ticketmaster.
//
//   npm run fake:services     (then `npm run emulators` and `npm run dev:emu`)
//
// Each stand-in checks that the function sent this app's own (throwaway, local) key, and keeps
// what it was sent, readable at GET /__last, so tests can see exactly what reached it.
//
// It answers GET /v1/catalog/{storefront}/search from a small made-up catalog, and checks
// that each request carries a developer token signed by the local test key. On first run it
// writes that throwaway key to functions/.secret.local and three settings to
// functions/.env.local. Both files are only read by the emulator and are not committed.
// It never touches a real key: existing values in those files are left alone.

import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 8787;
const here = dirname(fileURLToPath(import.meta.url));
const secretFile = resolve(here, '../functions/.secret.local');
const envFile = resolve(here, '../functions/.env.local');

/** Add `NAME=value` to a dotenv file unless the name is already set there. */
function ensureLine(file: string, name: string, value: string): void {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (new RegExp(`^${name}=`, 'm').test(text)) return;
  writeFileSync(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${name}=${value}\n`);
  console.log(`Added ${name} to ${file}`);
}

function readValue(file: string, name: string): string {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const match = new RegExp(`^${name}=(.*)$`, 'm').exec(text);
  return match ? match[1].trim().replace(/^"|"$/g, '').replace(/\\n/g, '\n') : '';
}

const throwaway = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
ensureLine(secretFile, 'APPLE_MUSIC_PRIVATE_KEY', `"${throwaway.trim().replace(/\n/g, '\\n')}"`);
ensureLine(envFile, 'APPLE_TEAM_ID', 'LOCALTEAM1');
ensureLine(envFile, 'APPLE_KEY_ID', 'LOCALKEY01');
ensureLine(envFile, 'APPLE_MUSIC_API_BASE', `http://127.0.0.1:${PORT}/v1`);
for (const [service, path] of [['PERPLEXITY', 'perplexity'], ['TICKETMASTER', 'ticketmaster'], ['SETLISTFM', 'setlistfm']]) {
  ensureLine(secretFile, `${service}_API_KEY`, `local-test-${service.toLowerCase()}-key`);
  ensureLine(envFile, `${service}_API_BASE`, `http://127.0.0.1:${PORT}/${path}`);
}
// A made-up venue website, for trying the admin's "Add a source" by hand. The functions'
// address guard lets this one origin through, and only on the emulator.
ensureLine(envFile, 'VENUE_TEST_ORIGINS', `http://127.0.0.1:${PORT}`);
const keyOf = (service: string): string => readValue(secretFile, `${service}_API_KEY`);

/** A made-up show's details as a venue's page would carry them, `days` from today at 8pm with no time zone. */
function standInEvent(name: string, days: number, place: string): string {
  const day = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const data = { '@context': 'https://schema.org', '@type': 'MusicEvent', name, startDate: `${day}T20:00`, location: { '@type': 'Place', name: place } };
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

const STAND_IN_ACTS = ['The Made-Up Band', 'Placeholder Parade', 'Lorem and the Ipsums', 'Sample Rate', 'The Test Tones', 'Dummy Data', 'Null Pointer Trio', 'The Fixtures'];

/**
 * The stand-in venue site:
 *   /venue-list/          one page carrying every show, in two rooms
 *   /venue-pages/         a calendar linking to one page per show (and to a blog)
 *   /venue-pages/event/N/ a show page; number 3 carries no show details, like a redesigned page
 *   /venue-none/          a page with nothing to read
 *   /venue-closed/        forbidden by robots.txt
 */
function standInVenue(pathname: string): string | null {
  const page = (body: string): string => `<!doctype html><html lang="en"><head><title>Stand-in venue</title></head><body>${body}</body></html>`;
  if (pathname === '/robots.txt') return 'User-agent: *\nDisallow: /venue-closed/\n';
  if (pathname === '/venue-list/') {
    return page(`<h1>Shows</h1>${STAND_IN_ACTS.slice(0, 6).map((act, i) => standInEvent(act, 3 + i * 4, i % 3 === 2 ? 'The Back Room' : 'The Stand-In Hall')).join('')}`);
  }
  if (pathname === '/venue-pages/') {
    const shows = STAND_IN_ACTS.map((act, i) => `<a href="/venue-pages/event/${i + 1}/">${act}</a>`).join(' ');
    return page(`<h1>Calendar</h1>${shows} <a href="/venue-pages/blog/a">a</a> <a href="/venue-pages/blog/b">b</a> <a href="/venue-pages/blog/c">c</a> <a href="/venue-pages/about">About</a>`);
  }
  const show = /^\/venue-pages\/event\/(\d+)\/$/.exec(pathname);
  if (show) {
    const n = Number(show[1]);
    if (n < 1 || n > STAND_IN_ACTS.length) return null;
    return page(n === 3 ? '<h1>This page was redesigned</h1>' : `<h1>${STAND_IN_ACTS[n - 1]}</h1>${standInEvent(STAND_IN_ACTS[n - 1], 2 + n * 3, 'The Stand-In Hall')}`);
  }
  if (pathname === '/venue-none/' || pathname === '/venue-closed/') return page('<h1>Welcome</h1><p>Nothing to read here.</p>');
  return null;
}

/** What each stand-in was last sent, newest last. */
const received: { service: string; at: string; path: string; query: Record<string, string>; keyOk: boolean; body?: unknown }[] = [];
function remember(entry: Omit<(typeof received)[number], 'at'>): void {
  received.push({ ...entry, at: new Date().toISOString() });
  if (received.length > 100) received.shift();
}

/** A canned Perplexity reply, chosen by what the system prompt asks for. */
function perplexityReply(system: string): unknown {
  const say = (content: string): unknown => ({ choices: [{ message: { role: 'assistant', content } }] });
  if (/briefings for concert-goers/.test(system)) {
    return say('```json\n' + JSON.stringify({ summary: 'A test artist summary [1].', soundDescription: 'Test sound.', liveReputation: 'Test live.', forFansOf: ['Test A', 'Test B'], websiteUrl: 'javascript:alert(1)', imageUrl: 'https://images.example.test/artist.jpg' }) + '\n```');
  }
  if (/pre-show briefing/.test(system)) return say(JSON.stringify({ showPreview: 'Test preview.', venueInsight: 'Test venue.', proTips: ['Arrive early'], listeningGuide: ['Song A'] }));
  if (/venue guide/.test(system)) return say(JSON.stringify({ overview: 'Test overview.', atmosphere: 'Test atmosphere.', tips: ['Park nearby'] }));
  if (/image researcher/.test(system)) return { choices: [{ message: { role: 'assistant', content: '' } }], images: [{ image_url: 'https://images.example.test/press.jpg', width: 1200, height: 800 }, { image_url: 'http://10.0.0.1/x.jpg', width: 2000, height: 2000 }] };
  if (/ticket purchase URLs/.test(system)) return say('https://tickets.example.test/event/123.');
  // Written the way the real model answers, awkward parts included: a link inside bold,
  // footnote markers, a list, and a link the page must refuse.
  return say([
    'A test answer from the stand-in Roadie. Your pick is **[Test Band](/search?q=Test+Band) with Guest Act** at [The Hall](/search?q=The+Hall) on **December 12**. [5]',
    '',
    'If that is sold out: [1][4]',
    '- **[Second Band](/search?q=Second+Band)**, December 14',
    '- [Unsafe link](javascript:alert(1)) should show as plain words',
  ].join('\n'));
}

async function bodyOf(request: import('node:http').IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const publicKey = createPublicKey(createPrivateKey(readValue(secretFile, 'APPLE_MUSIC_PRIVATE_KEY')));

/** True when the bearer token is an unexpired ES256 token signed by the local test key. */
function tokenIsGood(header: string | undefined): boolean {
  const token = (header ?? '').replace(/^Bearer\s+/i, '');
  const [head, body, signature] = token.split('.');
  if (!head || !body || !signature) return false;
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as { exp?: number };
    if (!claims.exp || claims.exp * 1000 < Date.now()) return false;
    return verify('sha256', Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

interface Entry { id: string; name: string; artistName: string; albumName: string; year: string; colour: string }

// Made up for testing. Ids are not real Apple Music ids.
const CATALOG: Entry[] = [
  { id: '900001', name: 'Them Changes (Live)', artistName: 'Thundercat', albumName: 'Live at the Test Hall', year: '2019', colour: '#7a1f3d' },
  { id: '900002', name: 'Them Changes', artistName: 'Thundercat', albumName: 'Drunk', year: '2017', colour: '#e0457b' },
  { id: '900003', name: 'Funny Thing', artistName: 'Thundercat', albumName: 'It Is What It Is', year: '2020', colour: '#2bb7c4' },
  { id: '900004', name: 'Dragonball Durag', artistName: 'Thundercat', albumName: 'It Is What It Is', year: '2020', colour: '#2bb7c4' },
  { id: '900005', name: 'Show You the Way', artistName: 'Thundercat', albumName: 'Drunk', year: '2017', colour: '#e0457b' },
  { id: '900006', name: 'A Fan\'s Mail (Tron Song Suite II)', artistName: 'Thundercat', albumName: 'Drunk', year: '2017', colour: '#e0457b' },
  { id: '900007', name: 'Back Pocket', artistName: 'Vulfpeck', albumName: 'Thrill of the Arts', year: '2015', colour: '#f6a821' },
  { id: '900008', name: 'Dean Town', artistName: 'Vulfpeck', albumName: 'The Beautiful Game', year: '2016', colour: '#9be15d' },
  { id: '900009', name: 'Purple Rain', artistName: 'Prince & The Revolution', albumName: 'Purple Rain', year: '1984', colour: '#4b2a7a' },
  { id: '900010', name: 'Them Changes', artistName: 'Karaoke Night Band', albumName: 'In the Style of Thundercat', year: '2021', colour: '#555555' },
];

const words = (text: string): string[] => text.toLowerCase().replace(/\(.*?\)/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];

function search(term: string, origin: string): unknown[] {
  const asked = new Set(words(term));
  return CATALOG.filter((entry) => words(entry.name).every((word) => asked.has(word))).map((entry) => ({
    id: entry.id,
    type: 'songs',
    attributes: {
      name: entry.name,
      artistName: entry.artistName,
      albumName: entry.albumName,
      durationInMillis: 180000 + Number(entry.id.slice(-2)) * 7000,
      releaseDate: `${entry.year}-01-01`,
      url: `https://music.apple.com/us/song/${entry.id}`,
      artwork: { url: `${origin}/art/${entry.id}/{w}x{h}.svg` },
      previews: [{ url: `${origin}/preview/${entry.id}.wav` }],
    },
  }));
}

/** Two seconds of a quiet tone, so the preview button has something to play. */
function toneWav(hz: number): Buffer {
  const rate = 8000;
  const samples = rate * 2;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const fade = Math.min(1, i / 400, (samples - i) / 400);
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 4000 * fade), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`);
  const origin = `http://127.0.0.1:${PORT}`;
  response.setHeader('Access-Control-Allow-Origin', '*');

  const art = /^\/art\/(\d+)\//.exec(url.pathname);
  if (art) {
    const colour = CATALOG.find((entry) => entry.id === art[1])?.colour ?? '#444444';
    response.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    response.end(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" fill="${colour}"/><circle cx="60" cy="60" r="26" fill="#ffffff" opacity=".55"/></svg>`);
    return;
  }
  const preview = /^\/preview\/(\d+)\.wav$/.exec(url.pathname);
  if (preview) {
    response.writeHead(200, { 'Content-Type': 'audio/wav' });
    response.end(toneWav(220 + (Number(preview[1]) % 10) * 40));
    return;
  }
  const query = Object.fromEntries(url.searchParams);
  const json = (status: number, value: unknown): void => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(value));
  };
  if (url.pathname === '/__last') { json(200, received); return; }
  if (url.pathname === '/perplexity/chat/completions' && request.method === 'POST') {
    const keyOk = request.headers.authorization === `Bearer ${keyOf('PERPLEXITY')}`;
    const body = JSON.parse(await bodyOf(request) || '{}') as { messages?: { role: string; content: string }[] };
    remember({ service: 'perplexity', path: url.pathname, query, keyOk, body });
    if (!keyOk) { json(401, { error: 'bad key' }); return; }
    json(200, perplexityReply(body.messages?.find((m) => m.role === 'system')?.content ?? ''));
    return;
  }
  if (url.pathname.startsWith('/setlistfm/')) {
    const keyOk = request.headers['x-api-key'] === keyOf('SETLISTFM');
    remember({ service: 'setlistfm', path: url.pathname.slice('/setlistfm'.length), query, keyOk });
    if (!keyOk) { json(403, { error: 'bad key' }); return; }
    json(200, { setlist: [], page: 1, total: 0 });
    return;
  }
  if (url.pathname.startsWith('/ticketmaster/')) {
    const keyOk = query.apikey === keyOf('TICKETMASTER');
    const rest = { ...query };
    delete rest.apikey;
    remember({ service: 'ticketmaster', path: url.pathname.slice('/ticketmaster'.length), query: rest, keyOk });
    if (!keyOk) { json(401, { error: 'bad key' }); return; }
    // One made-up show by id, at a place in Norfolk, for trying a listing fix in the emulator.
    const one = /^\/ticketmaster\/discovery\/v2\/events\/([A-Za-z0-9_-]+)\.json$/.exec(url.pathname);
    if (one) {
      if (one[1] !== 'StandIn1') { json(404, { errors: [{ detail: 'Resource not found' }] }); return; }
      const day = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
      json(200, { id: 'StandIn1', name: 'A Made-Up Touring Band', dates: { start: { localDate: day, dateTime: `${day}T01:00:00Z` } },
        _embedded: { venues: [{ id: 'StandInVenue', name: 'The Stand-In Arena', location: { latitude: '36.8500', longitude: '-76.2900' } }] } });
      return;
    }
    json(200, { _embedded: { events: [] } });
    return;
  }
  if (/^\/v1\/catalog\/[a-z]{2}\/search$/.test(url.pathname)) {
    if (!tokenIsGood(request.headers.authorization)) {
      response.writeHead(401, { 'Content-Type': 'application/json' });
      response.end('{"errors":[{"status":"401"}]}');
      return;
    }
    const data = search(url.searchParams.get('term') ?? '', origin);
    console.log(`search "${url.searchParams.get('term')}" → ${data.length}`);
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ results: data.length > 0 ? { songs: { data } } : {} }));
    return;
  }
  const venuePage = standInVenue(url.pathname);
  if (venuePage !== null) {
    response.writeHead(200, { 'Content-Type': url.pathname === '/robots.txt' ? 'text/plain' : 'text/html; charset=utf-8' });
    response.end(venuePage);
    return;
  }
  response.writeHead(url.pathname === '/' ? 200 : 404, { 'Content-Type': 'text/plain' });
  response.end(url.pathname === '/' ? 'Stand-in services for local testing.\n' : 'Not found.\n');
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Stand-in services on http://127.0.0.1:${PORT}`);
});
