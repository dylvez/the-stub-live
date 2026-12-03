import { describe, expect, it } from 'vitest';
import { flatSongs, songCount } from '../../src/features/journal/lib/setlist.ts';
import {
  findHandMadeMatches, planFill, planSetlistArtist, mapSetlist, mapShow, mapShows, readCityCoords, sourceFingerprint, stubIdFor, type MapOptions,
  type ShowbookShow,
} from './showbook.ts';

const now = new Date('2026-12-03T15:00:00Z');
const options: MapOptions = {
  uid: 'uid-1',
  ownerName: 'Dylan',
  cityCoords: new Map([['Richmond,VA', [37.5407, -77.436]], ['London,UK', [51.5072, -0.1276]]]),
  now,
};

const show = (extra: Partial<ShowbookShow> = {}): ShowbookShow => ({
  id: 'cory-wong-2023-02-21',
  artist: 'Cory Wong',
  genre: 'Funk',
  date: '2023-02-21',
  venue: 'The National',
  city: 'Richmond',
  state: 'VA',
  attendees: ['Dylan', 'Jordan', 'Friends'],
  setlist: null,
  setlistUrl: null,
  playlists: {},
  media: [],
  links: [],
  notes: '',
  ...extra,
});

describe('mapShow', () => {
  it('maps the basic facts', () => {
    const stub = mapShow(show(), undefined, options);
    expect(stub).toMatchObject({
      id: 'imp-showbook-cory-wong-2023-02-21',
      userId: 'uid-1',
      artistName: 'Cory Wong',
      venueName: 'The National',
      showDate: '2023-02-21',
      genre: 'Funk',
      city: 'Richmond',
      state: 'VA',
      country: 'US',
      geo: { lat: 37.5407, lng: -77.436 },
      status: 'attended',
      visibility: 'private',
      photos: [],
      photoCount: 0,
      highlights: [],
      reactions: [],
      comments: [],
      shares: 0,
      import: { source: 'showbook', sourceId: 'cory-wong-2023-02-21', batchId: 'showbook', confidence: 'exact' },
      createdAt: now,
      updatedAt: now,
    });
  });

  it('stores the date at noon UTC on the show day', () => {
    expect(mapShow(show(), undefined, options).date.toISOString()).toBe('2023-02-21T12:00:00.000Z');
  });

  it('never gives an imported stub a rating, vibe or story', () => {
    const stub = mapShow(show({ notes: 'Great night' }), undefined, options);
    expect(stub).not.toHaveProperty('rating');
    expect(stub).not.toHaveProperty('vibeRating');
    expect(stub).not.toHaveProperty('narrative');
  });

  it('leaves the owner out of companions, whatever the capitalisation', () => {
    expect(mapShow(show(), undefined, options).companions).toEqual(['Jordan', 'Friends']);
    expect(mapShow(show({ attendees: ['dylan', 'Jamie', 'Jamie', ' '] }), undefined, options).companions).toEqual(['Jamie']);
    expect(mapShow(show({ attendees: ['Dylan'] }), undefined, options).companions).toEqual([]);
  });

  it('keeps the venue exactly as typed', () => {
    expect(mapShow(show({ venue: 'America Gardens Theatre, EPCOT' }), undefined, options).venueName).toBe('America Gardens Theatre, EPCOT');
  });

  it('puts notes in privateNotes, and omits the field when empty', () => {
    expect(mapShow(show({ notes: ' Guest: Jon Spencer. ' }), undefined, options).privateNotes).toBe('Guest: Jon Spencer.');
    expect(mapShow(show(), undefined, options)).not.toHaveProperty('privateNotes');
  });

  it('writes sortIndex only when it is given one', () => {
    expect(mapShow(show(), undefined, options)).not.toHaveProperty('sortIndex');
    expect(mapShow(show(), 0, options).sortIndex).toBe(0);
  });

  it('treats Showbook\'s "UK" state as a country', () => {
    const stub = mapShow(show({ city: 'London', state: 'UK' }), undefined, options);
    expect(stub.country).toBe('GB');
    expect(stub).not.toHaveProperty('state');
    expect(stub.geo).toEqual({ lat: 51.5072, lng: -0.1276 });
  });

  it('leaves geo out when the city has no coordinates', () => {
    expect(mapShow(show({ city: 'Nowhere', state: 'ZZ' }), undefined, options)).not.toHaveProperty('geo');
  });

  it('has no undefined values anywhere, because Firestore refuses them', () => {
    const full = mapShow(show({
      setlist: { source: 'setlist.fm', id: 'abc', url: 'https://www.setlist.fm/x', sets: [{ name: '', encore: 0, songs: [{ name: 'A', cover: null, info: null, tape: false }] }] },
      media: [{ type: 'video', provider: 'youtube', videoId: 'v1', title: 'Clip' }],
      links: [{ label: 'Review', url: 'https://example.test/review' }],
    }), 2, options);
    const hasUndefined = (value: unknown): boolean => {
      if (value === undefined) return true;
      if (value instanceof Date || value === null || typeof value !== 'object') return false;
      return Object.values(value as object).some(hasUndefined);
    };
    expect(hasUndefined(full)).toBe(false);
    expect(hasUndefined(mapShow(show(), undefined, options))).toBe(false);
  });

  it('refuses shows it cannot import', () => {
    expect(() => mapShow(show({ id: '' }), undefined, options)).toThrow(/no id/);
    expect(() => mapShow(show({ id: 'a/b' }), undefined, options)).toThrow(/document id/);
    expect(() => mapShow(show({ artist: '  ' }), undefined, options)).toThrow(/no artist/);
    expect(() => mapShow(show({ date: '2/21/2023' }), undefined, options)).toThrow(/YYYY-MM-DD/);
    expect(() => mapShow(show({ date: '2023-02-30' }), undefined, options)).toThrow(/YYYY-MM-DD/);
    expect(() => mapShow(show({ notes: 'x'.repeat(5001) }), undefined, options)).toThrow(/5000/);
    const manyLinks = Array.from({ length: 21 }, (_, i) => ({ label: `L${i}`, url: `https://example.test/${i}` }));
    expect(() => mapShow(show({ links: manyLinks }), undefined, options)).toThrow(/limit is 20/);
  });
});

