import { collection, doc, getDoc, onSnapshot, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type { SharedPage, ShowGroup } from '@/types';
import { db, functions } from './config';

// What the people linked on a show see of each other's night. Each person's page is a copy of
// a few fields of their own show, made by a Cloud Function (functions/sharingLogic.js); the
// app only reads pages, and switches a person's own sharing on or off on their own show.

/** The group a show belongs to, or null when there is none or I am not in it. */
export async function getGroup(groupId: string): Promise<ShowGroup | null> {
  try {
    const snapshot = await getDoc(doc(db, 'showGroups', groupId));
    return snapshot.exists() ? ({ ...snapshot.data(), id: snapshot.id } as ShowGroup) : null;
  } catch {
    // Not a member (or the group has closed): the same as no group.
    return null;
  }
}

/**
 * What each person in a group has chosen to share, kept up to date: `onPages` is called now and
 * again whenever someone starts or stops sharing, or changes what they shared. Only people who
 * share have a page. `onError` is called if the pages cannot be read (I am no longer in the
 * group, or I am offline). Returns the function that stops listening.
 */
export function watchPages(groupId: string, onPages: (pages: SharedPage[]) => void, onError: () => void): () => void {
  return onSnapshot(
    collection(db, 'showGroups', groupId, 'pages'),
    (snapshot) => onPages(snapshot.docs.map((d) => ({ ...(d.data() as Omit<SharedPage, 'uid'>), uid: d.id }))),
    onError,
  );
}

/** Share my part of this show with the people linked on it, or stop. The page follows within a few seconds. */
export async function setSharing(stubId: string, on: boolean): Promise<void> {
  await updateDoc(doc(db, 'stubs', stubId), { shareWithGroup: on });
}

/** Leave the group a show of mine is in. The show stays in my Showbook. */
export async function leaveGroup(groupId: string): Promise<void> {
  await httpsCallable<{ groupId: string }, unknown>(functions, 'leaveGroup')({ groupId });
}

/** Remove someone who accepted an invitation I sent. */
export async function removeFromGroup(groupId: string, uid: string): Promise<void> {
  await httpsCallable<{ groupId: string; uid: string }, unknown>(functions, 'removeFromGroup')({ groupId, uid });
}
