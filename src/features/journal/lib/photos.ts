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
