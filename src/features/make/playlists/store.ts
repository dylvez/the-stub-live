// Saved playlists in Firestore: users/{uid}/playlists/{id}. Private to their owner.

import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, updateDoc, type Timestamp } from 'firebase/firestore';
import { db } from '@/services/firebase/config';
import { toSaved } from './build';
import type { PlaylistDraft, PlaylistSource, SavedPlaylist, SavedTrack } from './types';

const listRef = (uid: string) => collection(db, 'users', uid, 'playlists');

const toDate = (value: unknown): Date => (value && typeof (value as Timestamp).toDate === 'function' ? (value as Timestamp).toDate() : new Date());

/** Keep the saved list up to date, most recently changed first. Returns a function that stops it. */
export function watchPlaylists(uid: string, onChange: (playlists: SavedPlaylist[]) => void, onError: () => void): () => void {
  return onSnapshot(listRef(uid), (snapshot) => {
    const playlists = snapshot.docs.map((d): SavedPlaylist => {
      const data = d.data({ serverTimestamps: 'estimate' });
      return {
        id: d.id,
        name: typeof data.name === 'string' ? data.name : 'Untitled playlist',
        description: typeof data.description === 'string' ? data.description : '',
        source: (data.source ?? { kind: 'shows', value: '', mode: 'played' }) as PlaylistSource,
        tracks: Array.isArray(data.tracks) ? (data.tracks as SavedTrack[]) : [],
        appleLibraryId: typeof data.appleLibraryId === 'string' ? data.appleLibraryId : '',
        createdAt: toDate(data.createdAt),
        updatedAt: toDate(data.updatedAt),
      };
    });
    onChange(playlists.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()));
  }, onError);
}

/** Save a playlist, new or changed. Returns its id. */
export async function savePlaylist(uid: string, draft: PlaylistDraft): Promise<string> {
  const data = toSaved(draft);
  if (draft.id) {
    await updateDoc(doc(listRef(uid), draft.id), { ...data, updatedAt: serverTimestamp() });
    return draft.id;
  }
  const ref = doc(listRef(uid));
  await setDoc(ref, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return ref.id;
}

export async function deletePlaylist(uid: string, id: string): Promise<void> {
  await deleteDoc(doc(listRef(uid), id));
}
