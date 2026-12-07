// The People page (docs/superpowers/specs/2026-12-06-linked-companions-design.md, 2.6): everyone
// in your "Who came" lists, how many shows each, and merging two spellings of one person. It
// works from the names you typed, so it is useful with nobody else using the app. Pure.

import type { CompanionLink, StubRecord } from '@/types';
import { stubShowDate } from './dates';

export interface PersonInBook {
  /** The name exactly as typed. */
  name: string;
  /** Every show of yours listing this name, newest first. */
  stubIds: string[];
  shows: number;
  /** "YYYY-MM-DD" of the most recent of them, "" when none has a date. */
  lastDay: string;
  /** The person this name is linked to on any show, if any. */
  uid?: string;
  /** Shows where this name is linked to a person. */
  linked: number;
  /** Shows where this name has an invitation waiting. */
  invited: number;
}

const linkFor = (stub: Pick<StubRecord, 'companionLinks'>, name: string): CompanionLink | undefined =>
  (stub.companionLinks ?? []).find((l) => l && l.name === name);

/** Everyone in your "Who came" lists, most shows first, then by name. */
export function peopleInBook(stubs: readonly StubRecord[]): PersonInBook[] {
  const byName = new Map<string, PersonInBook & { uids: Map<string, number> }>();
  const ordered = [...stubs].sort((a, b) => stubShowDate(b).localeCompare(stubShowDate(a)));
  for (const stub of ordered) {
    const seen = new Set<string>();
    for (const raw of stub.companions ?? []) {
      const name = typeof raw === 'string' ? raw.trim() : '';
      if (!name || seen.has(name)) continue;
      seen.add(name);
      let person = byName.get(name);
      if (!person) {
        person = { name, stubIds: [], shows: 0, lastDay: '', linked: 0, invited: 0, uids: new Map() };
        byName.set(name, person);
      }
      person.stubIds.push(stub.id);
      person.shows += 1;
      if (!person.lastDay) person.lastDay = stubShowDate(stub);
      const link = linkFor(stub, name);
      if (link?.uid) {
        person.linked += 1;
        person.uids.set(link.uid, (person.uids.get(link.uid) ?? 0) + 1);
      } else if (link?.inviteId) {
        person.invited += 1;
      }
    }
  }
  return [...byName.values()]
    .map(({ uids, ...person }) => {
      const uid = [...uids.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return uid ? { ...person, uid } : person;
    })
    .sort((a, b) => b.shows - a.shows || a.name.localeCompare(b.name));
}

/** A name folded for comparing: no case, accents, punctuation or spaces. */
function fold(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Other names that may be the same person: the same letters in another case or spelling of
 * spaces and punctuation, one that is the other's first name ("Mike" and "Mike Jones"), or one
 * that begins the other ("Ben" and "Benny"), when it is at least three letters.
 */
export function maybeSame(name: string, people: readonly PersonInBook[]): string[] {
  const mine = fold(name);
  const first = fold(name.split(/\s+/)[0] ?? '');
  return people.map((p) => p.name).filter((other) => {
    if (other === name) return false;
    const theirs = fold(other);
    const theirFirst = fold(other.split(/\s+/)[0] ?? '');
    const shorter = mine.length <= theirs.length ? mine : theirs;
    const longer = mine.length <= theirs.length ? theirs : mine;
    return theirs === mine
      || (mine.length >= 3 && (theirFirst === mine || first === theirs))
      || (shorter.length >= 3 && longer.startsWith(shorter));
  });
}

export interface MergeChange {
  stubId: string;
  companions: string[];
  companionLinks: CompanionLink[];
}

/**
 * What merging `from` into `into` changes: on every show listing `from`, the name becomes
 * `into` (once, where it was not already), and a link under `from` moves to `into`. A show
 * where the two names are linked to two different people is left alone and counted, since
 * they cannot be one person there.
 */
export function mergePlan(stubs: readonly StubRecord[], from: string, into: string): { changes: MergeChange[]; skipped: number } {
  const changes: MergeChange[] = [];
  let skipped = 0;
  if (!from || !into || from === into) return { changes, skipped };
  for (const stub of stubs) {
    const names = (stub.companions ?? []).filter((n): n is string => typeof n === 'string');
    if (!names.some((n) => n.trim() === from)) continue;
    const links = (stub.companionLinks ?? []).filter((l): l is CompanionLink => !!l && typeof l.name === 'string');
    const fromLink = links.find((l) => l.name === from);
    const intoLink = links.find((l) => l.name === into);
    if (fromLink?.uid && intoLink?.uid && fromLink.uid !== intoLink.uid) {
      skipped += 1;
      continue;
    }
    const companions: string[] = [];
    for (const n of names) {
      const renamed = n.trim() === from ? into : n;
      if (!companions.includes(renamed)) companions.push(renamed);
    }
    // One link under the merged name: the one that names a person, else the waiting invitation.
    const keep = [fromLink, intoLink].find((l) => l?.uid) ?? [fromLink, intoLink].find((l) => l?.inviteId);
    const companionLinks = [
      ...links.filter((l) => l.name !== from && l.name !== into),
      ...(keep ? [{ ...keep, name: into }] : []),
    ];
    changes.push({ stubId: stub.id, companions, companionLinks });
  }
  return { changes, skipped };
}

/** The shows of yours an invitation for `name` would cover: not linked, not invited, newest first, at most `limit`. */
export function showsToInvite(stubs: readonly StubRecord[], person: PersonInBook, limit = 100): string[] {
  const byId = new Map(stubs.map((s) => [s.id, s]));
  return person.stubIds.filter((id) => {
    const link = byId.get(id) && linkFor(byId.get(id)!, person.name);
    return !link || (!link.uid && !link.inviteId);
  }).slice(0, limit);
}
