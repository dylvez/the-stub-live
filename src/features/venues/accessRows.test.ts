import { describe, expect, it } from 'vitest';
import { accessRows, hasAnyReport } from './accessRows';

describe('a venue\'s wheelchair access, as Google Maps reports it', () => {
  it('says yes, no or not reported, and never more than was said', () => {
    // Reveler, 2026-12-04: only the entrance is reported
    expect(accessRows({ entrance: true }).map((r) => [r.key, r.answer])).toEqual([
      ['parking', 'not reported'], ['entrance', 'yes'], ['seating', 'not reported'], ['restroom', 'not reported'],
    ]);
    expect(accessRows({ restroom: false }).find((r) => r.key === 'restroom')?.answer).toBe('no');
  });

  it('knows when there is nothing to show', () => {
    expect(hasAnyReport(undefined)).toBe(false);
    expect(hasAnyReport({})).toBe(false);
    expect(hasAnyReport({ seating: false })).toBe(true);
  });
});
