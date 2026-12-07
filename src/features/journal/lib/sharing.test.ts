import { describe, expect, it } from 'vitest';
import type { SharedPage } from '@/types';
import { hasContent, mySharing, namesList, peopleOnShow, sharedPhotos } from './sharing';

const page = (uid: string, extra: Partial<SharedPage> = {}): SharedPage => ({ uid, stubId: `${uid}-stub`, ...extra });

describe('the other people on my show', () => {
  const group = { members: ['ann', 'me', 'ben', 'cat'] };
  const stub = { companionLinks: [{ name: 'Benny', uid: 'ben', inviteId: 'i1' }, { name: 'Ann E.', uid: 'ann' }, { name: 'Not linked' }] };
  const profiles = { ann: { displayName: 'Ann Example', avatar: 'https://x.test/ann.jpg' }, ben: { displayName: '  ' }, cat: null };

  it('leaves me out, and puts those who have shared something first', () => {
    const people = peopleOnShow('me', stub, group, [page('cat', { writeUp: 'Loved it' }), page('ben')], profiles);
    expect(people.map((p) => p.uid)).toEqual(['cat', 'ann', 'ben']);
    expect(people.map((p) => !!p.page)).toEqual([true, false, false]);
  });

  it('uses their own name, then the name I typed, then a plain stand-in', () => {
    const people = peopleOnShow('me', stub, group, [], profiles);
    expect(people.map((p) => p.name)).toEqual(['Ann Example', 'Benny', 'Someone on this show']);
    expect(people[0].avatar).toBe('https://x.test/ann.jpg');
  });

  it('lets me remove only the people who accepted an invitation I sent', () => {
    const people = peopleOnShow('me', stub, group, [], profiles);
    expect(people.map((p) => [p.uid, p.invitedByMe])).toEqual([['ann', false], ['ben', true], ['cat', false]]);
  });

  it('treats a page with nothing in it as nothing shared', () => {
    expect(hasContent(null)).toBe(false);
    expect(hasContent(page('ben'))).toBe(false);
    expect(hasContent(page('ben', { highlights: [], photos: [], vibeRating: {} }))).toBe(false);
    expect(hasContent(page('ben', { rating: 4 }))).toBe(true);
    expect(hasContent(page('ben', { photos: [{ url: 'https://x.test/a.jpg', alt: 'A crowd' }] }))).toBe(true);
  });
});

describe('small pieces', () => {
  it('credits each shared photo to the person who shared it', () => {
    expect(sharedPhotos(page('ann', { photos: [{ url: 'https://x.test/a.jpg', alt: 'A crowd', caption: 'Encore' }] }), 'Ann')).toEqual([
      { url: 'https://x.test/a.jpg', alt: 'A crowd', caption: 'Encore', credit: 'Ann' },
    ]);
    expect(sharedPhotos(page('ann'), 'Ann')).toEqual([]);
  });

  it('counts what of my own show is shared, and the photos held back for want of a description', () => {
    expect(mySharing({ photos: [{ url: 'a', alt: 'Described' }, { url: 'b' }, { url: 'c', alt: ' ' }] })).toEqual({ anything: true, photosShared: 1, photosHeldBack: 2 });
    expect(mySharing({ photos: [{ url: 'b' }] })).toEqual({ anything: false, photosShared: 0, photosHeldBack: 1 });
    expect(mySharing({ rating: 4 }).anything).toBe(true);
    expect(mySharing({}).anything).toBe(false);
  });

  it('lists names in words', () => {
    expect(namesList([])).toBe('');
    expect(namesList(['Ann'])).toBe('Ann');
    expect(namesList(['Ann', 'Ben'])).toBe('Ann and Ben');
    expect(namesList(['Ann', 'Ben', 'Cat'])).toBe('Ann, Ben and Cat');
    expect(namesList(['Ann', 'Ben', 'Cat', 'Dee', 'Eve'])).toBe('Ann, Ben and 3 others');
  });
});
