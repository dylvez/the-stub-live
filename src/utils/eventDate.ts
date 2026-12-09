/**
 * A show's date as a JS Date, whatever form it arrives in. A show opened from a list arrives
 * through router state, and a show found in the localStorage cache arrives through JSON: both
 * strip a Firestore Timestamp's methods and leave a plain { seconds, nanoseconds } object, so
 * calling `event.date.toDate()` on one throws.
 */
export function toEventDate(ts: unknown): Date {
  if (!ts) return new Date();
  if (ts instanceof Date) return ts;
  if (typeof ts === 'object') {
    // Firebase Timestamp with toDate method
    if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate();
    }
    // Serialized Timestamp: { seconds: number, nanoseconds: number }
    if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
      return new Date((ts as { seconds: number }).seconds * 1000);
    }
  }
  if (typeof ts === 'string' || typeof ts === 'number') return new Date(ts);
  return new Date();
}
