// Guards the colour tokens in src/index.css: every text and control pairing the app uses must
// meet WCAG 2.2 AA in every theme. If you change a colour and this fails, pick another colour.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Rgb = [number, number, number];
type Tokens = Record<string, Rgb>;

const css = readFileSync('src/index.css', 'utf8');

function parseHex(hex: string): Rgb {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

/** The --color-stub-* declarations inside the block that starts at `opener`. */
function tokensIn(opener: string): Tokens {
  const start = css.indexOf(opener);
  if (start < 0) throw new Error(`Block not found in index.css: ${opener}`);
  const block = css.slice(start, css.indexOf('}', start));
  const tokens: Tokens = {};
  for (const m of block.matchAll(/--color-stub-([a-z-]+):\s*(#[0-9a-fA-F]{3,6})/g)) tokens[m[1]] = parseHex(m[2]);
  return tokens;
}

const night = tokensIn('@theme {');
const themes: Record<string, Tokens> = {
  night,
  stage: { ...night, ...tokensIn(':root[data-theme="stage"] {') },
  mono: { ...night, ...tokensIn(':root[data-theme="mono"] {') },
};

function luminance([r, g, b]: Rgb): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** A colour laid over a background at the given opacity, as `bg-stub-amber/15` does. */
function over(fg: Rgb, bg: Rgb, alpha: number): Rgb {
  return fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha))) as Rgb;
}

const SURFACES = ['bg', 'surface', 'surface-hover'];
const TEXT_COLOURS = ['text', 'muted', 'amber', 'coral', 'cyan', 'violet', 'green', 'orange'];
const TINTED = ['amber', 'coral', 'cyan', 'violet', 'green'];

describe.each(Object.entries(themes))('%s theme', (_name, t) => {
  it('defines every token', () => {
    for (const token of [...SURFACES, ...TEXT_COLOURS, 'amber-dim', 'border', 'border-light', 'focus', 'spot', 'on-spot']) {
      expect(t[token], token).toBeDefined();
    }
  });

  it('has readable text on every surface (4.5:1)', () => {
    for (const fg of TEXT_COLOURS) {
      for (const bg of SURFACES) {
        expect(contrast(t[fg], t[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('has readable text on its own tint, as badges and tinted buttons use (4.5:1)', () => {
    for (const colour of TINTED) {
      for (const bg of ['bg', 'surface']) {
        for (const alpha of [0.1, 0.15, 0.25]) {
          expect(contrast(t[colour], over(t[colour], t[bg], alpha)), `${colour} on ${colour}/${alpha * 100} over ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    expect(contrast(t.muted, over(t.amber, t.bg, 0.05)), 'muted on amber/5').toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.text, over(t.amber, t.surface, 0.1)), 'text on amber/10').toBeGreaterThanOrEqual(4.5);
  });

  it('has readable text on filled buttons and ink blocks (4.5:1)', () => {
    expect(contrast(t.bg, t.amber), 'page colour on amber').toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.bg, t['amber-dim']), 'page colour on amber-dim').toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.bg, t.violet), 'page colour on violet').toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.bg, t.coral), 'page colour on coral').toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.bg, t.text), 'page colour on ink').toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['on-spot'], t.spot), 'ink on spot').toBeGreaterThanOrEqual(4.5);
  });

  it('has control edges and focus rings that stand out (3:1)', () => {
    for (const bg of SURFACES) {
      expect(contrast(t['border-light'], t[bg]), `control edge on ${bg}`).toBeGreaterThanOrEqual(3);
      expect(contrast(t.focus, t[bg]), `focus ring on ${bg}`).toBeGreaterThanOrEqual(3);
      expect(contrast(t.amber, t[bg]), `chosen control on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('the full-screen viewers (photo viewer, Wrapped story)', () => {
  // They stay dark in every theme, so they carry their own focus ring colour.
  it('has a focus ring that stands out from the dark backdrop', () => {
    const start = css.indexOf('dialog.sb-lightbox {');
    const block = css.slice(start, css.indexOf('}', start));
    const background = parseHex(/background:\s*(#[0-9a-fA-F]{3,6})/.exec(block)![1]);
    const text = parseHex(/[^-]color:\s*(#[0-9a-fA-F]{3,6})/.exec(block)![1]);
    const focus = tokensIn('dialog.sb-lightbox {').focus;
    expect(focus).toBeDefined();
    expect(contrast(focus, background)).toBeGreaterThanOrEqual(3);
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });
});
