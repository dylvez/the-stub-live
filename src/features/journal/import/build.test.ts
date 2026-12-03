import { describe, expect, it } from 'vitest';
import { buildStub, canSave, chosenCandidate, duplicateOf, isIncluded, resolveRow, stubIdFor, untouchedSinceImport } from './build';
import type { Candidate } from './match';
import type { ImportRow } from './types';

const candidate = (extra: Partial<Candidate> = {}): Candidate => ({
  setlistfmId: 'sfm1', url: 'https://www.setlist.fm/x', artist: 'Thundercat', date: '2025-10-28', venue: 'The Anthem', city: 'Washington', state: 'DC', country: 'US',
  geo: { lat: 38.9, lng: -77.03 }, sets: [{ encore: 0, songs: [{ title: 'Them Changes', encore: false, isCover: false }] }], songCount: 1, ...extra,
});
const row = (extra: Partial<ImportRow> = {}): ImportRow => ({
  key: 3, raw: 'Thundercat 10/28/2025', artist: 'Thundercat', date: '2025-10-28', status: 'exact', candidates: [candidate()], choice: 0, ...extra,
});
const context = { uid: 'u1', batchId: 'b1', source: 'paste' as const, now: new Date('2026-12-03T15:00:00Z') };

describe('resolveRow', () => {
  it('fills what was left out from the chosen match', () => {
    expect(resolveRow(row())).toMatchObject({
      artistName: 'Thundercat', showDate: '2025-10-28', venueName: 'The Anthem', city: 'Washington', state: 'DC', country: 'US',
      geo: { lat: 38.9, lng: -77.03 }, confidence: 'exact',
      setlist: { source: 'setlistfm', setlistfmId: 'sfm1', url: 'https://www.setlist.fm/x' },
    });
  });

  it('keeps setlist.fm\'s name for the act when it is not what was typed', () => {
    const gizz = candidate({ artist: 'King Gizzard & the Lizard Wizard' });
    expect(resolveRow(row({ artist: 'King Gizzard', candidates: [gizz] })).setlist?.artist).toBe('King Gizzard & the Lizard Wizard');
    expect(resolveRow(row({ artist: 'thundercat' })).setlist).not.toHaveProperty('artist');
  });

  it('keeps what the person typed over the match', () => {
    const r = resolveRow(row({ artist: 'Thunder Cat', date: '2025-10-29', venue: 'Anthem DC', status: 'likely' }));
    expect(r).toMatchObject({ artistName: 'Thunder Cat', showDate: '2025-10-29', venueName: 'Anthem DC', confidence: 'likely' });
  });

  it('does not borrow place details from a match in another city', () => {
    const r = resolveRow(row({ city: 'Richmond', status: 'likely' }));
    expect(r.city).toBe('Richmond');
    expect(r).not.toHaveProperty('state');
    expect(r).not.toHaveProperty('geo');
    expect(r).not.toHaveProperty('country');
  });

  it('uses the match for state and position when the typed city is the same', () => {
    expect(resolveRow(row({ city: 'washington' }))).toMatchObject({ city: 'washington', state: 'DC', geo: { lat: 38.9, lng: -77.03 } });
  });

  it('with no match chosen, keeps only what was typed', () => {
    const r = resolveRow(row({ choice: -1 }));
    expect(r).toMatchObject({ showDate: '2025-10-28', venueName: 'Unknown Venue', confidence: 'unmatched', chosen: null });
    expect(r).not.toHaveProperty('setlist');
    expect(r).not.toHaveProperty('city');
  });

  it('takes the date from the match when none was typed', () => {
    expect(resolveRow(row({ date: undefined, year: '2025', status: 'likely' })).showDate).toBe('2025-10-28');
    expect(resolveRow(row({ date: undefined, year: '2025', status: 'likely', choice: -1 })).showDate).toBeNull();
  });

  it('is only "likely" when the person picked a different candidate than the best one', () => {
    const two = row({ candidates: [candidate(), candidate({ setlistfmId: 'sfm2', venue: '9:30 Club' })], choice: 1 });
    expect(resolveRow(two)).toMatchObject({ confidence: 'likely', venueName: '9:30 Club' });
  });

  it('leaves out an empty setlist', () => {
    expect(resolveRow(row({ candidates: [candidate({ sets: [], songCount: 0 })] }))).not.toHaveProperty('setlist');
  });
});

