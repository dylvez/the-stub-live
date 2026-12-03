import { describe, expect, it } from 'vitest';
import type { StubRecord } from '@/types';
import { showSongs, songKey } from './songs';

const song = (title: string, extra: Record<string, unknown> = {}) => ({ title, encore: false, isCover: false, ...extra });
const stub = (extra: Partial<StubRecord>): StubRecord => ({
  id: 's1', userId: 'u', artistName: 'Thundercat', venueName: 'The National', date: '', showDate: '2026-03-01',
  status: 'attended', visibility: 'private', createdAt: '', updatedAt: '', ...extra,
} as StubRecord);

describe('songKey', () => {
  it('ignores case, punctuation and accents', () => {
    expect(songKey('Beyoncé', "Crazy in Love!")).toBe(songKey('beyonce', 'crazy in love'));
  });
  it('keeps titles in other scripts apart', () => {
    expect(songKey('BTS', '봄날')).not.toBe(songKey('BTS', '불타오르네'));
  });
});

describe('showSongs', () => {
  const show = stub({
    setlist: { source: 'user', sets: [
      { songs: [song('Intro', { tape: true }), song('Them Changes'), song('Purple Rain', { isCover: true, originalArtist: 'Prince' })] },
      { encore: 1, songs: [song('Funny Thing'), song('Mystery', { isCover: true })] },
    ] },
  });

  it('lists every song in the order played, with a place key', () => {
    expect(showSongs(show).map((s) => [s.title, s.key])).toEqual([
      ['Intro', 's1:0:0'], ['Them Changes', 's1:0:1'], ['Purple Rain', 's1:0:2'], ['Funny Thing', 's1:1:0'], ['Mystery', 's1:1:1'],
    ]);
  });

  it('names the original artist of a cover when one was recorded', () => {
    const songs = showSongs(show);
    expect(songs[2]).toMatchObject({ isCover: true, cover: 'Prince' });
    expect(songs[4]).toMatchObject({ isCover: true, cover: '' });
    expect(songs[1]).toMatchObject({ isCover: false, cover: '' });
  });

  it('can leave out covers and tape intros, keeping each song\'s place key', () => {
    expect(showSongs(show, { covers: false, tape: false }).map((s) => s.key)).toEqual(['s1:0:1', 's1:1:0']);
  });

  it('gives a set named for an act on a double bill to that act', () => {
    const bill = stub({
      artistName: 'Fonville + Fribush / Charlie Hunter',
      setlist: { source: 'user', sets: [{ name: 'Charlie Hunter', songs: [song('A')] }, { name: 'Fonville + Fribush', songs: [song('B')] }, { songs: [song('C')] }] },
    });
    expect(showSongs(bill).map((s) => [s.title, s.artist, s.multi])).toEqual([
      ['A', 'Charlie Hunter', true], ['B', 'Fonville + Fribush', true], ['C', 'Fonville + Fribush', true],
    ]);
  });

  it('credits songs to the performer the setlist names, when it names one', () => {
    const gizz = stub({ artistName: 'King Gizzard', setlist: { source: 'setlistfm', artist: 'King Gizzard & the Lizard Wizard', sets: [{ songs: [song('Rattlesnake')] }] } });
    expect(showSongs(gizz)[0]).toMatchObject({ artist: 'King Gizzard & the Lizard Wizard', multi: false });
  });

  it('splits the setlist\'s performers only on " / ", so a name with a slash stays whole', () => {
    const bill = stub({
      artistName: 'Gojira/Mastodon',
      setlist: { source: 'setlistfm', artist: 'Gojira / Mastodon', sets: [{ name: 'Gojira', songs: [song('A')] }, { name: 'Mastodon', songs: [song('B')] }] },
    });
    expect(showSongs(bill).map((s) => [s.artist, s.multi])).toEqual([['Gojira', true], ['Mastodon', true]]);
    const quartet = stub({ artistName: 'Redman, Mehldau, McBride, Blade', setlist: { source: 'setlistfm', artist: 'Redman/Mehldau//McBride/Blade', sets: [{ songs: [song('A')] }] } });
    expect(showSongs(quartet)[0]).toMatchObject({ artist: 'Redman/Mehldau//McBride/Blade', multi: false });
  });

  it('reads an old flat song list, and copes with no setlist', () => {
    expect(showSongs(stub({ setlist: { source: 'user', songs: [song('A'), song('B', { encore: true })] } })).map((s) => s.key)).toEqual(['s1:0:0', 's1:1:0']);
    expect(showSongs(stub({}))).toEqual([]);
  });
});
