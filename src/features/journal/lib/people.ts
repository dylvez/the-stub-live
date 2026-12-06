import type { CompanionLink, Invitation, InvitedShow, StubRecord } from '@/types';
import { sameShow } from './duplicates.ts';
import { stubShowDate } from './dates.ts';

/** Where one of the names under "Who came" stands. */
export type PersonState = 'typed' | 'invited' | 'linked';

export interface Person {
  /** The name as the show's owner typed it. */
  name: string;
  state: PersonState;
  /** The person, once linked. */
  uid?: string;
  /** The invitation the owner sent for this name, if any. */
  inviteId?: string;
}

function millisOf(value: unknown): number {
  return value && typeof (value as { toMillis?: unknown }).toMillis === 'function' ? (value as { toMillis: () => number }).toMillis() : 0;
}

function personFor(name: string, link: CompanionLink | undefined): Person {
  if (link?.uid) return { name, state: 'linked', uid: link.uid, ...(link.inviteId ? { inviteId: link.inviteId } : {}) };
  if (link?.inviteId) return { name, state: 'invited', inviteId: link.inviteId };
  return { name, state: 'typed' };
}

/**
 * The people on a show, in the order they were typed. A linked or invited person whose name
 * was later taken out of the typed list is still shown, after the rest, so a link is never
 * hidden.
 */
export function peopleOf(stub: Pick<StubRecord, 'companions' | 'companionLinks'>): Person[] {
  const links = (stub.companionLinks ?? []).filter((l) => l && typeof l.name === 'string' && (l.uid || l.inviteId));
  const byName = new Map(links.map((l) => [l.name, l]));
  const seen = new Set<string>();
  const people: Person[] = [];
  for (const raw of stub.companions ?? []) {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (!name || seen.has(name)) continue;
    seen.add(name);
    people.push(personFor(name, byName.get(name)));
  }
  for (const link of links) {
    if (seen.has(link.name)) continue;
    seen.add(link.name);
    people.push(personFor(link.name, link));
  }
  return people;
}

/** The names of linked people that are missing from a typed list, so a save can keep them. */
export function linkedNamesMissing(typed: readonly string[], links: readonly CompanionLink[] | undefined): string[] {
  const have = new Set(typed);
  return (links ?? []).filter((l) => l.uid && !have.has(l.name)).map((l) => l.name);
}

export interface AcceptedInvitation {
  stubId: string;
  name: string;
  artistName: string;
  venueName: string;
  at: number;
}

/**
 * Invitations of mine that were accepted after `sinceMs`, newest first. Only links I sent an
 * invitation for count: the link on the accepting person's own show has no invitation id.
 */
export function acceptedSince(stubs: readonly StubRecord[], sinceMs: number): AcceptedInvitation[] {
  const found: AcceptedInvitation[] = [];
  for (const stub of stubs) {
    for (const link of stub.companionLinks ?? []) {
      const at = millisOf(link.linkedAt);
      if (link.uid && link.inviteId && at > sinceMs) {
        found.push({ stubId: stub.id, name: link.name, artistName: stub.artistName, venueName: stub.venueName, at });
      }
    }
  }
  return found.sort((a, b) => b.at - a.at);
}

function plain(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]/gu, '');
}

function sameVenue(a: string, b: string): boolean {
  const plainA = plain(a);
  const plainB = plain(b);
  return plainA.length >= 3 && plainB.length >= 3 && (plainA.includes(plainB) || plainB.includes(plainA));
}

/**
 * The show of mine that an invitation is for, if I already have it: the same act on the same
 * night, at the same venue or on exactly the same day. A show already linked with other people
 * is left out, because it cannot join a second group.
 */
export function myShowFor(show: InvitedShow, mine: readonly StubRecord[]): StubRecord | null {
  const invited = { artistName: show.artistName, showDate: show.showDate };
  const candidates = mine.filter((s) => !s.groupId && sameShow(invited, s));
  return candidates.find((s) => sameVenue(s.venueName, show.venueName))
    ?? candidates.find((s) => stubShowDate(s) === show.showDate)
    ?? null;
}

/** Why an invitation cannot be accepted by this person, or null when it can. */
export type InvitationProblem = 'cancelled' | 'used' | 'lapsed' | 'own';

export function invitationProblem(invitation: Pick<Invitation, 'fromUid' | 'acceptedBy' | 'cancelled' | 'expiresAt'>, uid: string | null, nowMs: number): InvitationProblem | null {
  if (invitation.cancelled) return 'cancelled';
  if (uid && invitation.fromUid === uid) return 'own';
  if (invitation.acceptedBy) return invitation.acceptedBy === uid ? null : 'used';
  if (millisOf(invitation.expiresAt) <= nowMs) return 'lapsed';
  return null;
}
