// Saving and loading imports in Firestore: users/{uid}/imports/{batchId} and its rows.

import {
  collection, deleteDoc, doc, getDocs, setDoc, updateDoc, writeBatch, type Timestamp,
} from 'firebase/firestore';
import { db } from '@/services/firebase/config';
import type { StubRecord } from '@/types';
import { buildStub, untouchedSinceImport, type NewStub } from './build';
import type { ParsedRow } from './parse';
import type { ImportBatch, ImportRow, ImportSource } from './types';

const batchRef = (uid: string, batchId: string) => doc(db, 'users', uid, 'imports', batchId);
const rowsRef = (uid: string, batchId: string) => collection(db, 'users', uid, 'imports', batchId, 'rows');
const rowRef = (uid: string, batchId: string, key: number) => doc(db, 'users', uid, 'imports', batchId, 'rows', String(key));

const toDate = (value: unknown): Date => (value && typeof (value as Timestamp).toDate === 'function' ? (value as Timestamp).toDate() : new Date(0));

/** Firestore allows 500 writes in one batch; stay well under. */
const CHUNK = 400;

/** Start an import: one batch document and one document per row, all waiting to be looked up. */
export async function createImport(uid: string, source: ImportSource, parsed: readonly ParsedRow[]): Promise<{ batch: ImportBatch; rows: ImportRow[] }> {
  const now = new Date();
  const batch: ImportBatch = { id: `b${now.getTime().toString(36)}`, source, status: 'matching', rowCount: parsed.length, createdAt: now, updatedAt: now };
  const rows: ImportRow[] = parsed.map((row) => ({ ...row, status: 'pending', candidates: [], choice: -1 }));
  await setDoc(batchRef(uid, batch.id), batch);
  for (let i = 0; i < rows.length; i += CHUNK) {
    const write = writeBatch(db);
    for (const row of rows.slice(i, i + CHUNK)) write.set(rowRef(uid, batch.id, row.key), row);
    await write.commit();
  }
  return { batch, rows };
}

/** Every import this person has made, newest first. */
export async function listImports(uid: string): Promise<ImportBatch[]> {
  const snapshot = await getDocs(collection(db, 'users', uid, 'imports'));
  return snapshot.docs
    .map((d) => {
      const data = d.data();
      return {
        ...data,
        id: d.id,
        createdAt: toDate(data.createdAt),
        updatedAt: toDate(data.updatedAt),
        ...(data.savedAt ? { savedAt: toDate(data.savedAt) } : {}),
        ...(data.undoneAt ? { undoneAt: toDate(data.undoneAt) } : {}),
      } as ImportBatch;
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** The rows of one import, in the order they were typed. */
export async function loadRows(uid: string, batchId: string): Promise<ImportRow[]> {
  const snapshot = await getDocs(rowsRef(uid, batchId));
  return snapshot.docs.map((d) => d.data() as ImportRow).sort((a, b) => a.key - b.key);
}

/** Save one row. Called after each lookup and each change in review, so nothing is lost. */
export async function saveRow(uid: string, batchId: string, row: ImportRow): Promise<void> {
  // setDoc without merge, so a field that was cleared (a date, an error) really goes.
  await setDoc(rowRef(uid, batchId, row.key), row);
}

export async function setImportStatus(uid: string, batchId: string, status: ImportBatch['status']): Promise<void> {
  await updateDoc(batchRef(uid, batchId), { status, updatedAt: new Date() });
}

/**
 * Create the stubs for the rows given. Rows whose stub already exists are skipped, so pressing
 * Save twice, or saving again after adding rows, never overwrites a stub.
 */
export async function saveStubs(
  uid: string,
  batch: ImportBatch,
  rows: readonly ImportRow[],
  existingIds: ReadonlySet<string>,
): Promise<NewStub[]> {
  const now = new Date();
  const stubs = rows
    .map((row) => buildStub(row, { uid, batchId: batch.id, source: batch.source, now }))
    .filter((stub): stub is NewStub => stub !== null && !existingIds.has(stub.id));
  for (let i = 0; i < stubs.length; i += CHUNK) {
    const write = writeBatch(db);
    for (const stub of stubs.slice(i, i + CHUNK)) write.set(doc(db, 'stubs', stub.id), stub);
    await write.commit();
  }
  const stubIds = Array.from(new Set([...(batch.stubIds ?? []), ...stubs.map((s) => s.id)]));
  await updateDoc(batchRef(uid, batch.id), { status: 'saved', savedAt: batch.savedAt ?? now, updatedAt: now, stubIds });
  return stubs;
}

/**
 * Undo an import: delete the stubs it created that have not been changed since. A stub the
 * person has edited is theirs now and is kept. Returns how many went and how many stayed.
 */
export async function undoImport(uid: string, batch: ImportBatch, myStubs: readonly StubRecord[]): Promise<{ removed: number; kept: number }> {
  const mine = myStubs.filter((s) => s.import?.batchId === batch.id && !s.import.linkedOnly);
  const removable = mine.filter(untouchedSinceImport);
  for (let i = 0; i < removable.length; i += CHUNK) {
    const write = writeBatch(db);
    for (const stub of removable.slice(i, i + CHUNK)) write.delete(doc(db, 'stubs', stub.id));
    await write.commit();
  }
  await updateDoc(batchRef(uid, batch.id), { status: 'undone', undoneAt: new Date(), updatedAt: new Date() });
  return { removed: removable.length, kept: mine.length - removable.length };
}

/** Throw away an import that was never saved, with its rows. */
export async function discardImport(uid: string, batchId: string): Promise<void> {
  const snapshot = await getDocs(rowsRef(uid, batchId));
  for (let i = 0; i < snapshot.docs.length; i += CHUNK) {
    const write = writeBatch(db);
    for (const d of snapshot.docs.slice(i, i + CHUNK)) write.delete(d.ref);
    await write.commit();
  }
  await deleteDoc(batchRef(uid, batchId));
}
