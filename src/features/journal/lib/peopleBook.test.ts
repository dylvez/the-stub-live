import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import { maybeSame, mergePlan, peopleInBook, showsToInvite } from './peopleBook';

const stub = (id: string, showDate: string, companions: string[], links: StubRecord['companionLinks'] = []): StubRecord => ({
  id, userId: 'me', artistName: `Band ${id}`, venueName: 'A Hall', date: showDate, showDate, visibility: 'private',
  createdAt: showDate, updatedAt: showDate, companions, companionLinks: links,
} as StubRecord);

const book = [
  stub('s1', '2024-01-10', ['Mike', 'Sam']),
  stub('s2', '2025-03-02', ['Michael', 'Sam'], [{ name: 'Sam', uid: 'sam-uid' }]),
  stub('s3', '2025-06-20', ['Sam', 'mike '], [{ name: 'Sam', inviteId: 'inv-1' }]),
  stub('s4', '2023-11-11', ['Mike Jones']),
];

describe('everyone in your "Who came" lists', () => {
  it('counts shows per name, newest first, with who is linked or invited', () => {
    const people = peopleInBook(book);
    expect(people.map((p) => [p.name, p.shows])).toEqual([['Sam', 3], ['Michael', 1], ['mike', 1], ['Mike', 1], ['Mike Jones', 1]]);
    expect(people[0]).toMatchObject({ name: 'Sam', stubIds: ['s3', 's2', 's1'], lastDay: '2025-06-20', uid: 'sam-uid', linked: 1, invited: 1 });
    expect(people.find((p) => p.name === 'Mike')).not.toHaveProperty('uid');
  });

  it('suggests names that may be one person', () => {
    const people = peopleInBook(book);
    expect(maybeSame('Mike', people).sort()).toEqual(['Mike Jones', 'mike']);
    expect(maybeSame('Sam', people)).toEqual([]);
    expect(maybeSame('Ben', peopleInBook([stub('a', '2024-01-01', ['Ben', 'Benny', 'Bea'])]))).toEqual(['Benny']);
    expect(maybeSame('Al', peopleInBook([stub('a', '2024-01-01', ['Al', 'Alice'])]))).toEqual([]);
  });

  it('is empty for a book with no names', () => {
    expect(peopleInBook([stub('s1', '2024-01-01', [])])).toEqual([]);
  });
});

describe('merging two spellings', () => {
  it('renames on every show, once, and keeps the other names', () => {
    const { changes, skipped } = mergePlan([...book, stub('s5', '2025-01-01', ['Mike', 'Michael'])], 'Mike', 'Michael');
    expect(skipped).toBe(0);
    expect(changes).toEqual([
      { stubId: 's1', companions: ['Michael', 'Sam'], companionLinks: [] },
      { stubId: 's5', companions: ['Michael'], companionLinks: [] },
    ]);
  });

  it('moves a link to the merged name, preferring a linked person over an invitation', () => {
    const shows = [stub('s1', '2024-01-01', ['Benny', 'Ben'], [{ name: 'Benny', inviteId: 'i1' }, { name: 'Ben', uid: 'ben-uid' }])];
    expect(mergePlan(shows, 'Benny', 'Ben').changes[0].companionLinks).toEqual([{ name: 'Ben', uid: 'ben-uid' }]);
    const invitedOnly = [stub('s1', '2024-01-01', ['Benny'], [{ name: 'Benny', inviteId: 'i1' }])];
    expect(mergePlan(invitedOnly, 'Benny', 'Ben').changes[0]).toEqual({ stubId: 's1', companions: ['Ben'], companionLinks: [{ name: 'Ben', inviteId: 'i1' }] });
  });

  it('leaves alone a show where the two names are two different linked people', () => {
    const shows = [stub('s1', '2024-01-01', ['Sam', 'Samantha'], [{ name: 'Sam', uid: 'a' }, { name: 'Samantha', uid: 'b' }])];
    expect(mergePlan(shows, 'Sam', 'Samantha')).toEqual({ changes: [], skipped: 1 });
  });

  it('does nothing for the same name, or an empty one', () => {
    expect(mergePlan(book, 'Sam', 'Sam').changes).toEqual([]);
    expect(mergePlan(book, '', 'Sam').changes).toEqual([]);
  });
});

describe('inviting someone to all their shows', () => {
  it('covers the shows where they are neither linked nor invited, newest first', () => {
    const sam = peopleInBook(book).find((p) => p.name === 'Sam')!;
    expect(showsToInvite(book, sam)).toEqual(['s1']);
    const mike = peopleInBook(book).find((p) => p.name === 'Mike')!;
    expect(showsToInvite(book, mike)).toEqual(['s1']);
    const many = Array.from({ length: 120 }, (_, i) => stub(`m${i}`, `2020-01-${String((i % 28) + 1).padStart(2, '0')}`, ['Pat']));
    const pat = peopleInBook(many)[0];
    expect(showsToInvite(many, pat)).toHaveLength(100);
  });
});
