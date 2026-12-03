// Every Wrapped palette must keep its text readable: 4.5:1 for text on its background, and
// 3:1 for the accent, which is only ever used for very large numbers and titles.

import { describe, expect, it } from 'vitest';
import { PALETTES, PALETTE_KEYS, themesFor } from '../../src/features/make/wrapped/palettes.ts';

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
function luminance([r, g, b]: Rgb): number {
  const channel = (v: number): number => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each(PALETTE_KEYS)('%s palette', (key) => {
  it('has four themes and a name', () => {
    expect(PALETTES[key].name).toBeTruthy();
    expect(themesFor(key)).toHaveLength(4);
  });

  it('has text at 4.5:1 or better on every slide background', () => {
    for (const [i, theme] of themesFor(key).entries()) {
      expect(contrast(theme.fg, theme.bg), `${key} theme ${i} text`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('has an accent at 3:1 or better, for the very large type it is used on', () => {
    for (const [i, theme] of themesFor(key).entries()) {
      expect(contrast(theme.accent, theme.bg), `${key} theme ${i} accent`).toBeGreaterThanOrEqual(3);
    }
  });
});
