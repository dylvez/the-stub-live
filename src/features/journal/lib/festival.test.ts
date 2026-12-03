import { describe, expect, it } from 'vitest';
import { festivalKey, festivalOf, findFestivals } from './festival';

const stub = (id: string, venueName: string, showDate: string, sortIndex?: number) => ({
  id, venueName, showDate, date: '', ...(sortIndex === undefined ? {} : { sortIndex }),
});

const newport = [
  stub('lage', 'Newport Jazz Festival', '2023-08-06', 1),
  stub('peewee', 'Newport Jazz Festival', '2023-08-04', 0),
  stub('miller', 'Newport Jazz Festival', '2023-08-06', 0),
  stub('2026', 'Newport Jazz Festival', '2026-07-31'),
  stub('club', 'The National', '2023-08-06'),
  stub('lone', 'Richmond Folk Festival', '2023-10-14'),
  stub('fest-a', 'Iron Blossom Fest', '2024-09-21'),
  stub('fest-b', 'Iron Blossom Fest', '2024-09-22'),
  stub('manifest', 'The Manifesto Room', '2024-01-01'),
  stub('manifest-2', 'The Manifesto Room', '2024-02-01'),
];

describe('festivalKey', () => {
  it('is the venue and year for festival-named venues', () => {
    expect(festivalKey(newport[0])).toBe('Newport Jazz Festival|2023');
    expect(festivalKey(newport[6])).toBe('Iron Blossom Fest|2024');
  });

  it('is null for ordinary venues, including names that merely contain "fest"', () => {
    expect(festivalKey(newport[4])).toBeNull();
    expect(festivalKey(newport[8])).toBeNull();
  });

  it('is null without a date or venue', () => {
    expect(festivalKey({ venueName: 'Newport Jazz Festival', date: '' })).toBeNull();
    expect(festivalKey({ venueName: '', showDate: '2023-08-04', date: '' })).toBeNull();
  });
});

describe('findFestivals', () => {
  const festivals = findFestivals(newport);

  it('needs two or more sets in the same year', () => {
    expect(Array.from(festivals.keys()).sort()).toEqual(['Iron Blossom Fest|2024', 'Newport Jazz Festival|2023']);
  });

  it('lists the sets in running order', () => {
    expect(festivals.get('Newport Jazz Festival|2023')?.sets.map((s) => s.id)).toEqual(['peewee', 'miller', 'lage']);
  });

  it('builds the short stamp', () => {
    expect(festivals.get('Newport Jazz Festival|2023')).toMatchObject({ name: 'Newport Jazz Festival', year: '2023', short: 'Newport Jazz Fest ’23' });
    expect(festivals.get('Iron Blossom Fest|2024')?.short).toBe('Iron Blossom Fest ’24');
  });
});

describe('festivalOf', () => {
  it('finds the festival a set belongs to', () => {
    expect(festivalOf(newport[0], newport)?.sets).toHaveLength(3);
  });

  it('is null for a lone festival set, another year with one set, or a club show', () => {
    expect(festivalOf(newport[5], newport)).toBeNull();
    expect(festivalOf(newport[3], newport)).toBeNull();
    expect(festivalOf(newport[4], newport)).toBeNull();
  });

  it('keeps a venue name that contains a pipe intact', () => {
    const odd = [stub('a', 'Odd|Name Festival', '2025-05-01'), stub('b', 'Odd|Name Festival', '2025-05-02')];
    expect(festivalOf(odd[0], odd)).toMatchObject({ name: 'Odd|Name Festival', year: '2025' });
  });
});
