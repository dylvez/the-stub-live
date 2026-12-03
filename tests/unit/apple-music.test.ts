// The Apple Music function's own logic (functions/appleMusicLogic.js): token signing, song
// matching and the cache rules. No network.

import { generateKeyPairSync, verify } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

interface CatalogSong { id: string; attributes: Record<string, unknown> }
interface Track { title: string; artist: string; cover: string }
interface Song { appleId: string; name: string; artist: string; album: string; art: string; preview: string; ms: number; year: string; url: string }
interface Logic {
  MAX_TRACKS: number;
  MISS_TTL_MS: number;
  TOKEN_LIFE_SECONDS: number;
  norm(text: unknown): string;
  mintToken(input: { teamId: string; keyId: string; privateKey: string; now: number }): { token: string; exp: number };
  cleanTrack(raw: unknown): Track | null;
  cacheKey(storefront: string, track: Track): string;
  cacheId(key: string): string;
  cacheIsFresh(entry: { song: Song | null; at: number } | null | undefined, nowMs: number): boolean;
  best(pool: CatalogSong[], who: string, title: string): { song: CatalogSong | null; score: number };
  matchOne(track: Track, search: (term: string) => Promise<CatalogSong[]>): Promise<Song | null>;
  mapLimit<T, R>(items: T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]>;
}

const logic = createRequire(import.meta.url)('../../functions/appleMusicLogic.js') as Logic;

const catalog = (id: string, name: string, artistName: string, albumName = 'Album', extra: Record<string, unknown> = {}): CatalogSong => ({
  id, attributes: { name, artistName, albumName, durationInMillis: 200000, releaseDate: '2017-02-24', url: `https://music.apple.com/us/song/${id}`, ...extra },
});

describe('norm', () => {
  it('ignores case, accents, punctuation, a leading "The" and bracketed notes', () => {
    expect(logic.norm('The Béatles')).toBe('beatles');
    expect(logic.norm('Them Changes (Live) [feat. Someone]')).toBe('themchanges');
    expect(logic.norm("Don't Stop Believin'")).toBe('dontstopbelievin');
  });
  it('keeps names in other scripts, so they can still match', () => {
    expect(logic.norm('봄날')).not.toBe('');
    expect(logic.norm('봄날')).toBe(logic.norm(' 봄날! '));
    expect(logic.norm('봄날')).not.toBe(logic.norm('불타오르네'));
  });
  it('copes with nothing', () => {
    expect(logic.norm(undefined)).toBe('');
    expect(logic.norm(null)).toBe('');
  });
});

describe('mintToken', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
  const decode = (part: string): Record<string, unknown> => JSON.parse(Buffer.from(part, 'base64url').toString());

  it('signs an ES256 token that checks out against the public key', () => {
    const { token, exp } = logic.mintToken({ teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: pem, now: 1_800_000_000 });
    const [head, body, signature] = token.split('.');
    expect(decode(head)).toEqual({ alg: 'ES256', kid: 'KEY1234567', typ: 'JWT' });
    expect(decode(body)).toEqual({ iss: 'TEAM123456', iat: 1_800_000_000, exp: 1_800_000_000 + 12 * 3600 });
    expect(exp).toBe(1_800_000_000 + logic.TOKEN_LIFE_SECONDS);
    const ok = verify('sha256', Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
    expect(ok).toBe(true);
  });

  it('reads a key stored with "\\n" in place of line breaks', () => {
    const oneLine = pem.trim().replace(/\n/g, '\\n');
    expect(() => logic.mintToken({ teamId: 'T', keyId: 'K', privateKey: oneLine, now: 1 })).not.toThrow();
  });

  it('refuses when the team, the key id or the key is missing', () => {
    expect(() => logic.mintToken({ teamId: '', keyId: 'K', privateKey: pem, now: 1 })).toThrow();
    expect(() => logic.mintToken({ teamId: 'T', keyId: '', privateKey: pem, now: 1 })).toThrow();
    expect(() => logic.mintToken({ teamId: 'T', keyId: 'K', privateKey: '', now: 1 })).toThrow();
    expect(() => logic.mintToken({ teamId: 'T', keyId: 'K', privateKey: 'not a key', now: 1 })).toThrow();
  });
});

