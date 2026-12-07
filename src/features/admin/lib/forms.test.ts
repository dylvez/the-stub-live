import { describe, expect, it } from 'vitest';
import { kindWords, lines, parsePosition, statusMeaning } from './forms';

describe('a typed position', () => {
  it('reads what Google Maps copies', () => {
    expect(parsePosition('37.56174, -77.4693')).toEqual({ lat: 37.56174, lng: -77.4693 });
    expect(parsePosition('(37.5, -77.4)')).toEqual({ lat: 37.5, lng: -77.4 });
    expect(parsePosition('37.5 -77.4')).toEqual({ lat: 37.5, lng: -77.4 });
  });

  it('refuses anything that is not two numbers on the map', () => {
    for (const bad of ['', '37.5', 'Richmond', '95, 10', '37.5, -200', '37.5, -77.4, 3']) expect(parsePosition(bad)).toBeNull();
  });
});

describe('small helpers', () => {
  it('splits a text box into lines without empties or repeats', () => {
    expect(lines(' https://a.test/ \n\nhttps://b.test/\nhttps://a.test/')).toEqual(['https://a.test/', 'https://b.test/']);
  });

  it('says in words how a source is read', () => {
    expect(kindWords('jsonld-list')).toMatch(/one page/i);
    expect(kindWords('something-new')).toBe('Not known');
  });

  it('says a live source in a draft region is not in the app yet', () => {
    expect(statusMeaning('live', true)).toMatch(/in the app\.$/);
    expect(statusMeaning('live', false)).toMatch(/when this region goes live/);
    expect(statusMeaning('trial', true)).toMatch(/only admins/i);
    expect(statusMeaning('paused', true)).toMatch(/not being read/i);
  });
});
