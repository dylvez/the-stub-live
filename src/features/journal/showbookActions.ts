// Writing a one-tap "going" show, and taking it back.

import { Timestamp, deleteDoc, doc, setDoc, writeBatch } from 'firebase/firestore';
import type { MergeChange } from './lib/peopleBook';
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

/** Write a merge of two names across your shows (lib/peopleBook.ts, mergePlan). In batches, each all or nothing. */
export async function writeMerge(changes: readonly MergeChange[]): Promise<void> {
  for (let i = 0; i < changes.length; i += 400) {
    const batch = writeBatch(db);
    for (const change of changes.slice(i, i + 400)) {
      batch.update(doc(db, 'stubs', change.stubId), { companions: change.companions, companionLinks: change.companionLinks, updatedAt: Timestamp.now() });
    }
    await batch.commit();
  }
}

