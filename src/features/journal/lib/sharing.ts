import type { SharedPage, ShowGroup, StubPhoto, StubRecord } from '@/types';

/** One other person on a show, with what they have chosen to share of it (if anything). */
export interface PersonOnShow {
  uid: string;
  /** Their own name, or the name I typed for them when their profile has none. */
  name: string;
  avatar: string;
  /** Their shared page, or null: they are on the show and have shared nothing. */
  page: SharedPage | null;
  /** True when they accepted an invitation I sent, so I may remove them. */
  invitedByMe: boolean;
}

/** Whether a shared page has anything in it to show. */
export function hasContent(page: SharedPage | null): boolean {
  return !!page && (
    (page.rating ?? 0) > 0 || !!page.writeUp || !!page.standoutSong
    || (page.highlights?.length ?? 0) > 0 || (page.photos?.length ?? 0) > 0
    || Object.keys(page.vibeRating ?? {}).length > 0
  );
}

/**
 * The other people on my show, in the order they joined. People who have shared something
 * come first, so the page opens on what there is to read; within each kind the joining order
 * is kept.
 */
export function peopleOnShow(
  me: string,
  stub: Pick<StubRecord, 'companionLinks'>,
  group: Pick<ShowGroup, 'members'>,
  pages: readonly SharedPage[],
  profiles: Readonly<Record<string, { displayName?: string; avatar?: string } | null | undefined>>,
): PersonOnShow[] {
  const pageOf = new Map(pages.map((page) => [page.uid, page]));
  const links = stub.companionLinks ?? [];
  const people = group.members.filter((uid) => uid !== me).map((uid): PersonOnShow => {
    const link = links.find((l) => l.uid === uid);
    const page = pageOf.get(uid) ?? null;
    return {
      uid,
      name: profiles[uid]?.displayName?.trim() || link?.name || 'Someone on this show',
      avatar: profiles[uid]?.avatar?.trim() || '',
      page: hasContent(page) ? page : null,
      invitedByMe: !!link?.inviteId,
    };
  });
  return [...people.filter((p) => p.page), ...people.filter((p) => !p.page)];
}

/** A shared photo in the shape the photo viewer takes, credited to whoever shared it. */
export function sharedPhotos(page: SharedPage, name: string): StubPhoto[] {
  return (page.photos ?? []).map((photo) => ({ ...photo, credit: name }));
}

/** What of my own show is shared when sharing is on, and how many photos are held back. */
export function mySharing(stub: Pick<StubRecord, 'rating' | 'narrative' | 'photos' | 'highlights' | 'standoutSong' | 'vibeRating'>): { anything: boolean; photosShared: number; photosHeldBack: number } {
  const photos = stub.photos ?? [];
  const described = photos.filter((p) => !!p.alt?.trim()).length;
  const anything = (stub.rating ?? 0) > 0 || !!stub.narrative?.body?.trim() || !!stub.standoutSong?.trim()
    || (stub.highlights?.length ?? 0) > 0 || described > 0 || !!stub.vibeRating;
  return { anything, photosShared: described, photosHeldBack: photos.length - described };
}

/** "Ann", "Ann and Ben", "Ann, Ben and Cat", "Ann, Ben and 3 others". */
export function namesList(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}
