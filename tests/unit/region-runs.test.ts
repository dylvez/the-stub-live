// What the venue reader records about each read (functions/regionRunsLogic.js) and the shape of
// an admin log line (functions/adminLogLogic.js). The parts that need a database are tested
// against the emulator in tests/rules/admin.test.ts.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const runs = require('../../functions/regionRunsLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { logEntry } = require('../../functions/adminLogLogic.js') as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { ROOMS, SOURCES } = require('../../functions/venueSources.js') as any;

const now = new Date('2026-12-06T12:00:00.123Z');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const source = (id: string) => SOURCES.find((s: any) => s.id === id);

describe('a run record', () => {
  it('counts shows per room, with 0 for a listed room that had none', () => {
    const record = runs.runRecord(source('broadberry'), ROOMS, {
      records: [{ venueKey: 'broadberry' }, { venueKey: 'broadberry' }, { venueKey: 'camel' }],
      notes: { pages: 9, unrecognised: 1, failed: 2 },
    }, now);
    expect(record).toEqual({
      readAt: now, ok: true, shows: 3, pages: 9, unrecognised: 1, failed: 2,
      byRoom: { broadberry: 2, camel: 1, richmondmusichall: 0 },
    });
  });

  it('records a failed read with its reason, cut to a storable length', () => {
    const record = runs.runRecord(source('ember'), ROOMS, { error: 'x'.repeat(900) }, now);
    expect(record.ok).toBe(false);
    expect(record.shows).toBe(0);
    expect(record.error).toHaveLength(300);
    expect(record.byRoom).toEqual({});
  });

  it('lists a source\'s rooms once each, default room included, in a steady order', () => {
    expect(runs.roomsOf(source('canalclub'), ROOMS)).toEqual([{ key: 'canalclub', name: 'The Canal Club' }]);
    expect(runs.roomsOf(source('gallery5'), ROOMS)).toEqual([{ key: 'gallery5', name: 'Gallery5' }]);
    expect(runs.roomsOf(source('broadberry'), ROOMS).map((r: { key: string }) => r.key)).toEqual(['broadberry', 'camel', 'richmondmusichall']);
  });

  it('gives runs ids that sort by time and are safe as document ids', () => {
    expect(runs.runId(now)).toBe('2026-12-06T12-00-00-123Z');
    expect(runs.runId(new Date('2026-12-06T00:00:00Z')) < runs.runId(now)).toBe(true);
  });

  it('describes Richmond as the code knows it', () => {
    expect(runs.RICHMOND).toMatchObject({ id: 'richmond-va', name: 'Richmond', state: 'VA', timeZone: 'America/New_York', status: 'live' });
  });
});

describe('an admin log line', () => {
  it('needs who, where, what and which', () => {
    const entry = { by: 'owner-1', regionId: 'richmond-va', action: 'hide-show', target: 'venueEvents/abc' };
    expect(logEntry(entry, now)).toEqual({ ...entry, before: null, after: null, at: now });
    for (const missing of ['by', 'regionId', 'action', 'target']) {
      expect(() => logEntry({ ...entry, [missing]: ' ' }, now)).toThrow(missing);
    }
  });

  it('keeps small before and after values, and notes ones too large to keep', () => {
    const entry = { by: 'owner-1', regionId: 'richmond-va', action: 'save-room', target: 'rooms/camel' };
    expect(logEntry({ ...entry, before: { name: 'Camel' }, after: { name: 'The Camel' } }, now))
      .toMatchObject({ before: { name: 'Camel' }, after: { name: 'The Camel' } });
    expect(logEntry({ ...entry, after: { blob: 'x'.repeat(5000) } }, now).after).toMatchObject({ tooLargeToLog: true });
  });
});

describe('the rooms a source lists', () => {
  const rooms = { hall: { name: 'The Hall' }, annex: { name: 'The Annex' }, spare: { name: 'Spare Room' } };

  it('marks a catch-all room, which is normally empty, on a source that matches rooms by name', () => {
    expect(runs.roomsOf({ rooms: { 'the hall': 'hall', 'the annex': 'annex' }, defaultRoom: 'spare' }, rooms)).toEqual([
      { key: 'annex', name: 'The Annex' }, { key: 'hall', name: 'The Hall' }, { key: 'spare', name: 'Spare Room', fallback: true },
    ]);
  });

  it('does not mark a source\'s only room, or a default that is also matched by name', () => {
    expect(runs.roomsOf({ defaultRoom: 'hall' }, rooms)).toEqual([{ key: 'hall', name: 'The Hall' }]);
    expect(runs.roomsOf({ rooms: { 'the hall': 'hall' }, defaultRoom: 'hall' }, rooms)).toEqual([{ key: 'hall', name: 'The Hall' }]);
  });
});
