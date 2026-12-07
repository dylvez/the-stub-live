// What a person shares of a night with the people linked on it (functions/sharingLogic.js).
// The promise: only the fields decision D1 lists are ever copied. Never private notes, saved
// links, the names they typed, or anything else a show holds.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const s = require('../../functions/sharingLogic.js') as any;

/** A show with a marked value in every field a show can hold. */
const everything = {
  id: 'KEEP-OUT-id', userId: 'KEEP-OUT-owner', eventId: 'KEEP-OUT-event', artistIds: ['KEEP-OUT-artist-id'],
  artistName: 'KEEP-OUT-artist', venueId: 'KEEP-OUT-venue-id', venueName: 'KEEP-OUT-venue', artistImage: 'https://x.test/KEEP-OUT-artist.jpg',
  date: 'KEEP-OUT-date', showDate: '2025-03-08', sortIndex: 987654, genre: 'KEEP-OUT-genre', city: 'KEEP-OUT-city', state: 'KO', country: 'KO',
  geo: { lat: 12.3456, lng: -65.4321 },
  rating: 4,
  vibeRating: { energy: 5, crowd: 4, sound: 3, intimacy: 2, secret: 9 },
  highlights: ['The encore', 'A guest came out'],
  standoutSong: 'The Long One',
  companions: ['KEEP-OUT-typed-name', 'KEEP-OUT-brother'],
  companionLinks: [{ name: 'KEEP-OUT-link-name', uid: 'KEEP-OUT-link-uid', inviteId: 'KEEP-OUT-invite' }],
  groupId: 'KEEP-OUT-group',
  shareWithGroup: true,
  setlist: { source: 'user', sets: [{ songs: [{ title: 'KEEP-OUT-song', notes: 'KEEP-OUT-song-note' }] }] },
  narrative: { body: '  What a night.\nSecond paragraph.  ', aiPromptResponses: [{ prompt: 'KEEP-OUT-prompt', response: 'KEEP-OUT-response' }] },
  photoCount: 3,
  photos: [
    { url: 'https://x.test/one.jpg', thumbUrl: 'https://x.test/one-thumb.jpg', alt: 'The band under red lights', caption: 'Second song', width: 1200, height: 800, storageRef: 'users/KEEP-OUT/stubs/a/one.jpg', thumbRef: 'KEEP-OUT-thumb-ref', takenAt: 'KEEP-OUT-taken', featured: true, credit: 'KEEP-OUT-credit', sourceUrl: 'https://x.test/KEEP-OUT-source' },
    { url: 'https://x.test/KEEP-OUT-undescribed.jpg', alt: '   ' },
    { url: 'https://x.test/KEEP-OUT-no-alt.jpg' },
    { url: 'javascript:KEEP-OUT', alt: 'A bad address' },
  ],
  poster: { url: 'https://x.test/KEEP-OUT-poster.jpg', alt: 'KEEP-OUT-poster-alt' },
  coveragePhotos: [{ url: 'https://x.test/KEEP-OUT-coverage.jpg', alt: 'KEEP-OUT-coverage-alt', credit: 'KEEP-OUT-photographer' }],
  videos: [{ provider: 'youtube', videoId: 'KEEP-OUT-video', title: 'KEEP-OUT-video-title' }],
  links: [{ label: 'KEEP-OUT-link-label', url: 'https://x.test/KEEP-OUT-link' }],
  privateNotes: 'KEEP-OUT-private-notes',
  import: { source: 'showbook', sourceId: 'KEEP-OUT-import', batchId: 'KEEP-OUT-batch' },
  status: 'attended', visibility: 'private',
  reactions: [{ userId: 'KEEP-OUT-reactor', type: '🔥' }], comments: [{ userId: 'KEEP-OUT-commenter', body: 'KEEP-OUT-comment' }],
  shares: 424242, displayName: 'KEEP-OUT-display-name', createdAt: 'KEEP-OUT-created', updatedAt: 'KEEP-OUT-updated', publishedAt: 'KEEP-OUT-published',
  somethingAddedLater: 'KEEP-OUT-future-field',
};

