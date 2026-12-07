import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type { Invitation } from '@/types';
import { db, functions } from './config';

// Inviting the people you went to a show with. Making, cancelling and accepting an invitation
// happen in Cloud Functions (functions/invitations.js); reading one is a plain fetch by its id.

/** Make (or fetch again) the invitation for one typed name on one of my shows. Returns its id. */
/**
 * `share` is the choice made in the invite dialog: whether my rating, write-up and described
 * photos of this show are shared with the people linked on it. It only takes effect if I have
 * not already chosen on the show itself.
 */
export async function createInvitation(stubId: string, name: string, share = true): Promise<string> {
  const call = httpsCallable<{ stubId: string; name: string; share: boolean }, { inviteId: string }>(functions, 'createInvitation');
  return (await call({ stubId, name, share })).data.inviteId;
}

export async function cancelInvitation(inviteId: string): Promise<void> {
  const call = httpsCallable<{ inviteId: string }, { cancelled: boolean }>(functions, 'cancelInvitation');
  await call({ inviteId });
}

/** Accept an invitation: a new show of my own, or a link to `existingStubId`. */
export async function acceptInvitation(inviteId: string, existingStubId?: string): Promise<{ stubId: string; created: boolean }> {
  const call = httpsCallable<{ inviteId: string; existingStubId?: string }, { stubId: string; created: boolean }>(functions, 'acceptInvitation');
  return (await call({ inviteId, ...(existingStubId ? { existingStubId } : {}) })).data;
}

/** One invitation by its id, or null when there is none. Works signed out. */
export async function getInvitation(inviteId: string): Promise<Invitation | null> {
  const snapshot = await getDoc(doc(db, 'invitations', inviteId));
  return snapshot.exists() ? ({ ...snapshot.data(), id: snapshot.id } as Invitation) : null;
}

/** The link to send. */
export function invitationLink(inviteId: string): string {
  return `${window.location.origin}/invite/${encodeURIComponent(inviteId)}`;
}

/**
 * What to tell the person when a step fails. The functions word their own refusals for people
 * to read; anything else (offline, a server fault) gets a plain fallback.
 */
export function invitationError(err: unknown, fallback: string): string {
  const { code, message } = (err ?? {}) as { code?: string; message?: string };
  const worded = typeof code === 'string' && code.startsWith('functions/') && code !== 'functions/internal' && code !== 'functions/unavailable';
  return worded && message ? message : fallback;
}
