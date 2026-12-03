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