describe('what gets saved', () => {
  it('needs a date and a finished lookup', () => {
    expect(canSave(row())).toBe(true);
    expect(canSave(row({ status: 'pending' }))).toBe(false);
    expect(canSave(row({ date: undefined, choice: -1, status: 'unmatched', candidates: [] }))).toBe(false);
    expect(canSave(row({ status: 'unmatched', candidates: [], choice: -1 }))).toBe(true);
    expect(canSave(row({ status: 'error', candidates: [], choice: -1 }))).toBe(true);
  });

  it('spots a show that is already in the archive', () => {
    const existing = [{ id: 'old', artistName: 'Thundercat', showDate: '2025-10-28' }];
    expect(duplicateOf(row(), existing)?.id).toBe('old');
    expect(duplicateOf(row(), [{ id: 'other', artistName: 'Phish', showDate: '2025-10-28' }])).toBeNull();
  });

  it('includes a row by default unless it is a duplicate, and respects the person\'s choice', () => {
    const existing = [{ id: 'old', artistName: 'Thundercat', showDate: '2025-10-28' }];
    expect(isIncluded(row(), [])).toBe(true);
    expect(isIncluded(row(), existing)).toBe(false);
    expect(isIncluded(row({ include: true }), existing)).toBe(true);
    expect(isIncluded(row({ include: false }), [])).toBe(false);
    expect(isIncluded(row({ include: true, date: undefined, choice: -1 }), [])).toBe(false);
  });
});

describe('buildStub', () => {
  it('builds a private, attended, unrated stub tagged with its batch', () => {
    expect(buildStub(row({ genre: 'Experimental', companions: ['Jordan'] }), context)).toEqual({
      id: 'imp-b1-3', userId: 'u1', artistName: 'Thundercat', venueName: 'The Anthem',
      date: new Date('2025-10-28T12:00:00Z'), showDate: '2025-10-28',
      genre: 'Experimental', city: 'Washington', state: 'DC', country: 'US', geo: { lat: 38.9, lng: -77.03 },
      companions: ['Jordan'], highlights: [], photos: [], photoCount: 0,
      setlist: { sets: [{ encore: 0, songs: [{ title: 'Them Changes', encore: false, isCover: false }] }], source: 'setlistfm', setlistfmId: 'sfm1', url: 'https://www.setlist.fm/x' },
      import: { source: 'paste', sourceId: '3', batchId: 'b1', confidence: 'exact' },
      status: 'attended', visibility: 'private', reactions: [], comments: [], shares: 0,
      createdAt: context.now, updatedAt: context.now,
    });
  });

  it('never has a rating, and has no undefined values', () => {
    const stub = buildStub(row({ choice: -1, status: 'unmatched', candidates: [] }), context)!;
    expect(stub).not.toHaveProperty('rating');
    expect(Object.values(stub).some((v) => v === undefined)).toBe(false);
    expect(stub.import?.confidence).toBe('unmatched');
  });

  it('returns null for a row with no date', () => {
    expect(buildStub(row({ date: undefined, choice: -1 }), context)).toBeNull();
  });

  it('gives the same row the same id every time', () => {
    expect(stubIdFor('b1', 3)).toBe('imp-b1-3');
    expect(chosenCandidate(row({ choice: 5 }))).toBeNull();
  });
});

describe('untouchedSinceImport', () => {
  const ts = (ms: number) => ({ toMillis: () => ms }) as never;
  it('is true only when created and updated are the same moment', () => {
    expect(untouchedSinceImport({ createdAt: ts(1000), updatedAt: ts(1000) })).toBe(true);
    expect(untouchedSinceImport({ createdAt: ts(1000), updatedAt: ts(2000) })).toBe(false);
    expect(untouchedSinceImport({ createdAt: '2026-12-03T15:00:00.000Z', updatedAt: '2026-12-03T15:00:00.000Z' })).toBe(true);
  });
});
