import { describe, expect, it } from 'vitest';
import type { SourceRun } from '@/types/admin';
import { ago, healthOf, mostUrgentFirst, summaryOf } from './health';

const now = new Date('2026-12-06T18:00:00Z');
const hoursAgo = (h: number): Date => new Date(now.getTime() - h * 3600 * 1000);

const run = (h: number, extra: Partial<SourceRun> = {}): SourceRun => ({
  readAt: hoursAgo(h), ok: true, shows: 20, pages: 21, unrecognised: 0, failed: 0, byRoom: { main: 20 }, ...extra,
});

const oneRoom = { rooms: [{ key: 'main', name: 'Main Room' }] };
const threeRooms = { rooms: [{ key: 'a', name: 'Room A' }, { key: 'b', name: 'Room B' }, { key: 'c', name: 'Room C' }] };

describe('a source\'s health', () => {
  it('says a source has never been read', () => {
    const h = healthOf(oneRoom, [], now);
    expect(h.state).toBe('never');
    expect(h.warnings).toEqual(['Not read yet.']);
    expect(h.rooms).toEqual([{ key: 'main', name: 'Main Room', shows: null, usual: null }]);
  });

  it('is working when the last read found its usual number of shows', () => {
    const h = healthOf(oneRoom, [run(2), run(14, { shows: 21 }), run(26, { shows: 19 })], now);
    expect(h.state).toBe('working');
    expect(h.warnings).toEqual([]);
    expect(h.shows).toBe(20);
    expect(h.earlier).toEqual([21, 19]);
  });

  it('takes the runs in any order', () => {
    const h = healthOf(oneRoom, [run(26, { shows: 19 }), run(2, { shows: 7 }), run(14, { shows: 21 })], now);
    expect(h.shows).toBe(7);
    expect(h.lastRead).toEqual(hoursAgo(2));
  });

  it('reports a failed read, and that the earlier shows are still listed', () => {
    const h = healthOf(oneRoom, [run(2, { ok: false, shows: 0, error: '503 for https://venue.test/' }), run(14)], now);
    expect(h.state).toBe('failed');
    expect(h.warnings).toEqual([
      'The last read failed: 503 for https://venue.test/.',
      'The shows from the last read that worked are still listed.',
    ]);
    expect(h.shows).toBe(20);
    expect(h.lastGood).toEqual(hoursAgo(14));
    // The read that worked is the count shown, so it is not also listed as an earlier one.
    expect(h.earlier).toEqual([]);
    const longer = healthOf(oneRoom, [run(2, { ok: false, error: 'x' }), run(14), run(26, { shows: 18 })], now);
    expect(longer.earlier).toEqual([18]);
  });

  it('names robots.txt when that is what stopped the read', () => {
    const h = healthOf(oneRoom, [run(2, { ok: false, error: 'robots.txt disallows https://venue.test/' })], now);
    expect(h.warnings).toEqual(["The site's robots.txt no longer allows reading.", 'No read has worked yet.']);
    expect(h.shows).toBeNull();
  });

  it('warns about no shows, unrecognised pages and unreadable pages', () => {
    expect(healthOf(oneRoom, [run(2, { shows: 0, byRoom: { main: 0 } })], now).warnings).toEqual(['No shows found.']);
    expect(healthOf(oneRoom, [run(2, { unrecognised: 12 })], now).warnings)
      .toEqual(["12 pages were not recognised. The site's layout may have changed."]);
    expect(healthOf(oneRoom, [run(2, { unrecognised: 1, failed: 1 })], now).warnings)
      .toEqual(["1 page was not recognised. The site's layout may have changed.", '1 page could not be read.']);
  });

  it('warns when a source has not been read for more than two runs', () => {
    expect(healthOf(oneRoom, [run(29)], now).warnings).toEqual([]);
    expect(healthOf(oneRoom, [run(31)], now).warnings).toEqual(['Not read for more than a day.']);
    expect(healthOf(oneRoom, [run(75)], now).warnings).toEqual(['Not read for 3 days.']);
  });

  it('warns about a sharp drop, but not from a small or missing history', () => {
    const dropped = healthOf(oneRoom, [run(2, { shows: 6 }), run(14), run(26, { shows: 22 }), run(38, { shows: 18 })], now);
    expect(dropped.state).toBe('look');
    expect(dropped.warnings).toEqual(['Far fewer shows than usual: 6, where earlier reads found about 20.']);
    expect(healthOf(oneRoom, [run(2, { shows: 1 }), run(14, { shows: 3 })], now).warnings).toEqual([]);
    expect(healthOf(oneRoom, [run(2, { shows: 1 })], now).warnings).toEqual([]);
    expect(healthOf(oneRoom, [run(2, { shows: 11 }), run(14)], now).warnings).toEqual([]);
  });

  it('judges each room of a source that lists several: the question The Camel raised', () => {
    const rooms = (a: number, b: number, c: number): Partial<SourceRun> => ({ shows: a + b + c, byRoom: { a, b, c } });
    const h = healthOf(threeRooms, [run(2, rooms(21, 15, 1)), run(14, rooms(21, 15, 9)), run(26, rooms(20, 15, 10))], now);
    expect(h.rooms).toEqual([
      { key: 'a', name: 'Room A', shows: 21, usual: 21, warning: undefined },
      { key: 'b', name: 'Room B', shows: 15, usual: 15, warning: undefined },
      { key: 'c', name: 'Room C', shows: 1, usual: 10, warning: 'Far fewer than usual.' },
    ]);
    expect(h.state).toBe('look');
    expect(h.warnings).toEqual([]);

    const empty = healthOf(threeRooms, [run(2, rooms(21, 15, 0))], now);
    expect(empty.rooms.at(2)).toEqual({ key: 'c', name: 'Room C', shows: 0, usual: null, warning: 'No shows listed.' });
    // A catch-all room, for shows that name no room, is not a fault when it is empty.
    const catchAll = healthOf({ rooms: [{ key: 'a', name: 'Room A' }, { key: 'c', name: 'Room C', fallback: true }] }, [run(2, { shows: 9, byRoom: { a: 9, c: 0 } })], now);
    expect(catchAll.state).toBe('working');
    expect(catchAll.rooms.at(1)).toMatchObject({ key: 'c', shows: 0, warning: undefined });
    expect(empty.state).toBe('look');
  });

  it('does not judge rooms on a read that failed', () => {
    const h = healthOf(threeRooms, [run(2, { ok: false, error: 'timeout', byRoom: {} }), run(14, { shows: 36, byRoom: { a: 21, b: 15, c: 0 } })], now);
    expect(h.rooms.map((r) => r.warning)).toEqual([undefined, undefined, undefined]);
    expect(h.rooms.map((r) => r.shows)).toEqual([21, 15, 0]);
  });
});

