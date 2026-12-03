import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import type { Home } from '@/features/journal/lib/stats';
import { wrappedData } from './data';
import { SLIDE_HEIGHT, SLIDE_WIDTH, buildSlides, type SlideImage } from './draw';
import { PALETTE_KEYS } from './palettes';

const RICHMOND: Home = { city: 'Richmond', state: 'VA', lat: 37.5407, lng: -77.436 };
let n = 0;
const stub = (artistName: string, showDate: string, extra: Partial<StubRecord> = {}): StubRecord => ({
  id: `s${++n}`, userId: 'u', artistName, venueName: 'The National', date: '', showDate, city: 'Richmond', state: 'VA',
  geo: { lat: RICHMOND.lat, lng: RICHMOND.lng }, genre: 'Funk', companions: ['Jordan', 'Jamie'], status: 'attended', visibility: 'private', createdAt: '', updatedAt: '', ...extra,
});
const newport = { venueName: 'Newport Jazz Festival', city: 'Newport', state: 'RI', geo: { lat: 41.4901, lng: -71.3128 }, genre: 'Jazz' };
const song = (title: string) => ({ title, encore: false, isCover: false });

const full: StubRecord[] = [
  stub('Cory Wong', '2026-01-10', { setlist: { source: 'user', sets: [{ songs: [song('Lunchtime'), song('Golden')] }] } }),
  stub('Thundercat', '2026-03-01', { setlist: { source: 'user', sets: [{ songs: [song('Them Changes')] }] } }),
  stub('Marcus Miller', '2026-07-31', { ...newport, sortIndex: 0 }),
  stub('Julian Lage Trio', '2026-07-31', { ...newport, sortIndex: 1 }),
  stub('Thundercat', '2026-08-02', { ...newport, setlist: { source: 'user', sets: [{ songs: [song('Them Changes')] }] } }),
  stub('Phish', '2026-10-06'),
];
const bare: StubRecord[] = [stub('Phish', '2025-10-06', { genre: undefined, city: undefined, state: undefined, geo: undefined })];

/** A stand-in for a canvas context: records the text drawn and answers measureText. */
function fakeContext(): { ctx: CanvasRenderingContext2D; text: string[]; images: number } {
  const state = { text: [] as string[], images: 0 };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, key: string) {
      if (key === 'measureText') return (t: string) => ({ width: t.length * 20 });
      if (key === 'fillText') return (t: string) => { state.text.push(t); };
      if (key === 'drawImage') return () => { state.images += 1; };
      if (key in target) return target[key];
      return () => undefined;
    },
    set(target, key: string, value) { target[key] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, get text() { return state.text; }, get images() { return state.images; } };
}
const image: SlideImage = { width: 800, height: 600 } as SlideImage;

describe('buildSlides', () => {
  const d = wrappedData(full, '2026', RICHMOND)!;
  const slides = buildSlides(d, 'stage', []);

  it('is the right size for a story', () => {
    expect([SLIDE_WIDTH, SLIDE_HEIGHT]).toEqual([1080, 1920]);
  });

  it('makes the slides a full year needs, in order', () => {
    expect(slides.map((s) => s.label)).toEqual([
      'Cover', 'Shows', 'Most seen', 'Venues', 'Road trips', 'Months', 'Night of the week', 'Genres', 'Songs', 'Festival',
      'Streaks', 'First and last', 'At a glance', 'Every show', 'Thanks',
    ]);
  });

  it('leaves out slides the year has nothing for', () => {
    const lean = buildSlides(wrappedData(bare, '2025', null)!, 'stage', []);
    expect(lean.map((s) => s.label)).toEqual(['Cover', 'Shows', 'No repeats', 'Venues', 'Months', 'Night of the week', 'Streaks', 'First and last', 'At a glance', 'Every show', 'Thanks']);
  });

  it('adds the photo wall only with four or more loaded photos', () => {
    expect(buildSlides(d, 'stage', [image, image, image, null]).map((s) => s.label)).not.toContain('Photos');
    expect(buildSlides(d, 'stage', [image, image, image, image]).map((s) => s.label)).toContain('Photos');
  });

  it('describes every slide in words, with the numbers on it', () => {
    for (const slide of slides) expect(slide.alt.length, slide.label).toBeGreaterThan(20);
    expect(slides[0].alt).toBe('Showbook Wrapped 2026: my year in live music, 6 shows.');
    expect(slides[1].alt).toBe('In 2026 I went to 6 shows: 5 artists, 2 venues, 2 cities. About one every 61 days.');
    expect(slides.find((s) => s.label === 'Most seen')?.alt).toBe('Artists I saw most in 2026: Thundercat (2).');
    expect(slides.find((s) => s.label === 'Road trips')?.alt).toMatch(/^In 2026 I took 1 trip for music, about \d+ miles round trip: Newport, RI\.$/);
    expect(slides.find((s) => s.label === 'Songs')?.alt).toBe('At least 4 songs heard live in 2026 (from 3 setlists). Heard most: Them Changes by Thundercat, 2 times.');
    expect(slides.find((s) => s.label === 'Festival')?.alt).toBe('Newport Jazz Festival 2026: 3 sets over 2 days, including Marcus Miller, Julian Lage Trio, Thundercat.');
  });

  it('never puts the names of who came along on a slide or in its description', () => {
    for (const palette of PALETTE_KEYS) {
      for (const slide of buildSlides(d, palette, [image, image, image, image])) {
        const canvas = fakeContext();
        slide.draw(canvas.ctx);
        const everything = `${slide.alt}\n${canvas.text.join('\n')}`;
        expect(everything, `${palette} ${slide.label}`).not.toMatch(/Jordan|Jamie/i);
      }
    }
  });

  it('draws every slide without error, in every palette, with and without photos', () => {
    for (const palette of PALETTE_KEYS) {
      for (const images of [[], [image, null, image, image, image]]) {
        for (const slide of buildSlides(d, palette, images)) {
          const canvas = fakeContext();
          expect(() => slide.draw(canvas.ctx), `${palette} ${slide.label}`).not.toThrow();
          expect(canvas.text.length, `${palette} ${slide.label}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('puts a photo on the cover when there is one', () => {
    const withPhoto = fakeContext();
    buildSlides(d, 'stage', [image])[0].draw(withPhoto.ctx);
    expect(withPhoto.images).toBe(1);
    const without = fakeContext();
    slides[0].draw(without.ctx);
    expect(without.images).toBe(0);
  });
});