describe('the performer named by the setlist', () => {
  const sets = [{ name: '', encore: 0, songs: [{ name: 'Rattlesnake', cover: null, info: null, tape: false }] }];
  const source = { artist: 'King Gizzard & the Lizard Wizard', source: 'setlist.fm', id: 'sfm9', sets };

  it('is kept when it differs from the show\'s artist, and left out when it is the same', () => {
    expect(mapSetlist(source, 'King Gizzard')?.artist).toBe('King Gizzard & the Lizard Wizard');
    expect(mapSetlist(source, 'King Gizzard & the Lizard Wizard')).not.toHaveProperty('artist');
    expect(mapSetlist({ source: 'setlist.fm', sets }, 'King Gizzard')).not.toHaveProperty('artist');
    expect(mapShow(show({ artist: 'King Gizzard', setlist: source }), undefined, options).setlist?.artist).toBe('King Gizzard & the Lizard Wizard');
  });

  describe('added to a stub imported earlier', () => {
    const mapped = mapShow(show({ artist: 'King Gizzard', setlist: source }), undefined, options);
    const imported = (): Record<string, unknown> => {
      const copy = JSON.parse(JSON.stringify(mapped)) as { setlist: Record<string, unknown> };
      delete copy.setlist.artist;
      return copy as Record<string, unknown>;
    };

    it('when the stub still holds the imported setlist', () => {
      expect(planSetlistArtist(imported(), mapped)).toBe('King Gizzard & the Lizard Wizard');
    });

    it('by its songs, when there is no setlist.fm id to go by', () => {
      const stub = imported() as { setlist: Record<string, unknown> };
      delete stub.setlist.setlistfmId;
      expect(planSetlistArtist(stub, mapped)).toBe('King Gizzard & the Lizard Wizard');
    });

    it('not when the stub already has a name, has no setlist, or has a different setlist', () => {
      expect(planSetlistArtist({ ...imported(), setlist: { ...mapped.setlist, artist: 'Mine' } }, mapped)).toBeNull();
      expect(planSetlistArtist({ ...imported(), setlist: undefined }, mapped)).toBeNull();
      const other = { source: 'user', sets: [{ songs: [{ title: 'Something else', encore: false, isCover: false }] }] };
      expect(planSetlistArtist({ ...imported(), setlist: other }, mapped)).toBeNull();
    });

    it('not when Showbook has no different name to give', () => {
      const plain = mapShow(show({ artist: 'King Gizzard', setlist: { source: 'setlist.fm', id: 'sfm9', sets } }), undefined, options);
      expect(planSetlistArtist(imported(), plain)).toBeNull();
    });
  });
});

