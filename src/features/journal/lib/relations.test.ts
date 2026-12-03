import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import { ordinal, relationsFor } from './relations';

const stub = (id: string, artistName: string, showDate: string, extra: Partial<StubRecord> = {}): StubRecord => ({
  id, userId: 'u', artistName, venueName: 'The National', date: '', showDate, visibility: 'private', createdAt: '', updatedAt: '', ...extra,
});

const all = [
  stub('t1', 'Thundercat', '2022-09-04'),
  stub('wong', 'Cory Wong', '2023-02-21'),
  stub('fest-a', 'Marcus Miller', '2023-08-06', { venueName: 'Newport Jazz Festival', sortIndex: 0 }),
  stub('fest-b', 'Julian Lage Trio', '2023-08-06', { venueName: 'Newport Jazz Festival', sortIndex: 1 }),
  stub('t2', 'Thundercat / Channel Tres', '2024-05-01', { venueName: 'the national ' }),
  stub('lage2', 'Julian Lage', '2025-01-10', { venueName: 'Modlin Center' }),
  stub('t3', 'Thundercat', '2026-10-17'),
  stub('future', 'Thundercat', '2027-01-01', { status: 'going' }),
];
const ids = (list: StubRecord[]): string[] => list.map((s) => s.id);
const rel = (id: string) => relationsFor(all.find((s) => s.id === id)!, all);

describe('ordinal', () => {
  it('handles the teens and the rest', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th'],
    );
  });
});

describe('relationsFor', () => {
  it('finds the previous and next show by date', () => {
    expect(rel('wong').previous?.id).toBe('t1');
    expect(rel('wong').next?.id).toBe('fest-a');
    expect(rel('t1').previous).toBeNull();
  });

  it('follows running order within a festival day', () => {
    expect(rel('fest-a').next?.id).toBe('fest-b');
    expect(rel('fest-b').previous?.id).toBe('fest-a');
  });

  it('counts days since the previous show', () => {
    expect(rel('wong').daysSinceLast).toBe(170);
    expect(rel('fest-b').daysSinceLast).toBe(0);
    expect(rel('t1').daysSinceLast).toBeNull();
  });

  it('lists other shows on the same day', () => {
    expect(ids(rel('fest-a').sameDay)).toEqual(['fest-b']);
    expect(rel('wong').sameDay).toEqual([]);
  });

  it('lists other times an act was seen, across double bills and name variants', () => {
    expect(ids(rel('t1').otherTimes)).toEqual(['t2', 't3']);
    expect(ids(rel('t2').otherTimes)).toEqual(['t1', 't3']);
    expect(ids(rel('fest-b').otherTimes)).toEqual(['lage2']);
    expect(rel('wong').otherTimes).toEqual([]);
  });

  it('says which time this was for the headline act', () => {
    expect(rel('t1').timesSeen).toEqual({ artist: 'Thundercat', nth: 1, total: 3 });
    expect(rel('t2').timesSeen).toEqual({ artist: 'Thundercat', nth: 2, total: 3 });
    expect(rel('lage2').timesSeen).toEqual({ artist: 'Julian Lage', nth: 2, total: 2 });
    expect(rel('wong').timesSeen).toBeNull();
  });

  it('lists other shows at the same venue, newest first, whatever the capitalisation', () => {
    expect(ids(rel('wong').alsoAtVenue)).toEqual(['t3', 't2', 't1']);
    expect(ids(rel('fest-a').alsoAtVenue)).toEqual([]);
  });

  it('leaves out shows the owner is only going to, except the one being viewed', () => {
    expect(rel('t3').next).toBeNull();
    expect(ids(rel('t3').otherTimes)).toEqual(['t1', 't2']);
    const future = rel('future');
    expect(future.previous?.id).toBe('t3');
    expect(future.timesSeen).toEqual({ artist: 'Thundercat', nth: 4, total: 4 });
  });

  it('copes with a stub that is not in the list', () => {
    const stranger = stub('x', 'Nobody', '2020-01-01');
    const r = relationsFor(stranger, all.filter((s) => s.id !== 'x'));
    expect(r.previous).toBeNull();
    expect(r.next).toBeNull();
  });
});
