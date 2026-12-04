import { describe, expect, it } from 'vitest';
import { handleFor, publicProfileOf } from './profiles';

describe('publicProfileOf', () => {
  it('keeps only what others may see', () => {
    const profile = publicProfileOf({
      displayName: 'Alice', handle: 'alice', avatar: 'https://x/a.jpg', bio: 'Hi', followers: ['b'], following: ['c'],
      location: { city: 'Richmond', state: 'VA', lat: 37.5, lng: -77.4, radiusMiles: 50 },
      socialLinks: { instagram: 'https://instagram.com/alice' },
      spotifyRefreshToken: 'secret',
    } as never);
    expect(profile).toEqual({ displayName: 'Alice', handle: 'alice', avatar: 'https://x/a.jpg', bio: 'Hi', followers: ['b'], following: ['c'] });
  });

  it('fills gaps and keeps within the limits', () => {
    const profile = publicProfileOf({ bio: 'x'.repeat(900), followers: ['a', 7, 'b'] as never });
    expect(profile.displayName).toBe('Music Fan');
    expect(profile.bio).toHaveLength(500);
    expect(profile.followers).toEqual(['a', 'b']);
    expect(profile.following).toEqual([]);
  });
});

describe('handleFor', () => {
  it('is made from the name, never from an email address', () => {
    expect(handleFor('Dylan Q. Fan', '1234')).toBe('dylanqfan1234');
    expect(handleFor('Beyoncé', '0001')).toBe('beyonce0001');
    expect(handleFor('', '4321')).toBe('fan4321');
    expect(handleFor(null, '4321')).toBe('fan4321');
    expect(handleFor('봄날', '4321')).toBe('fan4321');
  });
});