describe('mapSetlist', () => {
  const sets = [
    { name: 'Set 1:', encore: 0, songs: [{ name: 'Lunchtime', cover: null, info: null, tape: false }, { name: 'Intro', cover: null, info: 'from tape', tape: true }] },
    { name: 'Encore', encore: 1, songs: [{ name: 'Purple Rain', cover: 'Prince', info: 'with guest', tape: false }] },
    { name: 'Encore 2', encore: 2, songs: [{ name: 'Closer', cover: null, info: null, tape: false }] },
    { name: '', encore: 0, songs: [] },
  ];

  it('maps sets, encores, covers, notes and tape', () => {
    const setlist = mapSetlist({ source: 'setlist.fm', id: 'sfm1', url: 'https://www.setlist.fm/x', sets });
    expect(setlist).toEqual({
      source: 'setlistfm',
      setlistfmId: 'sfm1',
      url: 'https://www.setlist.fm/x',
      sets: [
        { name: 'Set 1', encore: 0, songs: [
          { title: 'Lunchtime', encore: false, isCover: false },
          { title: 'Intro', encore: false, isCover: false, notes: 'from tape', tape: true },
        ] },
        { encore: 1, songs: [{ title: 'Purple Rain', encore: true, isCover: true, originalArtist: 'Prince', notes: 'with guest' }] },
        { encore: 2, songs: [{ title: 'Closer', encore: true, isCover: false }] },
      ],
      songs: [
        { title: 'Lunchtime', encore: false, isCover: false },
        { title: 'Intro', encore: false, isCover: false, notes: 'from tape', tape: true },
        { title: 'Purple Rain', encore: true, isCover: true, originalArtist: 'Prince', notes: 'with guest' },
        { title: 'Closer', encore: true, isCover: false },
      ],
    });
  });

  it('returns nothing for a missing or empty setlist', () => {
    expect(mapSetlist(null)).toBeUndefined();
    expect(mapSetlist({ source: 'setlist.fm', sets: [] })).toBeUndefined();
    expect(mapSetlist({ source: 'setlist.fm', sets: [{ songs: [{ name: '  ' }] }] })).toBeUndefined();
  });

  it('accepts an older setlist stored as a plain list of song names', () => {
    expect(mapSetlist(['A', 'B'])).toEqual({
      source: 'user',
      sets: [{ encore: 0, songs: [{ title: 'A', encore: false, isCover: false }, { title: 'B', encore: false, isCover: false }] }],
      songs: [{ title: 'A', encore: false, isCover: false }, { title: 'B', encore: false, isCover: false }],
    });
  });
});

describe('an imported setlist read by old and new code', () => {
  const setlist = mapSetlist({ source: 'setlist.fm', sets: [
    { name: '', encore: 0, songs: [{ name: 'A' }, { name: 'B' }] },
    { name: 'Encore', encore: 1, songs: [{ name: 'C' }] },
  ] });

  it('gives the build that is live today a flat list with encore flags', () => {
    expect(setlist?.songs?.map((s) => [s.title, s.encore])).toEqual([['A', false], ['B', false], ['C', true]]);
  });

  it('gives new code the same songs through normalizeSetlist', () => {
    expect(flatSongs(setlist).map((s) => s.title)).toEqual(['A', 'B', 'C']);
    expect(songCount(setlist)).toBe(3);
  });
});

