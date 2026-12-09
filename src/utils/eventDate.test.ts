import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { toEventDate } from './eventDate';

const SHOW = new Date('2026-12-08T23:30:00Z');

describe('a show date in any form it arrives in', () => {
  it('reads a Firestore Timestamp', () => {
    expect(toEventDate(Timestamp.fromDate(SHOW)).getTime()).toBe(SHOW.getTime());
  });

  // A show opened from a list: router state is a structured clone, which drops the methods.
  it('reads a Timestamp that came through router state', () => {
    const cloned = structuredClone(Timestamp.fromDate(SHOW));
    expect(typeof (cloned as { toDate?: unknown }).toDate).toBe('undefined');
    expect(toEventDate(cloned).getTime()).toBe(SHOW.getTime());
  });

  // A show found in the localStorage cache.
  it('reads a Timestamp that came through JSON', () => {
    const parsed: unknown = JSON.parse(JSON.stringify(Timestamp.fromDate(SHOW)));
    expect(toEventDate(parsed).getTime()).toBe(SHOW.getTime());
  });

  it('reads a Date, an ISO string and a number', () => {
    expect(toEventDate(SHOW)).toBe(SHOW);
    expect(toEventDate(SHOW.toISOString()).getTime()).toBe(SHOW.getTime());
    expect(toEventDate(SHOW.getTime()).getTime()).toBe(SHOW.getTime());
  });
});
