import type { Timestamp } from 'firebase/firestore';

export type EventStatus = 'scheduled' | 'cancelled' | 'postponed' | 'past';

export interface EventPriceRange {
  min: number;
  max: number;
  currency: string;
}

export interface EventData {
  id: string;
  artistIds: string[];
  venueId: string;
  date: Timestamp;
  doorsTime?: Timestamp;
  showTime?: Timestamp;
  endTime?: Timestamp;
  status: EventStatus;
  ticketUrl?: string;
  /** True when ticketUrl is a resale market, not a first-hand sale. */
  ticketIsResale?: boolean;
  /** Ticketmaster's resale page, when ticketUrl goes to a first-hand sale instead. */
  resaleUrl?: string;
  priceRange?: EventPriceRange;
  ageRestriction?: string;
  source: string;
  /** Where the show was read from when it came from a venue's own website, for the credit line. */
  sourcePage?: { label: string; url: string };
  /** Set times as the venue lists them (Reveler's two sets), when it does. */
  setTimes?: string[];
  /** The venue's one-line description, e.g. "Sam Reed performs Janis Joplin". */
  subtitle?: string;
  soldOut?: boolean;
  externalIds: {
    bandsintown?: string;
    ticketmasterId?: string;
    seatgeekId?: string;
    eventbriteId?: string;
    jambaseId?: string;
  };
  aiRecommendationScore?: number;
  aiRecommendationReason?: string;
  lastUpdated: Timestamp;
}

export interface AiEventBriefing {
  showPreview: string;
  venueInsight: string;
  proTips: string[];
  listeningGuide: string[];
  generatedAt?: Timestamp;
  modelVersion: string;
}