describe('what is shared of a night', () => {
  const page = s.sharedPage('stub-1', everything);

  it('is the rating, vibe scores, highlights, standout song, write-up and described photos', () => {
    expect(page).toEqual({
      stubId: 'stub-1',
      rating: 4,
      vibeRating: { energy: 5, crowd: 4, sound: 3, intimacy: 2 },
      highlights: ['The encore', 'A guest came out'],
      standoutSong: 'The Long One',
      writeUp: 'What a night.\nSecond paragraph.',
      photos: [{ url: 'https://x.test/one.jpg', thumbUrl: 'https://x.test/one-thumb.jpg', alt: 'The band under red lights', caption: 'Second song', width: 1200, height: 800 }],
    });
  });

  it('holds nothing else a show can hold', () => {
    const text = JSON.stringify(page);
    expect(text).not.toContain('KEEP-OUT');
    expect(text).not.toContain('KO');
    for (const number of ['987654', '424242', '12.3456', '65.4321']) expect(text).not.toContain(number);
    // Only the listed fields, whatever is added to a show later. Adding a field to this list
    // is a decision about privacy: change decision D1 in the spec first.
    expect(s.SHARED_FIELDS).toEqual(['stubId', 'rating', 'vibeRating', 'highlights', 'standoutSong', 'writeUp', 'photos', 'updatedAt']);
    expect(s.SHARED_PHOTO_FIELDS).toEqual(['url', 'thumbUrl', 'alt', 'caption', 'width', 'height']);
    for (const key of Object.keys(page)) expect(s.SHARED_FIELDS).toContain(key);
    for (const photo of page.photos) for (const key of Object.keys(photo)) expect(s.SHARED_PHOTO_FIELDS).toContain(key);
    for (const never of ['privateNotes', 'links', 'companions', 'companionLinks']) expect(s.SHARED_FIELDS).not.toContain(never);
  });

  it('shares a photo only when it has a description, and says how many are held back', () => {
    expect(s.sharedPhoto({ url: 'https://x.test/a.jpg', alt: 'A crowd' })).toEqual({ url: 'https://x.test/a.jpg', alt: 'A crowd' });
    expect(s.sharedPhoto({ url: 'https://x.test/a.jpg', alt: '' })).toBeNull();
    expect(s.sharedPhoto({ url: 'https://x.test/a.jpg' })).toBeNull();
    expect(s.sharedPhoto(null)).toBeNull();
    expect(s.photosHeldBack(everything)).toBe(2);
    expect(s.photosHeldBack({})).toBe(0);
  });

  it('is nearly empty for a show with nothing personal in it yet, as after accepting an invitation', () => {
    expect(s.sharedPage('stub-2', { userId: 'u', artistName: 'A Band', photos: [], highlights: [], companions: ['Ann'] })).toEqual({ stubId: 'stub-2' });
  });

  it('ignores values of the wrong kind', () => {
    expect(s.sharedPage('stub-3', { rating: 'five', vibeRating: 'great', highlights: 'encore', standoutSong: 7, narrative: 'text', photos: 'none' })).toEqual({ stubId: 'stub-3' });
    expect(s.sharedPage('stub-3', { rating: 99, vibeRating: { energy: -1, crowd: 'loud' } })).toEqual({ stubId: 'stub-3' });
  });
});

describe('whose place in a group a show is', () => {
  const group = { members: ['ann', 'ben'], stubOf: { ann: 'a1', ben: 'b1' } };

  it('is decided by the group, never by the show', () => {
    expect(s.isPlaceOf(group, 'ann', 'a1')).toBe(true);
    expect(s.isPlaceOf(group, 'ann', 'someone-elses')).toBe(false);
    expect(s.isPlaceOf(group, 'cat', 'c1')).toBe(false);
    expect(s.isPlaceOf({ members: ['ann'], stubOf: { cat: 'c1' } }, 'cat', 'c1')).toBe(false);
    expect(s.isPlaceOf(null, 'ann', 'a1')).toBe(false);
  });
});
