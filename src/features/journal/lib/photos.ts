import type { StubPhoto, StubRecord } from '@/types';

/** The photo to show for a stub: the one marked featured, otherwise the first. */
export function leadPhoto(stub: Pick<StubRecord, 'photos'>): StubPhoto | null {
  const photos = stub.photos ?? [];
  return photos.find((p) => p.featured) ?? photos[0] ?? null;
}

/** Words for a screen reader: the photo's own description, or a plain fallback. */
export function photoAlt(photo: StubPhoto, stub: Pick<StubRecord, 'artistName' | 'venueName'>): string {
  return photo.alt?.trim() || photo.caption?.trim() || `Photo from ${stub.artistName} at ${stub.venueName}`;
}

/** Photos that have no description of their own yet. A stub cannot go public with any. */
export function photosMissingAlt(photos: readonly StubPhoto[] | undefined): StubPhoto[] {
  return (photos ?? []).filter((p) => !p.alt?.trim());
}

/**
 * Choose the photo shown on the card: the one with this address, or none (so the first photo
 * is used) when `url` is null. Only one photo is ever marked.
 */
export function featurePhoto(photos: readonly StubPhoto[], url: string | null): StubPhoto[] {
  return photos.map((photo) => {
    const next = { ...photo };
    delete next.featured;
    return url !== null && photo.url === url ? { ...next, featured: true } : next;
  });
}

/** The longest side a picture may have, keeping its shape. Never enlarges. */
export function fitWithin(width: number, height: number, max: number): { width: number; height: number } {
  if (width <= max && height <= max) return { width, height };
  return width >= height
    ? { width: max, height: Math.max(1, Math.round((height * max) / width)) }
    : { width: Math.max(1, Math.round((width * max) / height)), height: max };
}

export interface LeadArt {
  /** A small file for cards and the page's lead picture. */
  src: string;
  /** Whose picture it is. */
  from: 'photo' | 'poster';
  /** Wide banners and logos are shown whole; photos and tall posters fill the frame. */
  fit: 'cover' | 'contain';
  alt: string;
}

/**
 * The picture for a stub's card. A photo the owner chose for the card comes first, then the
 * show's poster, then the owner's first photo. Null when there is none of these.
 */
export function leadArt(stub: Pick<StubRecord, 'photos' | 'poster'>): LeadArt | null {
  const photos = stub.photos ?? [];
  const chosen = photos.find((p) => p.featured);
  const photo = chosen ?? (stub.poster ? null : photos[0]);
  if (photo) return { src: photo.thumbUrl ?? photo.url, from: 'photo', fit: 'cover', alt: photo.alt?.trim() ?? '' };
  const poster = stub.poster;
  if (!poster?.url) return null;
  const wide = poster.kind !== 'artist photo' && !!poster.width && !!poster.height && poster.width > poster.height * 0.9;
  return { src: poster.thumbUrl ?? poster.url, from: 'poster', fit: wide ? 'contain' : 'cover', alt: poster.alt?.trim() ?? '' };
}

/** "Tour poster · JamBase": what a poster is and where it came from. */
export function posterKind(poster: { kind?: string }): string {
  const kind = poster.kind?.trim() || 'poster';
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

/** "Photo: Jane Roe" for a picture someone else took, or "" when no one is named. */
export function creditLine(photo: Pick<StubPhoto, 'credit' | 'sourceName'>): string {
  const who = photo.credit?.trim() || photo.sourceName?.trim() || '';
  return who ? `Photo: ${who}` : '';
}

/** A web address that is safe to link to: http or https only. */
export function safeLink(url: string | undefined): string | null {
  return url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null;
}
