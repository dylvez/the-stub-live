// Setlist enrichment — enriches setlist songs with Genius metadata
// Called fire-and-forget after Stub save. Updates Firestore async.

import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/services/firebase/config';
import { isGeniusConfigured } from './config';
import { searchGeniusSong } from './genius';
import type { SetlistSet, SetlistSong } from '@/types';

/**
 * Enriches a Stub's setlist songs with Genius song descriptions and links.
 * Runs as a fire-and-forget operation after Stub creation — the UI doesn't wait.
 * Updates the Stub document in Firestore once enrichment is complete.
 */
export async function enrichSetlistWithGenius(
  stubId: string,
  sets: SetlistSet[],
  artistName: string,
): Promise<void> {
  if (!isGeniusConfigured || sets.every((set) => set.songs.length === 0)) return;

  const enrichSong = async (song: SetlistSong): Promise<SetlistSong> => {
    try {
      // For covers, search with the original artist name
      const searchArtist = song.isCover && song.originalArtist ? song.originalArtist : artistName;
      const match = await searchGeniusSong(song.title, searchArtist);
      if (!match) return song;
      const description = match.description?.slice(0, 200);
      return {
        ...song,
        geniusId: match.geniusId,
        ...(description ? { geniusSongDescription: description } : {}),
        ...(match.geniusUrl ? { geniusUrl: match.geniusUrl } : {}),
      };
    } catch {
      return song; // best-effort per song
    }
  };

  try {
    const enrichedSets = await Promise.all(
      sets.map(async (set) => ({ ...set, songs: await Promise.all(set.songs.map(enrichSong)) })),
    );

    // Only update Firestore if at least one song was enriched
    const hasEnrichment = enrichedSets.some((set) => set.songs.some((s) => s.geniusId != null));
    if (!hasEnrichment) return;

    await updateDoc(doc(db, 'stubs', stubId), {
      'setlist.sets': enrichedSets,
    });
  } catch (err) {
    // Entire enrichment failed — this is best-effort, don't throw
    console.warn('Setlist Genius enrichment failed:', err);
  }
}
