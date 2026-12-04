import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getGenreFallbackImage } from '../../src/utils/artistImage.ts';

const publicFile = (path: string): string => new URL(`../../public${path}`, import.meta.url).pathname;

describe('genre pictures for acts without a photo', () => {
  it('point at the screen-print set, and every one of them exists', () => {
    const genres = ['rock', 'metal', 'punk', 'electronic', 'hip-hop', 'rap', 'jazz', 'blues', 'classical', 'folk',
      'country', 'pop', 'latin', 'reggae', 'r&b', 'soul', 'indie', 'something unheard of'];
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const paths = new Set([
      ...genres.map((g) => getGenreFallbackImage([g])),
      ...names.map((n) => getGenreFallbackImage([], n)),
    ]);
    for (const path of paths) {
      expect(path).toMatch(/^\/images\/print\/genre-[a-z]+\.jpg$/);
      expect(existsSync(publicFile(path)), path).toBe(true);
    }
  });

  it('every icon the manifest names exists', () => {
    const manifest = JSON.parse(readFileSync(publicFile('/manifest.json'), 'utf8')) as { icons: { src: string }[] };
    for (const icon of manifest.icons) expect(existsSync(publicFile(icon.src)), icon.src).toBe(true);
  });
});
