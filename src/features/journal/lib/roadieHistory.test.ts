import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import { roadieHistory } from './roadieHistory';

const stub = (artistName: string, showDate: string, extra: Partial<StubRecord> = {}): StubRecord =>
  ({ id: `${artistName}-${showDate}`, userId: 'u', artistName, venueName: 'The National', date: '', showDate, status: 'attended', visibility: 'private', createdAt: '', updatedAt: '', genre: 'Jazz', ...extra } as StubRecord);

const stubs = [
  stub('Thundercat', '2023-08-05', { companions: ['Jordan'], privateNotes: 'secret note', photos: [{ url: 'https://photos.example.test/p.jpg', alt: 'photo-description-zz' }], links: [{ label: 'review-link-zz', url: 'https://links.example.test' }] }),
  stub('Thundercat', '2025-10-28', { venueName: 'The Anthem', genre: 'Experimental' }),
  stub('Julian Lage Trio', '2024-02-01'),
  stub('Julian Lage', '2025-03-01'),
  stub('BTS', '2027-08-10', { status: 'going', venueName: 'M&T Bank Stadium', genre: 'Pop' }),
  stub('Old Plan', '2020-01-01', { status: 'going' }),
];

describe('roadieHistory', () => {
  const h = roadieHistory(stubs, '2026-12-03');

  it('counts attended shows, acts, genres and venues', () => {
    expect(h.shows).toBe(4);
    expect(h.artists).toEqual([{ name: 'Julian Lage', count: 2 }, { name: 'Thundercat', count: 2 }]);
    expect(h.genres).toEqual([{ name: 'Jazz', count: 3 }, { name: 'Experimental', count: 1 }]);
    expect(h.venues).toEqual([{ name: 'The National', count: 3 }, { name: 'The Anthem', count: 1 }]);
  });

  it('lists only shows still to come as going', () => {
    expect(h.going).toEqual([{ artist: 'BTS', venue: 'M&T Bank Stadium', date: '2027-08-10' }]);
  });

  it('never carries notes, companions, photos or links', () => {
    const text = JSON.stringify(h);
    for (const word of ['secret note', 'Jordan', 'example.test', 'photo-description-zz', 'review-link-zz']) expect(text).not.toContain(word);
  });
});
