import type { Timestamp } from 'firebase/firestore';

/** One show as an invited person sees it before signing in: the facts, nothing personal. */
export interface InvitedShow {
  artistName: string;
  venueName: string;
  /** "YYYY-MM-DD", or "" when the day is not known. */
  showDate: string;
  /** True when the show has not happened yet. */
  going: boolean;
}

/**
 * An invitation to add a show (`invitations/{id}`). The id is a long random string, and anyone
 * holding it can read the invitation, so it holds only what the invited person is meant to see.
 * Written only by Cloud Functions.
 */
export interface Invitation {
  id: string;
  fromUid: string;
  fromName: string;
  stubIds: string[];
  shows: InvitedShow[];
  createdAt: Timestamp;
  expiresAt: Timestamp;
  acceptedBy?: string;
  acceptedAt?: Timestamp;
  /** The inviter's shows the accepting person has taken, for an invitation that covers many. */
  taken?: string[];
  cancelled?: boolean;
}

/**
 * The people linked on one show (`showGroups/{id}`). Readable only by its members; written
 * only by Cloud Functions.
 */
export interface ShowGroup {
  id: string;
  artistName: string;
  venueName: string;
  showDate: string;
  members: string[];
  /** Each member's own stub for this show. */
  stubOf: Record<string, string>;
  createdBy: string;
  createdAt: Timestamp;
}

/** One of a person's photos, as the people linked on a show see it. It always has a description. */
export interface SharedPhoto {
  url: string;
  alt: string;
  thumbUrl?: string;
  caption?: string;
  width?: number;
  height?: number;
}

/**
 * What one person shares of a night with the others on it (`showGroups/{id}/pages/{uid}`).
 * A copy of a few fields of their own show, made by a Cloud Function. Never their private
 * notes, saved links or the names they typed.
 */
export interface SharedPage {
  /** Whose page this is. */
  uid: string;
  stubId: string;
  rating?: number;
  vibeRating?: Partial<Record<'energy' | 'crowd' | 'sound' | 'intimacy', number>>;
  highlights?: string[];
  standoutSong?: string;
  writeUp?: string;
  photos?: SharedPhoto[];
}
