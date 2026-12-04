import type { PlaceAccessFeatures } from '@/types';

export type AccessAnswer = 'yes' | 'no' | 'not reported';

export interface AccessRow {
  key: keyof PlaceAccessFeatures;
  label: string;
  answer: AccessAnswer;
}

// In the order a visit happens: arrive, get in, sit, and the restroom.
const FEATURES: { key: keyof PlaceAccessFeatures; label: string }[] = [
  { key: 'parking', label: 'Wheelchair-accessible parking' },
  { key: 'entrance', label: 'Wheelchair-accessible entrance' },
  { key: 'seating', label: 'Wheelchair-accessible seating' },
  { key: 'restroom', label: 'Wheelchair-accessible restroom' },
];

/** One row per feature, saying only what Google Maps was told: yes, no, or not reported. */
export function accessRows(google: PlaceAccessFeatures | undefined): AccessRow[] {
  return FEATURES.map(({ key, label }) => {
    const v = google?.[key];
    return { key, label, answer: v === true ? 'yes' : v === false ? 'no' : 'not reported' };
  });
}

/** True when Google Maps has anything at all to say. */
export function hasAnyReport(google: PlaceAccessFeatures | undefined): boolean {
  return accessRows(google).some((r) => r.answer !== 'not reported');
}
