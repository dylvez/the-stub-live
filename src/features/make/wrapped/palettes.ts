// Colours for Wrapped slides. They come from the Showbook catalog unchanged.
//
// Each palette is four slide themes: background, text, accent. Text on its background is at
// least 4.5:1. The accent is used only for very large numbers and titles and is at least 3:1.
// tests/unit/wrapped-palettes.test.ts checks every pair.

export type PaletteKey = 'stage' | 'neon' | 'sunset' | 'mono' | 'garden';

export interface SlideTheme {
  bg: string;
  fg: string;
  accent: string;
  /** The halftone dots along the bottom: a tint of the accent, or of the text when they are the same. */
  dots: string;
}

export const PALETTES: Record<PaletteKey, { name: string; themes: [string, string, string][] }> = {
  stage: { name: 'Stage light', themes: [['#4b2a7a', '#f8f7fa', '#ffb238'], ['#eceaf0', '#1d1726', '#4b2a7a'], ['#ffb238', '#1d1726', '#1d1726'], ['#1d1726', '#eceaf0', '#ffb238']] },
  neon: { name: 'Neon night', themes: [['#0e0f1a', '#f4f1ea', '#ff4fa3'], ['#1d2150', '#f4f1ea', '#7de3ff'], ['#7de3ff', '#0e0f1a', '#0e0f1a'], ['#ff4fa3', '#0e0f1a', '#0e0f1a']] },
  sunset: { name: 'Sunset', themes: [['#2b1a4a', '#fff3e6', '#ff8a3d'], ['#ff8a3d', '#2b1a4a', '#2b1a4a'], ['#fff3e6', '#2b1a4a', '#c2410c'], ['#b0204f', '#fff3e6', '#ffd166']] },
  mono: { name: 'Mono red', themes: [['#111111', '#fafafa', '#ff3b30'], ['#fafafa', '#111111', '#d70015'], ['#ff3b30', '#111111', '#111111'], ['#262626', '#fafafa', '#ff6961']] },
  garden: { name: 'Garden', themes: [['#12372a', '#f1f7ed', '#a7e163'], ['#a7e163', '#12372a', '#12372a'], ['#f1f7ed', '#12372a', '#2f6b3a'], ['#2f6b3a', '#f1f7ed', '#ffd23f']] },
};

export const PALETTE_KEYS = Object.keys(PALETTES) as PaletteKey[];

function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

/** The four slide themes of a palette. Slides cycle through them. */
export function themesFor(key: PaletteKey): SlideTheme[] {
  return PALETTES[key].themes.map(([bg, fg, accent]) => ({
    bg,
    fg,
    accent,
    dots: accent !== fg ? withAlpha(accent, 0.45) : withAlpha(fg, 0.2),
  }));
}