describe('links and videos', () => {
  it('keeps links, adds a songless setlist.fm page and playlists, and drops duplicates and bad addresses', () => {
    const stub = mapShow(show({
      links: [{ label: 'JamBase listing', url: 'https://www.jambase.com/x' }, { label: '', url: 'https://example.test/a' }, { label: 'Bad', url: 'javascript:alert(1)' }, { label: 'Again', url: 'https://www.jambase.com/x' }],
      setlistUrl: 'https://www.setlist.fm/setlist/x.html',
      playlists: { spotify: 'https://open.spotify.com/playlist/1', appleMusic: null },
    }), undefined, options);
    expect(stub.links).toEqual([
      { label: 'JamBase listing', url: 'https://www.jambase.com/x' },
      { label: 'Link', url: 'https://example.test/a' },
      { label: 'setlist.fm', url: 'https://www.setlist.fm/setlist/x.html' },
      { label: 'Spotify playlist', url: 'https://open.spotify.com/playlist/1' },
    ]);
  });

  it('does not repeat the setlist.fm page as a link when the songs were imported', () => {
    const stub = mapShow(show({
      setlist: { source: 'setlist.fm', url: 'https://www.setlist.fm/x', sets: [{ encore: 0, songs: [{ name: 'A' }] }] },
      setlistUrl: 'https://www.setlist.fm/x',
    }), undefined, options);
    expect(stub).not.toHaveProperty('links');
    expect(stub.setlist?.url).toBe('https://www.setlist.fm/x');
  });

  it('imports YouTube videos and nothing else from media', () => {
    const stub = mapShow(show({
      media: [
        { type: 'video', provider: 'youtube', videoId: '4mgU1Nww3-k', title: 'Live clip', channel: 'guitarcht', publishedAt: '2026-02-21' },
        { type: 'image' },
        { type: 'video', provider: 'vimeo', videoId: 'x' },
        { type: 'video', provider: 'youtube', videoId: '' },
      ],
    }), undefined, options);
    expect(stub.videos).toEqual([{ provider: 'youtube', videoId: '4mgU1Nww3-k', title: 'Live clip', channel: 'guitarcht', publishedAt: '2026-02-21' }]);
    expect(stub.photos).toEqual([]);
  });
});

describe('mapShows', () => {
  it('numbers shows that share a day, in file order, and leaves single shows alone', () => {
    const { stubs, problems } = mapShows([
      show({ id: 'a', date: '2023-08-04' }),
      show({ id: 'solo', date: '2023-02-21' }),
      show({ id: 'b', date: '2023-08-04' }),
      show({ id: 'c', date: '2023-08-04' }),
    ], options);
    expect(problems).toEqual([]);
    expect(stubs.map((s) => [s.import?.sourceId, s.sortIndex])).toEqual([['a', 0], ['solo', undefined], ['b', 1], ['c', 2]]);
  });

  it('reports shows it could not import and carries on', () => {
    const { stubs, problems } = mapShows([show({ id: 'ok' }), show({ id: 'bad', date: 'soon' }), show({ id: 'ok' })], options);
    expect(stubs.map((s) => s.id)).toEqual(['imp-showbook-ok']);
    expect(problems).toEqual([
      { showId: 'bad', problem: expect.stringContaining('YYYY-MM-DD') },
      { showId: 'ok', problem: 'appears twice in the catalog' },
    ]);
  });
});

describe('stubIdFor', () => {
  it('is the same every time for the same show', () => {
    expect(stubIdFor('bts-2026-08-10')).toBe('imp-showbook-bts-2026-08-10');
  });
});

describe('readCityCoords', () => {
  it('reads coordinate pairs and ignores everything else', () => {
    const js = `const CITY = {  // lat, lon
      "Richmond,VA": [37.5407, -77.4360], "Newport,RI": [41.4901,-71.3128],
    }; const EXTRA_CITY = { "London,UK": [51.5072, -0.1276] }; const x = { "not a city": [1, 2], "Bad,ZZ": [999, 0] };`;
    expect(Array.from(readCityCoords(js))).toEqual([
      ['Richmond,VA', [37.5407, -77.436]],
      ['Newport,RI', [41.4901, -71.3128]],
      ['London,UK', [51.5072, -0.1276]],
    ]);
  });
});

describe('sourceFingerprint', () => {
  const base = mapShow(show({ notes: 'n' }), undefined, options) as unknown as Record<string, unknown>;

  it('is unchanged by things the owner adds in the app, and by key order', () => {
    const edited = { rating: 5, narrative: { body: 'x' }, updatedAt: new Date(), ...base, geo: { lng: -77.436, lat: 37.5407 } };
    expect(sourceFingerprint(edited)).toBe(sourceFingerprint(base));
  });

  it('changes when something that came from Showbook changes', () => {
    expect(sourceFingerprint({ ...base, venueName: 'Altria Theater' })).not.toBe(sourceFingerprint(base));
    expect(sourceFingerprint({ ...base, privateNotes: 'different' })).not.toBe(sourceFingerprint(base));
  });
});

