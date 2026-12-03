// A stand-in for Apple Music's catalog search, for local work on Playlists.
//
//   npm run fake:apple        (then `npm run emulators` and `npm run dev:emu`)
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

createServer((request, response) => {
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
  response.writeHead(url.pathname === '/' ? 200 : 404, { 'Content-Type': 'text/plain' });
  response.end(url.pathname === '/' ? 'Fake Apple Music catalog for local testing.\n' : 'Not found.\n');
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Fake Apple Music catalog on http://127.0.0.1:${PORT}`);
});