describe('the sentence at the top', () => {
  it('counts the sources that need a look', () => {
    expect(summaryOf([])).toBe('No sources yet.');
    expect(summaryOf(['working'])).toBe('The 1 source was read without problems.');
    expect(summaryOf(['working', 'working', 'working'])).toBe('All 3 sources were read without problems.');
    expect(summaryOf(['working', 'look', 'working'])).toBe('1 of 3 sources needs a look.');
    expect(summaryOf(['failed', 'look', 'never', 'working', 'working'])).toBe('3 of 5 sources need a look.');
  });
});

describe('the order sources are listed in', () => {
  it('puts what needs attention first, then by name', () => {
    const judged = [
      { source: { label: 'b.test' }, health: { state: 'working' as const } },
      { source: { label: 'd.test' }, health: { state: 'look' as const } },
      { source: { label: 'a.test' }, health: { state: 'working' as const } },
      { source: { label: 'c.test' }, health: { state: 'failed' as const } },
      { source: { label: 'e.test' }, health: { state: 'never' as const } },
    ];
    expect(mostUrgentFirst(judged).map((j) => j.source.label)).toEqual(['c.test', 'd.test', 'e.test', 'a.test', 'b.test']);
  });
});

describe('how long ago', () => {
  it('uses minutes, hours, then days', () => {
    expect(ago(now, now)).toBe('just now');
    expect(ago(new Date(now.getTime() - 60 * 1000), now)).toBe('1 minute ago');
    expect(ago(new Date(now.getTime() - 45 * 60 * 1000), now)).toBe('45 minutes ago');
    expect(ago(hoursAgo(1), now)).toBe('1 hour ago');
    expect(ago(hoursAgo(26), now)).toBe('26 hours ago');
    expect(ago(hoursAgo(72), now)).toBe('3 days ago');
  });
});