describe('findHandMadeMatches', () => {
  const imported = [
    mapShow(show({ id: 'fred', artist: 'Fred Hersch / esperanza spalding', date: '2023-02-03' }), undefined, options),
    mapShow(show({ id: 'redman', artist: 'Joshua Redman: 3x3', date: '2023-02-15' }), undefined, options),
    mapShow(show({ id: 'wong', artist: 'Cory Wong', date: '2023-02-21' }), undefined, options),
    mapShow(show({ id: 'wong-again', artist: 'Cory Wong', date: '2025-06-01' }), undefined, options),
  ];
  const at = (y: number, m: number, d: number, h = 20): { toDate: () => Date } => ({ toDate: () => new Date(y, m - 1, d, h) });

  it('matches a hand-made stub with an act in common on the same day', () => {
    const matches = findHandMadeMatches(imported, [
      { id: 'stub-1', artistName: 'Fred Hersch', date: at(2023, 2, 3) },
      { id: 'stub-2', artistName: 'Joshua Redman', date: at(2023, 2, 15) },
      { id: 'stub-3', artistName: 'The Cory Wong Band', showDate: '2023-02-21' },
    ]);
    expect(Array.from(matches)).toEqual([
      ['imp-showbook-fred', 'stub-1'],
      ['imp-showbook-redman', 'stub-2'],
      ['imp-showbook-wong', 'stub-3'],
    ]);
  });

  it('matches when one artist name contains the other', () => {
    const joined = [
      mapShow(show({ id: 'fred2', artist: 'Fred Hersch & esperanza spalding', date: '2023-02-03' }), undefined, options),
      mapShow(show({ id: 'redman2', artist: 'Joshua Redman 3x3', date: '2023-02-15' }), undefined, options),
    ];
    const matches = findHandMadeMatches(joined, [
      { id: 'stub-1', artistName: 'Fred Hersch', date: at(2023, 2, 3) },
      { id: 'stub-2', artistName: 'Joshua Redman', date: at(2023, 2, 15) },
    ]);
    expect(Array.from(matches)).toEqual([['imp-showbook-fred2', 'stub-1'], ['imp-showbook-redman2', 'stub-2']]);
  });

  it('allows the day either side, and no further', () => {
    expect(findHandMadeMatches(imported, [{ id: 's', artistName: 'Cory Wong', date: at(2023, 2, 22, 1) }]).get('imp-showbook-wong')).toBe('s');
    expect(findHandMadeMatches(imported, [{ id: 's', artistName: 'Cory Wong', showDate: '2023-02-23' }]).size).toBe(0);
  });

  it('does not match a different artist on the same night, or the same artist another year', () => {
    expect(findHandMadeMatches(imported, [{ id: 's', artistName: 'Vulfpeck', showDate: '2023-02-21' }]).size).toBe(0);
    expect(findHandMadeMatches(imported, [{ id: 's', artistName: 'Cory Wong', showDate: '2024-02-21' }]).size).toBe(0);
  });

  it('ignores stubs that came from an import, and stubs with no date or artist', () => {
    const matches = findHandMadeMatches(imported, [
      { id: 'imp-showbook-wong', artistName: 'Cory Wong', showDate: '2023-02-21', import: { source: 'showbook' } },
      { id: 'no-date', artistName: 'Cory Wong' },
      { id: 'no-artist', showDate: '2023-02-21' },
    ]);
    expect(matches.size).toBe(0);
  });
});

