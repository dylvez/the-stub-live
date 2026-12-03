import type { SetlistSet, SetlistSong, StubSetlist } from '@/types';

type RawSong = Partial<SetlistSong> | null | undefined;

function cleanSong(song: RawSong, inEncore: boolean): SetlistSong | null {
  const title = typeof song?.title === 'string' ? song.title.trim() : '';
  if (!song || !title) return null;
  return { ...song, title, encore: inEncore, isCover: !!song.isCover };
}

/**
 * Group an older flat song list into sets. A new set starts each time the `encore` flag
 * changes, so the order the songs were stored in is always kept.
 */
export function setsFromFlat(songs: readonly RawSong[] | null | undefined): SetlistSet[] {
  const sets: SetlistSet[] = [];
  let encoreNumber = 0;
  let current: SetlistSet | null = null;
  let currentIsEncore = false;

  for (const raw of songs ?? []) {
    const isEncore = !!raw?.encore;
    const song = cleanSong(raw, isEncore);
    if (!song) continue;
    if (!current || isEncore !== currentIsEncore) {
      if (isEncore) encoreNumber += 1;
      current = { encore: isEncore ? encoreNumber : 0, songs: [] };
      currentIsEncore = isEncore;
      sets.push(current);
    }
    current.songs.push(song);
  }
  return sets;
}

/**
 * Read any stored setlist as a list of sets. Handles the current `sets` form and the older
 * flat `songs` list. Songs without a title and sets without songs are dropped, and every
 * song's `encore` flag is made to agree with the set it is in.
 */
export function normalizeSetlist(setlist: StubSetlist | null | undefined): SetlistSet[] {
  if (!setlist) return [];

  if (Array.isArray(setlist.sets) && setlist.sets.length > 0) {
    const sets: SetlistSet[] = [];
    for (const raw of setlist.sets) {
      const encore = typeof raw?.encore === 'number' && raw.encore > 0 ? Math.floor(raw.encore) : 0;
      const songs = (raw?.songs ?? [])
        .map((s) => cleanSong(s, encore > 0))
        .filter((s): s is SetlistSong => s !== null);
      if (songs.length === 0) continue;
      const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : undefined;
      sets.push({ ...(name ? { name } : {}), encore, songs });
    }
    if (sets.length > 0) return sets;
  }

  return setsFromFlat(setlist.songs);
}

/** Every song in order, across sets. */
export function flatSongs(setlist: StubSetlist | null | undefined): SetlistSong[] {
  return normalizeSetlist(setlist).flatMap((set) => set.songs);
}

/** How many songs the setlist holds. */
export function songCount(setlist: StubSetlist | null | undefined): number {
  return normalizeSetlist(setlist).reduce((n, set) => n + set.songs.length, 0);
}

/** A heading for a set: its own name, "Encore", "Encore 2", or "Set 2" when there are several. */
export function setLabel(set: SetlistSet, index: number, sets: readonly SetlistSet[]): string {
  if (set.name) return set.name;
  if (set.encore && set.encore > 0) return set.encore === 1 ? 'Encore' : `Encore ${set.encore}`;
  const mainSets = sets.filter((s) => !s.encore);
  if (mainSets.length <= 1) return 'Set';
  return `Set ${mainSets.indexOf(set) + 1 || index + 1}`;
}
