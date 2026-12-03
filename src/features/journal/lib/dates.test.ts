import { describe, expect, it } from 'vitest';
import {
  chronological, compareByShowDate, daysBetween, isIsoDay, noonUtc, parseIsoDay, stubShowDate,
  toDate, toIsoDay,
} from './dates';

const timestamp = (d: Date): { toDate: () => Date } => ({ toDate: () => d });

describe('isIsoDay', () => {
  it('accepts real days and rejects everything else', () => {
    expect(isIsoDay('2026-08-01')).toBe(true);
    expect(isIsoDay('2024-02-29')).toBe(true);
    expect(isIsoDay('2026-02-30')).toBe(false);
    expect(isIsoDay('2026-8-1')).toBe(false);
    expect(isIsoDay('2026-08-01T20:00:00')).toBe(false);
    expect(isIsoDay(undefined)).toBe(false);
    expect(isIsoDay(20260801)).toBe(false);
  });
});

describe('parseIsoDay and toIsoDay', () => {
  it('round-trip on the local calendar', () => {
    const d = parseIsoDay('2023-02-21');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2023, 1, 21, 0]);
    expect(toIsoDay(d)).toBe('2023-02-21');
  });
});

describe('noonUtc', () => {
  it('is 12:00 UTC on the given day', () => {
    expect(noonUtc('2026-08-10').toISOString()).toBe('2026-08-10T12:00:00.000Z');
  });

  it('falls on the same calendar day in every US time zone', () => {
    const zones = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
      'America/Anchorage', 'Pacific/Honolulu'];
    for (const day of ['2026-01-01', '2026-03-08', '2026-07-04', '2026-11-01', '2026-12-31']) {
      for (const timeZone of zones) {
        const local = new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(noonUtc(day));
        expect(local, `${day} in ${timeZone}`).toBe(day);
      }
    }
  });
});

describe('toDate', () => {
  it('reads Timestamps, Dates and strings', () => {
    const d = new Date(2024, 6, 28, 20, 0);
    expect(toDate(timestamp(d))).toBe(d);
    expect(toDate(d)).toBe(d);
    expect(toDate(d.toISOString())?.getTime()).toBe(d.getTime());
  });

  it('reads a bare day as local midnight, not UTC', () => {
    expect(toDate('2024-07-28')?.getDate()).toBe(28);
  });

  it('returns null for missing or unreadable values', () => {
    expect(toDate(undefined)).toBeNull();
    expect(toDate(null)).toBeNull();
    expect(toDate('')).toBeNull();
    expect(toDate('not a date')).toBeNull();
  });
});

describe('stubShowDate', () => {
  it('prefers showDate over date', () => {
    expect(stubShowDate({ showDate: '2022-07-24', date: timestamp(new Date(2022, 6, 23, 20)) })).toBe('2022-07-24');
  });

  it('falls back to the local day of date', () => {
    expect(stubShowDate({ date: timestamp(new Date(2024, 9, 8, 20, 0)) })).toBe('2024-10-08');
    expect(stubShowDate({ date: new Date(2024, 9, 8, 23, 59).toISOString() })).toBe('2024-10-08');
  });

  it('ignores a malformed showDate', () => {
    expect(stubShowDate({ showDate: '10/8/2024', date: timestamp(new Date(2024, 9, 8, 20)) })).toBe('2024-10-08');
  });

  it('returns an empty string when there is no usable date', () => {
    expect(stubShowDate({ date: '' })).toBe('');
  });
});

describe('daysBetween', () => {
  it('counts whole days in either direction', () => {
    expect(daysBetween('2023-02-15', '2023-02-21')).toBe(6);
    expect(daysBetween('2023-02-21', '2023-02-15')).toBe(-6);
    expect(daysBetween('2023-08-04', '2023-08-04')).toBe(0);
  });

  it('is not thrown off by daylight saving changes', () => {
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-10-31', '2026-11-02')).toBe(2);
  });

  it('crosses leap days and years', () => {
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2);
    expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
  });
});

describe('sorting', () => {
  const a = { id: 'a', showDate: '2023-08-05', date: '', sortIndex: 1 };
  const b = { id: 'b', showDate: '2023-08-05', date: '', sortIndex: 0 };
  const c = { id: 'c', showDate: '2022-02-13', date: '' };
  const undated = { id: 'x', date: '' };

  it('orders by show date, then by running order within a day', () => {
    expect(chronological([a, undated, b, c]).map((s) => s.id)).toEqual(['c', 'b', 'a', 'x']);
  });

  it('does not change the list it was given', () => {
    const list = [a, b, c];
    chronological(list);
    expect(list.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('treats a missing running order as zero', () => {
    expect(compareByShowDate({ showDate: '2023-08-05', date: '' }, b)).toBe(0);
  });
});
