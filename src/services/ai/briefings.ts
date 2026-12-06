import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase/config';
import type { AiBriefing, AiEventBriefing } from '@/types';

const generateBriefingFn = httpsCallable(functions, 'generateArtistBriefing');
const generateEventBriefingFn = httpsCallable(functions, 'generateEventBriefing');

export interface BriefingParams {
  name: string;
  genres: string[];
  tags: string[];
  // Discogs enrichment
  discogsBio?: string;
  discogsStyles?: string[];
  discographyHighlights?: string[];
  // Genius enrichment
  geniusBio?: string;
  geniusSongDescriptions?: string[];
}

interface BriefingResponse {
  briefing?: {
    summary: string;
    soundDescription: string;
    liveReputation: string;
    forFansOf: string[];
    websiteUrl?: string | null;
    imageUrl?: string | null;
  };
  cached?: boolean;
  status?: string;
  signInToGenerate?: boolean;
}

/**
 * What came back when a briefing was asked for:
 *   ready    a briefing, saved earlier or just written
 *   sign-in  none is saved, and only a signed-in person can have one written
 *   writing  another request is writing it now
 *   none     it failed, or there is nothing to show
 */
export type BriefingOutcome =
  | { kind: 'ready'; briefing: AiBriefing }
  | { kind: 'sign-in' }
  | { kind: 'writing' }
  | { kind: 'none' };

export async function requestArtistBriefing(
  artistId: string,
  params: BriefingParams,
): Promise<BriefingOutcome> {
  try {
    const result = await generateBriefingFn({ artistId, ...params });
    const data = result.data as BriefingResponse;
    if (data.status === 'generating') return { kind: 'writing' };
    if (!data.briefing) return { kind: data.signInToGenerate ? 'sign-in' : 'none' };
    return {
      kind: 'ready',
      briefing: {
        summary: data.briefing.summary ?? '',
        soundDescription: data.briefing.soundDescription ?? '',
        liveReputation: data.briefing.liveReputation ?? '',
        forFansOf: Array.isArray(data.briefing.forFansOf) ? data.briefing.forFansOf : [],
        websiteUrl: data.briefing.websiteUrl ?? null,
        imageUrl: data.briefing.imageUrl ?? null,
        modelVersion: 'sonar-pro',
      },
    };
  } catch (err) {
    console.warn('AI briefing generation failed:', err);
    return { kind: 'none' };
  }
}

/** The briefing alone, or null whatever the reason there is none. */
export async function generateArtistBriefing(
  artistId: string,
  params: BriefingParams,
): Promise<AiBriefing | null> {
  const outcome = await requestArtistBriefing(artistId, params);
  return outcome.kind === 'ready' ? outcome.briefing : null;
}

export interface EventBriefingParams {
  artistName: string;
  artistGenres: string[];
  venueName: string;
  venueCity?: string;
  venueState?: string;
  venueType?: string;
  eventDate: string;
  artistBriefingSummary?: string;
  artistLiveReputation?: string;
}

interface EventBriefingResponse {
  briefing?: {
    showPreview: string;
    venueInsight: string;
    proTips: string[];
    listeningGuide: string[];
  };
  cached?: boolean;
  status?: string;
}

export async function generateEventBriefing(
  params: EventBriefingParams,
): Promise<AiEventBriefing | null> {
  try {
    const result = await generateEventBriefingFn(params);
    const data = result.data as EventBriefingResponse;
    if (data.status === 'generating') return null;
    if (!data.briefing) return null;
    return {
      showPreview: data.briefing.showPreview ?? '',
      venueInsight: data.briefing.venueInsight ?? '',
      proTips: Array.isArray(data.briefing.proTips) ? data.briefing.proTips : [],
      listeningGuide: Array.isArray(data.briefing.listeningGuide) ? data.briefing.listeningGuide : [],
      modelVersion: 'sonar-pro',
    };
  } catch (err) {
    console.warn('AI event briefing generation failed:', err);
    return null;
  }
}

const searchArtistImageFn = httpsCallable(functions, 'searchArtistImage');

interface ImageSearchResponse {
  imageUrl?: string | null;
  cached?: boolean;
}

export async function searchArtistImage(
  artistName: string,
  artistId: string,
): Promise<string | null> {
  try {
    const result = await searchArtistImageFn({ artistName, artistId });
    const data = result.data as ImageSearchResponse;
    return data.imageUrl ?? null;
  } catch (err) {
    console.warn('Artist image search failed:', err);
    return null;
  }
}

export const isClaudeConfigured = true;
