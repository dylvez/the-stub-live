import { describe, expect, it } from 'vitest';
import { findSameShow, sameShow } from './duplicates';

const at = (y: number, m: number, d: number, h = 20): { toDate: () => Date } => ({ toDate: () => new Date(y, m - 1, d, h) });

describe('sameShow', () => {
  it('matches the same act on the same day', () => {
    expect(sameShow({ artistName: 'Cory Wong', showDate: '2023-02-21' }, { artistName: 'The Cory Wong Band', date: at(2023, 2, 21) })).toBe(true);
  });

  it('matches across double bills and when one name contains the other', () => {
    expect(sameShow({ artistName: 'Lamb of God / Mastodon', showDate: '2024-07-28' }, { artistName: 'Mastodon', showDate: '2024-07-28' })).toBe(true);
    expect(sameShow({ artistName: 'Fred Hersch & Esperanza Spalding', showDate: '2023-02-03' }, { artistName: 'Fred Hersch', showDate: '2023-02-03' })).toBe(true);
    expect(sameShow({ artistName: 'Joshua Redman 3x3', showDate: '2023-02-15' }, { artistName: 'Joshua Redman', showDate: '2023-02-15' })).toBe(true);
  });

  it('allows the day either side, and no further', () => {
    expect(sameShow({ artistName: 'Cory Wong', showDate: '2023-02-21' }, { artistName: 'Cory Wong', date: at(2023, 2, 22, 1) })).toBe(true);
    expect(sameShow({ artistName: 'Cory Wong', showDate: '2023-02-21' }, { artistName: 'Cory Wong', showDate: '2023-02-23' })).toBe(false);
  });

  it('does not match a different act that night, or the same act another year', () => {
    expect(sameShow({ artistName: 'Cory Wong', showDate: '2023-02-21' }, { artistName: 'Vulfpeck', showDate: '2023-02-21' })).toBe(false);
    expect(sameShow({ artistName: 'Cory Wong', showDate: '2023-02-21' }, { artistName: 'Cory Wong', showDate: '2024-02-21' })).toBe(false);
  });

  it('needs a date and a real name on both sides', () => {
    expect(sameShow({ artistName: 'Cory Wong' }, { artistName: 'Cory Wong', showDate: '2023-02-21' })).toBe(false);
    expect(sameShow({ artistName: 'X', showDate: '2023-02-21' }, { artistName: 'X', showDate: '2023-02-21' })).toBe(false);
  });
});

describe('findSameShow', () => {
  const existing = [
    { id: 'a', artistName: 'Thundercat', showDate: '2022-09-04' },
    { id: 'b', artistName: 'Cory Wong', showDate: '2023-02-21' },
  ];

  it('returns the matching record, or null', () => {
    expect(findSameShow({ artistName: 'Cory Wong', showDate: '2023-02-21' }, existing)?.id).toBe('b');
    expect(findSameShow({ artistName: 'Phish', showDate: '2023-02-21' }, existing)).toBeNull();
  });

  it('does not match a record against itself', () => {
    expect(findSameShow({ id: 'b', artistName: 'Cory Wong', showDate: '2023-02-21' }, existing)).toBeNull();
  });
});
