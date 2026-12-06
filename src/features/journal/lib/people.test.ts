import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import { acceptedSince, invitationProblem, linkedNamesMissing, myShowFor, peopleOf } from './people.ts';

const at = (ms: number) => ({ toMillis: () => ms }) as never;
const show = (extra: Partial<StubRecord>): StubRecord => ({
  id: 's1', userId: 'me', artistName: 'Cory Wong', venueName: 'The National', date: '2025-03-08', showDate: '2025-03-08',
  visibility: 'private', createdAt: '', updatedAt: '', ...extra,
});

describe('peopleOf', () => {
  it('keeps the typed order and says where each name stands', () => {
    const people = peopleOf({
      companions: ['Sam', 'My brother', 'Jo'],
      companionLinks: [{ name: 'Jo', uid: 'u-jo', inviteId: 'i2' }, { name: 'My brother', inviteId: 'i1' }],
    });
    expect(people).toEqual([
      { name: 'Sam', state: 'typed' },
      { name: 'My brother', state: 'invited', inviteId: 'i1' },
      { name: 'Jo', state: 'linked', uid: 'u-jo', inviteId: 'i2' },
    ]);
  });

  it('still shows a linked person whose name was taken out of the typed list', () => {
    expect(peopleOf({ companions: ['Sam'], companionLinks: [{ name: 'Jo', uid: 'u-jo' }] }))
      .toEqual([{ name: 'Sam', state: 'typed' }, { name: 'Jo', state: 'linked', uid: 'u-jo' }]);
  });

  it('copes with nothing, repeats and blanks', () => {
    expect(peopleOf({})).toEqual([]);
    expect(peopleOf({ companions: ['Sam', ' Sam ', '', 'Sam'] })).toEqual([{ name: 'Sam', state: 'typed' }]);
    expect(peopleOf({ companions: ['Sam'], companionLinks: [{ name: 'Sam' }] })).toEqual([{ name: 'Sam', state: 'typed' }]);
  });
});

describe('linkedNamesMissing', () => {
  it('lists linked names a typed list has dropped, and not merely invited ones', () => {
    const links = [{ name: 'Jo', uid: 'u-jo' }, { name: 'Sam', inviteId: 'i1' }, { name: 'Al', uid: 'u-al' }];
    expect(linkedNamesMissing(['Al'], links)).toEqual(['Jo']);
    expect(linkedNamesMissing(['Al'], undefined)).toEqual([]);
  });
});

describe('acceptedSince', () => {
  const stubs = [
    show({ id: 'a', companionLinks: [{ name: 'Sam', uid: 'u1', inviteId: 'i1', linkedAt: at(2000) }, { name: 'Jo', inviteId: 'i2' }] }),
    show({ id: 'b', artistName: 'Vulfpeck', companionLinks: [{ name: 'Al', uid: 'u2', inviteId: 'i3', linkedAt: at(3000) }] }),
    // A show I was invited to: the link to my inviter has no invitation id of mine.
    show({ id: 'c', companionLinks: [{ name: 'Pat', uid: 'u3', linkedAt: at(4000) }] }),
  ];

  it('finds my accepted invitations, newest first', () => {
    expect(acceptedSince(stubs, 0).map((j) => [j.stubId, j.name])).toEqual([['b', 'Al'], ['a', 'Sam']]);
  });

  it('leaves out those already seen', () => {
    expect(acceptedSince(stubs, 2000).map((j) => j.name)).toEqual(['Al']);
    expect(acceptedSince(stubs, 3000)).toEqual([]);
  });
});

describe('myShowFor', () => {
  const invited = { artistName: 'Cory Wong', venueName: 'The National', showDate: '2025-03-08', going: false };

  it('finds the same act on the same night at the same venue', () => {
    expect(myShowFor(invited, [show({ id: 'x', artistName: 'Vulfpeck' }), show({ id: 'mine', venueName: 'National' })])?.id).toBe('mine');
  });

  it('accepts a differently named venue only on exactly the same day', () => {
    expect(myShowFor(invited, [show({ id: 'mine', venueName: 'Somewhere else' })])?.id).toBe('mine');
    expect(myShowFor(invited, [show({ id: 'next', venueName: 'Somewhere else', showDate: '2025-03-09', date: '2025-03-09' })])).toBeNull();
  });

  it('matches a late show dated the day after, at the same venue', () => {
    expect(myShowFor(invited, [show({ id: 'late', showDate: '2025-03-09', date: '2025-03-09' })])?.id).toBe('late');
  });

  it('leaves out a show already linked with other people, and finds nothing when there is nothing', () => {
    expect(myShowFor(invited, [show({ id: 'linked', groupId: 'g9' })])).toBeNull();
    expect(myShowFor(invited, [])).toBeNull();
  });
});

describe('invitationProblem', () => {
  const open = { fromUid: 'ann', expiresAt: at(10_000) };

  it('lets an open invitation through, signed in or not', () => {
    expect(invitationProblem(open, 'ben', 5000)).toBeNull();
    expect(invitationProblem(open, null, 5000)).toBeNull();
  });

  it('names what is wrong', () => {
    expect(invitationProblem({ ...open, cancelled: true }, 'ben', 5000)).toBe('cancelled');
    expect(invitationProblem(open, 'ann', 5000)).toBe('own');
    expect(invitationProblem({ ...open, acceptedBy: 'cat' }, 'ben', 5000)).toBe('used');
    expect(invitationProblem({ ...open, acceptedBy: 'cat' }, null, 5000)).toBe('used');
    expect(invitationProblem(open, 'ben', 10_000)).toBe('lapsed');
  });

  it('lets the person who accepted it open it again', () => {
    expect(invitationProblem({ ...open, acceptedBy: 'ben' }, 'ben', 99_999)).toBeNull();
  });
});
