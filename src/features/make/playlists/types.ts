export type SourceKind = 'year' | 'artist' | 'venue' | 'shows' | 'songs';
export type SongOrder = 'played' | 'once' | 'most';

/** What the person chose to build a playlist from. */
export interface PlaylistChoice {
  kind: SourceKind;
  /** The year, the artist key or the venue name. Unused for picked shows and songs. */
  value: string;
  order: SongOrder;
  covers: boolean;
  /** Include intros and outros played from tape. */
  tape: boolean;
  /** Show ids (kind "shows") or song place keys (kind "songs"). */
  picks: ReadonlySet<string>;
}

/** A song in Apple Music's catalog. */
export interface AppleSong {
  appleId: string;
  name: string;
  artist: string;
  album: string;
  /** A 120px cover picture, or "". */
  art: string;
  /** A 30-second sample, or "". */
  preview: string;
  ms: number;
  year: string;
  url: string;
}

export interface PlaylistTrack {
  title: string;
  artist: string;
  /** The original artist when the song is a cover and one is known, else "". */
  cover: string;
  showId: string;
  /** How many times it was played across the shows the playlist was built from. */
  times?: number;
  /** Its Apple Music song id, once found. */
  appleId?: string;
  /** Lookup result for this session: a song, null for "looked and not found", absent for "not looked up". */
  apple?: AppleSong | null;
}

export interface PlaylistSource {
  kind: SourceKind;
  value: string;
  mode: SongOrder;
}

/** A playlist being worked on. */
export interface PlaylistDraft {
  /** Null until it has been saved. */
  id: string | null;
  name: string;
  description: string;
  source: PlaylistSource;
  tracks: PlaylistTrack[];
  /** The playlist's id in the person's Apple Music library, once created there. */
  appleLibraryId: string;
}

export interface SavedTrack {
  title: string;
  artist: string;
  cover: string;
  showId: string;
  appleId?: string;
}

/** A playlist as stored at users/{uid}/playlists/{id}. */
export interface SavedPlaylist {
  id: string;
  name: string;
  description: string;
  source: PlaylistSource;
  tracks: SavedTrack[];
  appleLibraryId: string;
  createdAt: Date;
  updatedAt: Date;
}
