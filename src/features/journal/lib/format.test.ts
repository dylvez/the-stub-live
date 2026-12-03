import { describe, expect, it } from 'vitest';
import { cityLine, formatDay, formatShowDate, hashOf, plural, whereLine } from './format';

describe('formatDay', () => {
  it('writes a day in each style', () => {
    expect(formatDay('2023-08-06')).toBe('Sun, Aug 6, 2023');
    expect(formatDay('2023-08-06', 'long')).toBe('Sunday, August 6, 2023');
    expect(formatDay('2023-08-06', 'short')).toBe('Aug 6, 2023');
    expect(formatDay('2023-08-06', 'monthDay')).toBe('Aug 6');
  });

  it('says so when there is no usable date', () => {
    expect(formatDay('')).toBe('Date unknown');
    expect(formatShowDate({ date: '' })).toBe('Date unknown');
  });

  it('uses showDate, so a noon-UTC timestamp never shifts the day', () => {
    expect(formatShowDate({ showDate: '2026-08-10', date: { toDate: () => new Date('2026-08-10T12:00:00Z') } as never })).toBe('Mon, Aug 10, 2026');
  });
});

describe('place lines', () => {
  it('joins city with state, or with a foreign country', () => {
    expect(cityLine({ city: 'Richmond', state: 'VA', country: 'US' })).toBe('Richmond, VA');
    expect(cityLine({ city: 'London', country: 'GB' })).toBe('London, GB');
    expect(cityLine({ city: 'Somewhere', country: 'US' })).toBe('Somewhere');
    expect(cityLine({})).toBe('');
  });

  it('puts the venue first', () => {
    expect(whereLine({ venueName: 'The National', city: 'Richmond', state: 'VA' })).toBe('The National · Richmond, VA');
    expect(whereLine({ venueName: 'The National' })).toBe('The National');
  });
});

describe('plural and hashOf', () => {
  it('pluralises', () => {
    expect(plural(1, 'show')).toBe('1 show');
    expect(plural(0, 'show')).toBe('0 shows');
    expect(plural(2, 'city', 'cities')).toBe('2 cities');
  });

  it('gives the same number for the same text', () => {
    expect(hashOf('imp-showbook-bts-2026-08-10')).toBe(hashOf('imp-showbook-bts-2026-08-10'));
    expect(hashOf('a')).not.toBe(hashOf('b'));
    expect(Number.isInteger(hashOf('x')) && hashOf('x') >= 0).toBe(true);
  });
});