describe('cleanTrack and the cache', () => {
  it('trims a track and drops one with no title or the wrong shape', () => {
    expect(logic.cleanTrack({ title: '  Them Changes ', artist: ' Thundercat ', cover: 5 })).toEqual({ title: 'Them Changes', artist: 'Thundercat', cover: '' });
    expect(logic.cleanTrack({ title: '   ', artist: 'x' })).toBeNull();
    expect(logic.cleanTrack('Them Changes')).toBeNull();
    expect(logic.cleanTrack(null)).toBeNull();
    expect(logic.cleanTrack({ title: 'x'.repeat(999), artist: 'y'.repeat(999) })).toMatchObject({ title: 'x'.repeat(300), artist: 'y'.repeat(200) });
  });

  it('gives one cache entry to a song however it was typed, and a safe document id', () => {
    const a = logic.cacheKey('us', { title: 'Them Changes', artist: 'Thundercat', cover: '' });
    const b = logic.cacheKey('us', { title: 'them changes!', artist: 'THUNDERCAT', cover: '' });
    expect(a).toBe(b);
    expect(logic.cacheKey('gb', { title: 'Them Changes', artist: 'Thundercat', cover: '' })).not.toBe(a);
    expect(logic.cacheKey('us', { title: 'Them Changes', artist: 'Thundercat', cover: 'Prince' })).not.toBe(a);
    expect(logic.cacheId(a)).toMatch(/^[0-9a-f]{40}$/);
    expect(logic.cacheId(logic.cacheKey('us', { title: '../..', artist: '__x__', cover: '' }))).toMatch(/^[0-9a-f]{40}$/);
  });

  it('keeps a found song, and retries a miss after a month', () => {
    const song = { appleId: '1' } as Song;
    const now = 2_000_000_000_000;
    expect(logic.cacheIsFresh(null, now)).toBe(false);
    expect(logic.cacheIsFresh({ song, at: 0 }, now)).toBe(true);
    expect(logic.cacheIsFresh({ song: null, at: now - 1000 }, now)).toBe(true);
    expect(logic.cacheIsFresh({ song: null, at: now - logic.MISS_TTL_MS - 1 }, now)).toBe(false);
  });
});

describe('matching', () => {
  const studio = catalog('100', 'Them Changes', 'Thundercat', 'Drunk', { artwork: { url: 'https://img/{w}x{h}.jpg' }, previews: [{ url: 'https://audio/p.m4a' }] });
  const live = catalog('101', 'Them Changes (Live)', 'Thundercat', 'Live in Tokyo');
  const liveAlbum = catalog('102', 'Them Changes', 'Thundercat', 'Drunk (Live at the Roxy)');
  const karaoke = catalog('103', 'Them Changes', 'Karaoke Stars', 'In the Style of Thundercat');
  const purple = catalog('200', 'Purple Rain', 'Prince & The Revolution', 'Purple Rain');

  it('prefers the studio recording over a live or karaoke version, wherever it is in the results', () => {
    expect(logic.best([live, liveAlbum, karaoke, studio], 'thundercat', 'themchanges').song?.id).toBe('100');
    expect(logic.best([studio, live], 'thundercat', 'themchanges').song?.id).toBe('100');
  });

  it('returns what the app keeps about the song', async () => {
    const song = await logic.matchOne({ title: 'Them Changes', artist: 'Thundercat', cover: '' }, async () => [live, studio]);
    expect(song).toEqual({
      appleId: '100', name: 'Them Changes', artist: 'Thundercat', album: 'Drunk', art: 'https://img/120x120.jpg',
      preview: 'https://audio/p.m4a', ms: 200000, year: '2017', url: 'https://music.apple.com/us/song/100',
    });
  });

  it('searches with the artist first, then the title alone', async () => {
    const terms: string[] = [];
    const song = await logic.matchOne({ title: 'Them Changes', artist: 'Thundercat', cover: '' }, async (term) => {
      terms.push(term);
      return term === 'Them Changes' ? [studio] : [];
    });
    expect(terms).toEqual(['Them Changes Thundercat', 'Them Changes']);
    expect(song?.appleId).toBe('100');
  });

  it('falls back to the original artist for a cover the performer never recorded', async () => {
    const terms: string[] = [];
    const song = await logic.matchOne({ title: 'Purple Rain', artist: 'Cory Wong', cover: 'Prince' }, async (term) => {
      terms.push(term);
      return [purple];
    });
    expect(song?.appleId).toBe('200');
    expect(terms).toEqual(['Purple Rain Cory Wong', 'Purple Rain', 'Purple Rain Prince']);
  });

  it('does not accept the right title by somebody else, or the wrong title by the right artist', async () => {
    expect(await logic.matchOne({ title: 'Them Changes', artist: 'Thundercat', cover: '' }, async () => [karaoke])).toBeNull();
    expect(await logic.matchOne({ title: 'Funny Thing', artist: 'Thundercat', cover: '' }, async () => [studio])).toBeNull();
    expect(await logic.matchOne({ title: 'Purple Rain', artist: 'Cory Wong', cover: '' }, async () => [purple])).toBeNull();
  });

  it('finds nothing in an empty answer, and does not search for an empty title', async () => {
    let calls = 0;
    const search = async (): Promise<CatalogSong[]> => { calls += 1; return []; };
    expect(await logic.matchOne({ title: 'Them Changes', artist: 'Thundercat', cover: '' }, search)).toBeNull();
    expect(calls).toBe(2);
    expect(await logic.matchOne({ title: '(intro)', artist: 'Thundercat', cover: '' }, search)).toBeNull();
    expect(calls).toBe(2);
  });

  it('matches a title in another script', async () => {
    const spring = catalog('300', '봄날', 'BTS', 'You Never Walk Alone');
    expect((await logic.matchOne({ title: '봄날', artist: 'BTS', cover: '' }, async () => [spring]))?.appleId).toBe('300');
  });
});

describe('mapLimit', () => {
  it('keeps the order of the answers and never runs more than the limit at once', async () => {
    let running = 0;
    let most = 0;
    const out = await logic.mapLimit([5, 1, 4, 2, 3], 2, async (n) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, n));
      running -= 1;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 40, 20, 30]);
    expect(most).toBe(2);
    expect(await logic.mapLimit([], 3, async () => 1)).toEqual([]);
  });
});