describe('planFill', () => {
  const mapped = mapShow(show({
    id: 'cory-wong-2023-02-21',
    notes: 'Imported note',
    links: [{ label: 'Review', url: 'https://example.test/review' }],
    setlist: { source: 'setlist.fm', id: 'sfm', sets: [{ encore: 0, songs: [{ name: 'A' }] }] },
    media: [{ type: 'video', provider: 'youtube', videoId: 'v1', title: 'Clip' }],
  }), 1, options);

  const handMade = {
    id: 'stub-1774868379704-2vi80w',
    userId: 'uid-1',
    artistName: 'Cory Wong',
    venueName: 'The National',
    date: { toDate: () => new Date(2023, 1, 21, 20) },
    rating: 5,
    vibeRating: { energy: 5, crowd: 4, sound: 5, intimacy: 3 },
    highlights: ['Great sound'],
    narrative: { body: 'My own words.' },
    photos: [{ url: 'https://example.test/p.jpg' }],
    companions: [],
    visibility: 'private',
    status: 'attended',
  };

  it('keeps who came, private notes and links off a stub other people can see', () => {
    for (const visibility of ['public', 'friends', undefined]) {
      const plan = planFill({ ...handMade, visibility }, mapped, now);
      expect(plan.filled, String(visibility)).toEqual(['genre', 'city', 'state', 'country', 'geo', 'sortIndex', 'setlist', 'videos']);
      expect(plan.patch).not.toHaveProperty('companions');
      expect(plan.patch).not.toHaveProperty('privateNotes');
      expect(plan.patch).not.toHaveProperty('links');
    }
  });

  it('adds what the stub lacks, the show date and the link back', () => {
    const plan = planFill(handMade, mapped, now);
    expect(plan.filled).toEqual(['genre', 'city', 'state', 'country', 'geo', 'sortIndex', 'companions', 'setlist', 'videos', 'links', 'privateNotes']);
    expect(plan.kept).toEqual([]);
    expect(plan.patch).toMatchObject({
      genre: 'Funk',
      city: 'Richmond',
      state: 'VA',
      country: 'US',
      companions: ['Jordan', 'Friends'],
      privateNotes: 'Imported note',
      showDate: '2023-02-21',
      updatedAt: now,
      import: { source: 'showbook', sourceId: 'cory-wong-2023-02-21', batchId: 'showbook', confidence: 'exact', linkedOnly: true },
    });
  });

  it('never writes anything the owner made', () => {
    const { patch } = planFill(handMade, mapped, now);
    for (const field of ['id', 'userId', 'artistName', 'venueName', 'date', 'rating', 'vibeRating', 'highlights', 'narrative', 'photos', 'photoCount', 'visibility', 'status', 'reactions', 'comments', 'shares', 'createdAt', 'publishedAt']) {
      expect(patch, field).not.toHaveProperty(field);
    }
  });

  it('keeps values the stub already has, including its own setlist and companions', () => {
    const own = { ...handMade, genre: 'Jazz', companions: ['Jamie'], setlist: { source: 'user', songs: [{ title: 'Mine', encore: false, isCover: false }] }, privateNotes: 'Mine' };
    const plan = planFill(own, mapped, now);
    expect(plan.kept).toEqual(['genre', 'companions', 'setlist', 'privateNotes']);
    expect(plan.patch).not.toHaveProperty('genre');
    expect(plan.patch).not.toHaveProperty('companions');
    expect(plan.patch).not.toHaveProperty('setlist');
    expect(plan.patch).not.toHaveProperty('privateNotes');
    expect(plan.filled).toContain('city');
  });

  it('adds nothing Showbook does not have', () => {
    const bare = mapShow(show({ attendees: ['Dylan'], genre: '' }), undefined, options);
    const plan = planFill(handMade, bare, now);
    expect(plan.filled).toEqual(['city', 'state', 'country', 'geo']);
    expect(plan.patch).not.toHaveProperty('companions');
    expect(plan.patch).not.toHaveProperty('sortIndex');
  });

  it('reports name differences without changing them', () => {
    const plan = planFill({ ...handMade, artistName: 'Fred Hersch', venueName: 'Modlin Center for the Arts' },
      mapShow(show({ artist: 'Fred Hersch & Esperanza Spalding', venue: 'Modlin Center' }), undefined, options), now);
    expect(plan.mismatches).toEqual([
      'artist: yours "Fred Hersch", Showbook "Fred Hersch & Esperanza Spalding"',
      'venue: yours "Modlin Center for the Arts", Showbook "Modlin Center"',
    ]);
    expect(plan.patch).not.toHaveProperty('artistName');
    expect(plan.patch).not.toHaveProperty('venueName');
    expect(planFill(handMade, mapped, now).mismatches).toEqual([]);
  });

  it('leaves showDate alone when it is already right', () => {
    expect(planFill({ ...handMade, showDate: '2023-02-21' }, mapped, now).patch).not.toHaveProperty('showDate');
  });
});
