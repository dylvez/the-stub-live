// Talking to Apple Music. Songs are found through this app's own function, which holds the key.
// A playlist is created from the browser with Apple's MusicKit, after the person signs in to
// Apple Music in Apple's own window. This app never sees their Apple password.

import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase/config';
import type { AppleSong, PlaylistTrack } from './types';

const MUSICKIT_URL = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
const API = 'https://api.music.apple.com/v1';
/** Songs sent to the function in one call. Small, so progress can be shown as it goes. */
const CHUNK = 15;

interface MusicKitInstance {
  isAuthorized: boolean;
  musicUserToken: string;
  authorize: () => Promise<string>;
}
interface MusicKitGlobal {
  configure: (options: { developerToken: string; app: { name: string; build: string } }) => Promise<unknown>;
  getInstance: () => MusicKitInstance;
}
declare global {
  interface Window { MusicKit?: MusicKitGlobal }
}

/** A problem worth showing to the person as it is. */
export class AppleError extends Error {}

/** Turn a failure from one of the functions into words a person can act on. */
function explain(error: unknown): AppleError {
  if (error instanceof AppleError) return error;
  const code = (error as { code?: string })?.code ?? '';
  const message = (error as { message?: string })?.message ?? '';
  if (code === 'functions/failed-precondition' || code === 'functions/resource-exhausted' || code === 'functions/unauthenticated') {
    return new AppleError(message || 'Apple Music is not available right now.');
  }
  if (code === 'functions/not-found' || code === 'functions/unimplemented') {
    return new AppleError('Apple Music is not set up for this app yet. You can still copy the list or download it.');
  }
  if (code === 'functions/unavailable' || code === 'functions/deadline-exceeded') {
    return new AppleError(message && code === 'functions/unavailable' ? message : 'Apple Music took too long to answer. Try again in a minute.');
  }
  return new AppleError('Could not reach Apple Music. Check your connection and try again.');
}

/**
 * Find each track in Apple's catalog. Tracks that already have an answer are skipped.
 * Returns the tracks with `apple` filled in: a song, or null for "not found".
 */
export async function findOnApple(tracks: readonly PlaylistTrack[], onProgress: (done: number, total: number) => void): Promise<PlaylistTrack[]> {
  const match = httpsCallable<{ tracks: { artist: string; title: string; cover: string }[] }, { matches: (AppleSong | null)[] }>(functions, 'appleMatch');
  const result = tracks.map((t) => ({ ...t }));
  const todo = result.filter((t) => t.apple === undefined);
  try {
    for (let i = 0; i < todo.length; i += CHUNK) {
      const chunk = todo.slice(i, i + CHUNK);
      onProgress(Math.min(i + CHUNK, todo.length), todo.length);
      const response = await match({ tracks: chunk.map((t) => ({ artist: t.artist, title: t.title, cover: t.cover })) });
      chunk.forEach((track, k) => {
        const song = response.data.matches[k] ?? null;
        track.apple = song;
        track.appleId = song?.appleId ?? '';
      });
    }
  } catch (error) {
    throw explain(error);
  }
  return result;
}

async function developerToken(): Promise<string> {
  try {
    const call = httpsCallable<void, { token: string }>(functions, 'appleDeveloperToken');
    return (await call()).data.token;
  } catch (error) {
    throw explain(error);
  }
}

let musicKit: Promise<MusicKitInstance> | null = null;

/** Load Apple's MusicKit once, and set it up with this app's token. */
function loadMusicKit(): Promise<MusicKitInstance> {
  musicKit ??= (async () => {
    const token = await developerToken();
    if (!window.MusicKit) {
      await new Promise<void>((resolve, reject) => {
        document.addEventListener('musickitloaded', () => resolve(), { once: true });
        const script = document.createElement('script');
        script.src = MUSICKIT_URL;
        script.async = true;
        script.onerror = () => reject(new AppleError('Could not load Apple Music. Check your connection and try again.'));
        document.head.appendChild(script);
      });
    }
    const kit = window.MusicKit;
    if (!kit) throw new AppleError('Could not load Apple Music. Check your connection and try again.');
    await kit.configure({ developerToken: token, app: { name: 'The Stub Live', build: '1.0' } });
    return kit.getInstance();
  })();
  // A failed load can be tried again.
  musicKit.catch(() => { musicKit = null; });
  return musicKit;
}

export interface Created {
  /** The new playlist's id in the person's library. */
  libraryId: string;
  added: number;
  failed: number;
}

/**
 * Create a playlist in the person's own Apple Music library. Opens Apple's sign-in window if
 * they are not signed in. `onStep` is told what is happening, in words for the status line.
 */
export async function createInApple(name: string, description: string, songIds: readonly string[], onStep: (message: string) => void): Promise<Created> {
  onStep('Connecting to Apple Music…');
  const kit = await loadMusicKit();
  if (!kit.isAuthorized) {
    onStep('Sign in to Apple Music in the window that opens.');
    try {
      await kit.authorize();
    } catch {
      throw new AppleError('Not signed in to Apple Music, so nothing was created.');
    }
  }
  if (!kit.isAuthorized) throw new AppleError('Not signed in to Apple Music, so nothing was created.');

  const headers = {
    Authorization: `Bearer ${await developerToken()}`,
    'Music-User-Token': kit.musicUserToken,
    'Content-Type': 'application/json',
  };
  const asData = (ids: readonly string[]): { id: string; type: 'songs' }[] => ids.map((id) => ({ id, type: 'songs' }));

  onStep(`Creating “${name}” in your library…`);
  let response: Response;
  try {
    response = await fetch(`${API}/me/library/playlists`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        attributes: { name, description: description.slice(0, 1000) },
        relationships: { tracks: { data: asData(songIds.slice(0, 100)) } },
      }),
    });
  } catch {
    throw new AppleError('Could not reach Apple Music. Check your connection and try again.');
  }
  if (response.status === 403) throw new AppleError('Apple Music said no. Creating playlists needs an Apple Music subscription.');
  if (!response.ok) throw new AppleError(`Apple Music did not create the playlist (error ${response.status}).`);
  const made = ((await response.json()) as { data?: { id: string }[] }).data?.[0];
  if (!made) throw new AppleError('Apple Music did not return the new playlist.');

  // Apple takes the first hundred with the playlist; the rest go in afterwards, a few at a time.
  let failed = 0;
  for (let i = 100; i < songIds.length; i += 25) {
    const ids = songIds.slice(i, i + 25);
    onStep(`Adding songs: ${Math.min(i + 25, songIds.length)} of ${songIds.length}…`);
    try {
      const added = await fetch(`${API}/me/library/playlists/${encodeURIComponent(made.id)}/tracks`, {
        method: 'POST', headers, body: JSON.stringify({ data: asData(ids) }),
      });
      if (!added.ok) failed += ids.length;
    } catch {
      failed += ids.length;
    }
  }
  return { libraryId: made.id, added: songIds.length - failed, failed };
}

/** The address of a playlist in the person's Apple Music library. */
export function libraryUrl(libraryId: string): string {
  return `https://music.apple.com/library/playlist/${encodeURIComponent(libraryId)}`;
}
