import { describe, expect, it } from 'vitest';
import { artistKeys, artistLabel, artistParts, countArtists } from './artists';

describe('artistKeys', () => {
  it('gives one key for a single act', () => {
    expect(artistKeys('Cory Wong')).toEqual(['cory wong']);
  });

  it('splits double bills written three ways', () => {
    expect(artistKeys('Lamb of God / Mastodon')).toEqual(['lamb of god', 'mastodon']);
    expect(artistKeys('Samantha Fish w/ Jesse Dayton')).toEqual(['samantha fish', 'jesse dayton']);
    expect(artistKeys('Julian Lage, Marcus Miller, Vijay Iyer')).toEqual(['julian lage', 'marcus miller', 'vijay iyer']);
  });

  it('ignores "The" and trailing group words', () => {
    expect(artistKeys('The Armed')).toEqual(['armed']);
    expect(artistKeys('Julian Lage Trio')).toEqual(['julian lage']);
    expect(artistKeys('Branford Marsalis Quartet')).toEqual(['branford marsalis']);
    expect(artistKeys('Tedeschi Trucks Band')).toEqual(['tedeschi trucks']);
    expect(artistKeys('Bob Weir and Friends')).toEqual(['bob weir']);
    expect(artistKeys('Bob Weir & Friends')).toEqual(['bob weir']);
  });

  it('keeps group words that are not at the end', () => {
    expect(artistKeys('Band of Horses')).toEqual(['band of horses']);
  });

  it('drops a tour or programme title after a colon', () => {
    expect(artistKeys('Silkroad Ensemble: American Railroad')).toEqual(['silkroad ensemble']);
  });

  it('ignores case, punctuation and accents', () => {
    expect(artistKeys('BEAT')).toEqual(artistKeys('Beat'));
    expect(artistKeys("Guns N' Roses")).toEqual(['guns n roses']);
    expect(artistKeys('Beyoncé')).toEqual(artistKeys('Beyonce'));
    expect(artistKeys('Sigur Rós')).toEqual(['sigur ros']);
  });

  it('keeps ampersands and plus signs that are part of a name', () => {
    expect(artistKeys('Florence + the Machine')).toEqual(['florence + the machine']);
    expect(artistKeys('Rodrigo & Gabriela')).toEqual(['rodrigo & gabriela']);
  });

  it('keeps names that are not in the Latin alphabet', () => {
    expect(artistKeys('방탄소년단')).toEqual(['방탄소년단']);
  });

  it('drops single-character fragments and empty input', () => {
    expect(artistKeys('X / Y')).toEqual([]);
    expect(artistKeys('')).toEqual([]);
  });
});

describe('artistParts', () => {
  it('returns the acts as typed', () => {
    expect(artistParts('The Armed / Model/Actriz')).toEqual(['The Armed', 'Model', 'Actriz']);
    expect(artistParts(' Thundercat ')).toEqual(['Thundercat']);
  });
});

describe('artistLabel', () => {
  const names = ['Julian Lage Trio', 'DJ Pee .Wee, Julian Lage, Marcus Miller', 'The Armed'];

  it('uses the first way the name was typed, without the group word', () => {
    expect(artistLabel('julian lage', names)).toBe('Julian Lage');
    expect(artistLabel('armed', names)).toBe('The Armed');
    expect(artistLabel('marcus miller', names)).toBe('Marcus Miller');
  });

  it('falls back to the key', () => {
    expect(artistLabel('nobody', names)).toBe('nobody');
  });
});

describe('countArtists', () => {
  it('counts each act once per show, across double bills', () => {
    const counts = countArtists(['Julian Lage Trio', 'Julian Lage, Marcus Miller', 'Marcus Miller / Marcus Miller', 'BEAT']);
    expect(counts).toEqual([
      { key: 'julian lage', count: 2 },
      { key: 'marcus miller', count: 2 },
      { key: 'beat', count: 1 },
    ]);
  });
});
