import type { Timestamp } from 'firebase/firestore';

export type VenueType = 'arena' | 'theater' | 'club' | 'bar' | 'outdoor' | 'festival' | 'house' | 'other';

/**
 * What Google Maps reports about a place's wheelchair access, from its visitors and owner.
 * true and false are reports; a missing field means nobody has said.
 */
export interface PlaceAccessFeatures {
  entrance?: boolean;
  restroom?: boolean;
  seating?: boolean;
  parking?: boolean;
}

export interface VenueAccessibility {
  wheelchairAccessible: boolean;
  /** Ticketmaster's accessible-seating note for the venue, when it has one. */
  wheelchairSeating?: string;
  assistiveListening: boolean;
  notes?: string;
  /** From Google Maps; set (possibly empty) once Google has been asked. */
  google?: PlaceAccessFeatures;
}

export interface VenueStats {
  totalShowsTracked: number;
  topArtists: { artistId: string; count: number }[];
  genreBreakdown: { genre: string; percentage: number }[];
}

export interface VenueData {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  capacity?: number;
  venueType: VenueType;
  images: {
    primary: string;
    gallery: string[];
  };
  /**
   * The venue's own picture, set by the app's admins for a room read from the venue's website.
   * When present it is also `images.primary`, and it wins over a picture from any listing.
   */
  ownPicture?: { url: string; credit: string; /** The web page it came from, if there is one. */ sourceUrl?: string };
  externalIds: {
    bandsintown?: string;
    ticketmasterId?: string;
    seatgeekId?: string;
    eventbriteId?: string;
    jambaseId?: string;
    songkickId?: string;
    googlePlaceId?: string;
  };
  accessibility: VenueAccessibility;
  stats: VenueStats;
  userNotes?: string;
  // Google Places enrichment
  googleRating?: number;
  googleReviewCount?: number;
  phone?: string;
  website?: string;
  hours?: string[];
  editorialSummary?: string;
  /** Google Maps photos for this visit only (never saved), each with Google's credit for it. */
  googlePhotos?: { url: string; credit: string }[];
  placesEnriched?: boolean;
  lastUpdated: Timestamp;
}
