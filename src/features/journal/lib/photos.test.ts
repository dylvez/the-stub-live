import { describe, expect, it } from 'vitest';
import type { StubPhoto } from '@/types';
import { featurePhoto, fitWithin, leadPhoto, photoAlt, photosMissingAlt } from './photos';

const photos: StubPhoto[] = [{ url: 'a', alt: 'The stage' }, { url: 'b', featured: true }, { url: 'c', caption: 'Encore', alt: ' ' }];
const stub = { artistName: 'Cory Wong', venueName: 'The National' };

describe('leadPhoto', () => {
  it('is the featured photo, else the first, else nothing', () => {
    expect(leadPhoto({ photos })?.url).toBe('b');
    expect(leadPhoto({ photos: [photos[0], photos[2]] })?.url).toBe('a');
    expect(leadPhoto({})).toBeNull();
  });
});

describe('photoAlt and photosMissingAlt', () => {
  it('uses the description, then the caption, then a plain fallback', () => {
    expect(photoAlt(photos[0], stub)).toBe('The stage');
    expect(photoAlt(photos[2], stub)).toBe('Encore');
    expect(photoAlt(photos[1], stub)).toBe('Photo from Cory Wong at The National');
  });
  it('lists photos with no description of their own', () => {
    expect(photosMissingAlt(photos).map((p) => p.url)).toEqual(['b', 'c']);
    expect(photosMissingAlt(undefined)).toEqual([]);
  });
});

describe('featurePhoto', () => {
  it('marks one photo and unmarks the rest', () => {
    const next = featurePhoto(photos, 'c');
    expect(next.map((p) => !!p.featured)).toEqual([false, false, true]);
    expect(next[1]).not.toHaveProperty('featured');
    expect(next[0]).toEqual(photos[0]);
  });
  it('unmarks all when no photo is named, and does not change the list it was given', () => {
    expect(featurePhoto(photos, null).some((p) => 'featured' in p)).toBe(false);
    expect(photos[1].featured).toBe(true);
  });
});

describe('fitWithin', () => {
  it('shrinks the longest side to the limit and keeps the shape', () => {
    expect(fitWithin(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(fitWithin(3000, 4000, 480)).toEqual({ width: 360, height: 480 });
  });
  it('never enlarges, and never gives a side of zero', () => {
    expect(fitWithin(800, 600, 1920)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(5000, 2, 480)).toEqual({ width: 480, height: 1 });
  });
});
