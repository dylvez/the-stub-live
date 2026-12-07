import type { Timestamp } from 'firebase/firestore';

export type StubVisibility = 'public' | 'friends' | 'private';
export type StubStatus = 'going' | 'attended';
export type ReactionType = '🔥' | '🎶' | '💀' | '🤘' | '❤️' | '😭';
export type SetlistSource = 'setlistfm' | 'user' | 'ai_assisted';
export type StubImportSource = 'showbook' | 'paste' | 'csv';
export type StubImportConfidence = 'exact' | 'likely' | 'unmatched';

export interface VibeRating {
  energy: number;
  crowd: number;
  sound: number;
  intimacy: number;
}

export interface SetlistSong {
  title: string;
  encore: boolean;
  notes?: string;
  isCover: boolean;
  originalArtist?: string;
  /** Intro or outro played from tape, not performed. Left out of playlists. */
  tape?: boolean;
  // Genius enrichment (populated async after Stub save)
  geniusId?: number;
  geniusSongDescription?: string;
  geniusUrl?: string;
}

export interface SetlistSet {
  name?: string;
  /** 0 or absent = main set, 1 = first encore, 2 = second encore. */
  encore?: number;
  songs: SetlistSong[];
}

/**
 * A stored setlist. New writes use `sets`; older stubs have a flat `songs` list.
 * Always read through `normalizeSetlist()` / `flatSongs()` in features/journal/lib/setlist.
 */
export interface StubSetlist {
  sets?: SetlistSet[];
  songs?: SetlistSong[];
  /**
   * Who played, as the setlist's source names them, when that is not how the stub names them
   * ("King Gizzard & the Lizard Wizard" on a stub that says "King Gizzard"). Acts sharing a
   * bill are separated by " / ". Used to credit songs in playlists.
   */
  artist?: string;
  source: SetlistSource;
  setlistfmId?: string;
  url?: string;
}

export interface StubNarrative {
  body: string;
  aiPromptResponses?: {
    prompt: string;
    response: string;
  }[];
}

export interface StubPhoto {
  url: string;
  storageRef?: string;
  caption?: string;
  timestamp?: Timestamp;
  thumbUrl?: string;
  thumbRef?: string;
  /** Description for screen readers. Required before a stub can be made public. */
  alt?: string;
  /** "YYYY-MM-DDTHH:mm", wall-clock time at the venue. */
  takenAt?: string;
  width?: number;
  height?: number;
  /** Preferred for cards, the home slideshow and Wrapped. */
  featured?: boolean;
  /** For a picture someone else took: who, and where it was found. Always shown with it. */
  credit?: string;
  sourceUrl?: string;
  sourceName?: string;
}

/**
 * A show's poster, or a picture standing in for one: somebody else's artwork, kept with where
 * it came from. It is the card's picture unless the owner chose one of their own photos.
 */
export interface StubPoster {
  url: string;
  storageRef?: string;
  thumbUrl?: string;
  thumbRef?: string;
  alt?: string;
  width?: number;
  height?: number;
  /** "show poster", "tour poster", "event art" or "artist photo". */
  kind?: string;
  sourceUrl?: string;
  sourceName?: string;
  note?: string;
}

export interface StubVideo {
  provider: 'youtube';
  videoId: string;
  title: string;
  channel?: string;
  publishedAt?: string;
}

export interface StubLink {
  label: string;
  url: string;
}

export interface StubImport {
  source: StubImportSource;
  /** The Showbook show id, or the row number in a pasted list or sheet. */
  sourceId?: string;
  batchId: string;
  confidence: StubImportConfidence;
  /**
   * True when the stub was made by hand before the import, which only linked it to its source
   * and filled in what was missing. Undoing the batch must never delete such a stub.
   */
  linkedOnly?: boolean;
}

/**
 * A name in `companions` that has been invited or linked to a real person. Matched to the typed
 * name by `name`. Written by the invitation functions, never by the form.
 * See docs/superpowers/specs/2026-12-06-linked-companions-design.md, section 4.
 */
export interface CompanionLink {
  /** Exactly as it appears in `companions`. */
  name: string;
  /** The person, once they have accepted. */
  uid?: string;
  /** The invitation this stub's owner sent for this name. Kept after it is accepted. */
  inviteId?: string;
  linkedAt?: Timestamp;
}

export interface StubReaction {
  userId: string;
  type: ReactionType;
  timestamp: Timestamp;
}

export interface StubComment {
  userId: string;
  body: string;
  timestamp: Timestamp;
}

/**
 * A stub as it is stored in Firestore (`stubs/{id}`): flat artist and venue names.
 * Every field added for the Showbook archive is optional, so older stubs stay valid.
 * See docs/superpowers/specs/2026-12-03-showbook-archive-design.md, section 1.
 */
export interface StubRecord {
  id: string;
  userId: string;
  eventId?: string;
  artistIds?: string[];
  artistName: string;
  venueId?: string;
  venueName: string;
  artistImage?: string;
  /** Kept for existing queries. Readers should prefer `showDate` (see lib/dates). */
  date: Timestamp | string;
  /** "YYYY-MM-DD", the date at the venue. Canonical for the archive. */
  showDate?: string;
  /** Running order for shows on the same day (festival sets). */
  sortIndex?: number;
  genre?: string;
  city?: string;
  state?: string;
  /** ISO 3166-1 alpha-2. Absent means "US". */
  country?: string;
  /** City centre, set when the stub is created or imported. */
  geo?: { lat: number; lng: number };

  rating?: number;
  vibeRating?: VibeRating;
  highlights?: string[];
  standoutSong?: string;
  /** Free-text names of who came along. Never includes the owner. */
  companions?: string[];
  /** Which of those names are invited or linked. Only the invitation functions write this. */
  companionLinks?: CompanionLink[];
  /** The group of linked people this show belongs to, once anyone has accepted. */
  groupId?: string;
  /**
   * True when the owner shares their rating, write-up and described photos of this show with
   * the people linked on it. Separate from `visibility`: a show can be private and shared.
   */
  shareWithGroup?: boolean;

  setlist?: StubSetlist;
  narrative?: StubNarrative;
  photoCount?: number;
  photos?: StubPhoto[];
  /** The show's poster or stand-in picture. Not the owner's work. */
  poster?: StubPoster;
  /** Pictures of the show from reviews and the web, each with its credit. Not the owner's work. */
  coveragePhotos?: StubPhoto[];
  videos?: StubVideo[];
  links?: StubLink[];
  /** Owner-only working notes. Never shown on a public stub. */
  privateNotes?: string;
  import?: StubImport;

  status?: StubStatus;
  visibility: StubVisibility;
  reactions?: StubReaction[];
  comments?: StubComment[];
  shares?: number;
  displayName?: string;
  createdAt: Timestamp | string;
  updatedAt: Timestamp | string;
  publishedAt?: Timestamp | string;
}

