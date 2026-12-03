// A show's setlist as a list of songs, each with the act that played it.

import type { StubRecord } from '@/types';
import { artistParts } from './artists';
import { normalizeSetlist } from './setlist';

export interface ShowSong {
  title: string;
  /** The act that played it. On a double bill, a set named for an act is that act's. */
  artist: string;
  /** The original artist when the song is a cover and one was recorded, else "". */
  cover: string;
  isCover: boolean;
  /** Played from tape (an intro or outro), not performed. */
  tape: boolean;
  showId: string;
  /** Where the song sits in its show: "showId:set:song". Stable while the setlist is not edited. */
  key: string;
  /** True when the show has more than one act on the bill. */
  multi: boolean;
}

export interface SongOptions {
  /** Keep covers. Default true. */
  covers?: boolean;
  /** Keep intros and outros played from tape. Default true. */
  tape?: boolean;
}

/** One key for a song by an act, however the title was typed. */
export function songKey(artist: string, title: string): string {
  return `${artist}|${title}`
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}|]+/gu, '');
}

/** The show's songs in the order played. */
export function showSongs(stub: Pick<StubRecord, 'id' | 'artistName' | 'setlist'>, options: SongOptions = {}): ShowSong[] {
  const { covers = true, tape = true } = options;
  // The setlist's own performer names win: they are how the songs are credited elsewhere.
  const named = (stub.setlist?.artist ?? '').split(' / ').map((act) => act.trim()).filter(Boolean);
  const acts = named.length > 0 ? named : artistParts(stub.artistName);
  const multi = acts.length > 1;
  const songs: ShowSong[] = [];
  normalizeSetlist(stub.setlist).forEach((set, setIndex) => {
    const artist = multi && set.name && acts.includes(set.name) ? set.name : acts[0] ?? stub.artistName;
    set.songs.forEach((song, songIndex) => {
      if (song.tape && !tape) return;
      if (song.isCover && !covers) return;
      songs.push({
        title: song.title,
        artist,
        cover: song.isCover ? (song.originalArtist ?? '').trim() : '',
        isCover: song.isCover,
        tape: !!song.tape,
        showId: stub.id,
        key: `${stub.id}:${setIndex}:${songIndex}`,
        multi,
      });
    });
  });
  return songs;
}
