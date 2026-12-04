// Writing a one-tap "going" show, and taking it back.

import { Timestamp, deleteDoc, doc, setDoc } from 'firebase/firestore';
import { db } from '@/services/firebase/config';
import { goingStub, type ShowPrefill } from './lib/showbookLink';
import { noonUtc } from './lib/dates';

/** Add a show you are going to. Returns the new stub's id. */
export async function addGoing(uid: string, show: ShowPrefill): Promise<string> {
  const id = `stub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date();
  const record = goingStub(show, uid, id, now);
  await setDoc(doc(db, 'stubs', id), {
    ...record,
    // Stored as Timestamps, like every other stub, so ordering by date works.
    date: Timestamp.fromDate(noonUtc(show.showDate)),
    createdAt: Timestamp.fromDate(now),
    updatedAt: Timestamp.fromDate(now),
  });
  return id;
}

/** Take back a show just added. */
export async function removeGoing(id: string): Promise<void> {
  await deleteDoc(doc(db, 'stubs', id));
}
