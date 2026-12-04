import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import { tasteOf, tasteScore } from './taste';

const stub = (artistName: string, genre?: string, status: 'attended' | 'going' = 'attended'): StubRecord =>
  ({ id: artistName, userId: 'u', artistName, venueName: 'V', date: '', showDate: '2025-01-01', status, visibility: 'private', createdAt: '', updatedAt: '', ...(genre ? { genre } : {}) } as StubRecord);

const taste = tasteOf([
  stub('Thundercat', 'Experimental'), stub('Thundercat', 'Experimental'), stub('Cory Wong', 'Funk'),
  stub('Snarky Puppy', 'Jazz'), stub('Julian Lage Trio', 'Jazz'), stub('BTS', 'Pop', 'going'),
]);

describe('tasteOf', () => {
  it('counts every attended show, and not the ones you are only going to', () => {
    expect(taste.artists.get('thundercat')).toBe(2);
    expect(taste.artists.get('julian lage')).toBe(1);
    expect(taste.artists.has('bts')).toBe(false);
    expect(Object.fromEntries(taste.genres)).toEqual({ experimental: 2, funk: 1, jazz: 2 });
  });
});

describe('tasteScore', () => {
  it('puts an act you have seen ahead of a genre match', () => {
    expect(tasteScore(taste, 'Thundercat', ['R&B'])).toBeGreaterThan(tasteScore(taste, 'Someone New', ['Jazz']));
  });
  it('counts a genre once, under either its own name or the Showbook\'s', () => {
    expect(tasteScore(taste, 'New Band', ['Jazz', 'jazz'])).toBe(2);
    expect(tasteScore(taste, 'New Band', ['Jazz Fusion'], (g) => (g === 'Jazz Fusion' ? 'Jazz' : undefined))).toBe(2);
    expect(tasteScore(taste, 'New Band', ['Country'])).toBe(0);
  });
});
