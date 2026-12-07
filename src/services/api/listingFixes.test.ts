import { describe, expect, it } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import type { EventData } from '@/types';
import { applyFix, applyFixes, toFix, type ListingFix } from './listingFixes';

const show = (id: string, extra: Partial<EventData> = {}): EventData => ({
  id, artistIds: ['a'], venueId: 'v', date: Timestamp.fromMillis(0), status: 'scheduled', source: 'ticketmaster',
  externalIds: {}, lastUpdated: Timestamp.fromMillis(0), ...extra,
});
const fix = (eventId: string, extra: Partial<ListingFix> = {}): ListingFix => ({
  eventId, regionId: 'richmond-va', hidden: false, soldOut: false, cancelled: false, reason: '',
  show: { title: 'A Band', venueName: 'A Hall', start: new Date(0) }, ...extra,
});

describe('listing fixes in the app', () => {
  it('take a hidden show out of a list, and leave the rest in order', () => {
    const fixes = new Map([['tm-2', fix('tm-2', { hidden: true, reason: 'A duplicate of another listing' })]]);
    expect(applyFixes([show('tm-1'), show('tm-2'), show('vv-3')], fixes).map((e) => e.id)).toEqual(['tm-1', 'vv-3']);
  });

  it('mark a show sold out or cancelled, without changing anything else about it', () => {
    const original = show('tm-1', { ticketUrl: 'https://tickets.test/1', soldOut: false });
    expect(applyFix(original, fix('tm-1', { soldOut: true }))).toEqual({ ...original, soldOut: true });
    expect(applyFix(original, fix('tm-1', { cancelled: true }))).toEqual({ ...original, status: 'cancelled' });
    expect(applyFix(original, undefined)).toBe(original);
  });

  it('never un-mark what the source itself says', () => {
    const soldOutAlready = show('vv-1', { soldOut: true });
    expect(applyFix(soldOutAlready, fix('vv-1', { cancelled: true }))).toMatchObject({ soldOut: true, status: 'cancelled' });
  });

  it('return the same list when there are no fixes', () => {
    const list = [show('tm-1')];
    expect(applyFixes(list, new Map())).toBe(list);
  });

  it('read a stored fix, and skip one without a show date', () => {
    expect(toFix('tm-1', { regionId: 'r', hidden: true, reason: 'Not a show', show: { title: 'X', venueName: 'Y', start: Timestamp.fromMillis(1000) } }))
      .toMatchObject({ eventId: 'tm-1', hidden: true, soldOut: false, reason: 'Not a show', show: { title: 'X', start: new Date(1000) } });
    expect(toFix('tm-1', { hidden: true })).toBeNull();
  });
});
