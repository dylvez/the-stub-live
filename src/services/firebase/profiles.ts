// What other people can see of a person: their public profile at profiles/{uid}. Everything
// else about them (home location, linked accounts, preferences) stays in users/{uid}, which
// only they can read.

import { arrayRemove, arrayUnion, doc, getDoc, serverTimestamp, setDoc, writeBatch, type Timestamp } from 'firebase/firestore';
import { db } from './config';
import type { UserData } from '@/types';

export interface PublicProfile {
  displayName: string;
  handle: string;
  avatar: string;
  bio: string;
  /** People who follow this person. Anyone may add or remove only themselves. */
  followers: string[];
  /** People this person follows. Only they may change it. */
  following: string[];
  updatedAt?: Timestamp;
}

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const ids = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, 5000) : []);

/** The public part of a person's record. */
export function publicProfileOf(user: Partial<UserData>): Omit<PublicProfile, 'updatedAt'> {
  return {
    displayName: text(user.displayName, 80) || 'Music Fan',
    handle: text(user.handle, 40),
    avatar: text(user.avatar, 500),
    bio: text(user.bio, 500),
    followers: ids(user.followers),
    following: ids(user.following),
  };
}

/** A handle for a new account, from the name they gave, never from their email address. */
export function handleFor(displayName: string | null | undefined, digits = String(Math.floor(1000 + Math.random() * 9000))): string {
  const base = (displayName ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 20);
  return `${base || 'fan'}${digits}`;
}

/** Make sure the person's public profile exists. Made once, from their own record. */
export async function ensureProfile(uid: string, user: Partial<UserData>): Promise<void> {
  const ref = doc(db, 'profiles', uid);
  if ((await getDoc(ref)).exists()) return;
  await setDoc(ref, { ...publicProfileOf(user), updatedAt: serverTimestamp() });
}

export async function getProfile(uid: string): Promise<PublicProfile | null> {
  const snap = await getDoc(doc(db, 'profiles', uid));
  return snap.exists() ? ({ ...publicProfileOf(snap.data() as Partial<UserData>), updatedAt: snap.data().updatedAt } as PublicProfile) : null;
}

/** Follow someone: add them to my list, and me to theirs. */
export async function followUser(me: string, them: string): Promise<void> {
  if (me === them) return;
  const batch = writeBatch(db);
  batch.update(doc(db, 'profiles', me), { following: arrayUnion(them) });
  batch.update(doc(db, 'profiles', them), { followers: arrayUnion(me) });
  await batch.commit();
}

/** Stop following someone. */
export async function unfollowUser(me: string, them: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'profiles', me), { following: arrayRemove(them) });
  batch.update(doc(db, 'profiles', them), { followers: arrayRemove(me) });
  await batch.commit();
}
