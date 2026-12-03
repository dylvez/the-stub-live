import { describe, expect, it } from 'vitest';
import type { StubPhoto } from '@/types';
import { creditLine, featurePhoto, fitWithin, leadArt, leadPhoto, photoAlt, photosMissingAlt, posterKind, safeLink } from './photos';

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

describe('leadArt', () => {
  const poster = { url: 'poster', thumbUrl: 'poster-t', alt: 'Tour poster', kind: 'tour poster', width: 600, height: 900 };
  const mine: StubPhoto[] = [{ url: 'a', thumbUrl: 'a-t', alt: 'The stage' }, { url: 'b' }];

  it('prefers a photo the owner chose, then the poster, then the first photo', () => {
    expect(leadArt({ photos: [mine[0], { ...mine[1], featured: true }], poster })).toMatchObject({ src: 'b', from: 'photo' });
    expect(leadArt({ photos: mine, poster })).toEqual({ src: 'poster-t', from: 'poster', fit: 'cover', alt: 'Tour poster' });
    expect(leadArt({ photos: mine })).toEqual({ src: 'a-t', from: 'photo', fit: 'cover', alt: 'The stage' });
    expect(leadArt({})).toBeNull();
    expect(leadArt({ poster: { url: '' } })).toBeNull();
  });

  it('shows a wide banner whole, and fills the frame with a tall poster or an artist photo', () => {
    expect(leadArt({ poster: { ...poster, width: 1800, height: 491 } })?.fit).toBe('contain');
    expect(leadArt({ poster: { ...poster, width: 600, height: 900 } })?.fit).toBe('cover');
    expect(leadArt({ poster: { ...poster, kind: 'artist photo', width: 1800, height: 1200 } })?.fit).toBe('cover');
    expect(leadArt({ poster: { url: 'p' } })).toMatchObject({ src: 'p', fit: 'cover', alt: '' });
  });
});

describe('credits', () => {
  it('names what a poster is', () => {
    expect(posterKind({ kind: 'tour poster' })).toBe('Tour poster');
    expect(posterKind({})).toBe('Poster');
  });
  it('credits a picture to its photographer, else to where it was found', () => {
    expect(creditLine({ credit: 'Jane Roe', sourceName: 'JamBase' })).toBe('Photo: Jane Roe');
    expect(creditLine({ credit: ' ', sourceName: 'JamBase' })).toBe('Photo: JamBase');
    expect(creditLine({})).toBe('');
  });
  it('links only to web addresses', () => {
    expect(safeLink('https://example.test/a')).toBe('https://example.test/a');
    expect(safeLink('javascript:alert(1)')).toBeNull();
    expect(safeLink(undefined)).toBeNull();
  });
});
