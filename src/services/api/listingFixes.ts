// Fixes to single listings made in the admin: a show hidden, or marked sold out or cancelled
// (functions/listingFixLogic.js). The app applies them itself as it builds a list, because
// Ticketmaster's shows are fetched by each visitor's browser and never stored.

import { Timestamp, collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/services/firebase/config';
import type { EventData } from '@/types';

export interface ListingFix {
  eventId: string;
  regionId: string;
  hidden: boolean;
  soldOut: boolean;
  cancelled: boolean;
  reason: string;
  /** A few facts of the show, so the admin can list it without looking it up. */
  show: { title: string; venueName: string; start: Date };
}

const FRESH_MS = 10 * 60 * 1000;
let loaded: { at: number; fixes: Promise<Map<string, ListingFix>> } | null = null;
const listeners = new Set<() => void>();

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** One stored fix as the app uses it, or null if it is not one. */
export function toFix(eventId: string, data: Record<string, unknown>): ListingFix | null {
  const show = (data.show ?? {}) as Record<string, unknown>;
  const start = show.start instanceof Timestamp ? show.start.toDate() : null;
  if (!start) return null;
  return {
    eventId,
    regionId: text(data.regionId),
    hidden: data.hidden === true,
    soldOut: data.soldOut === true,
    cancelled: data.cancelled === true,
    reason: text(data.reason),
    show: { title: text(show.title), venueName: text(show.venueName), start },
  };
}

/** Every fix still in force, by the show's app id. Kept for ten minutes; empty if they cannot be read. */
export function loadListingFixes(): Promise<Map<string, ListingFix>> {
  if (loaded && Date.now() - loaded.at < FRESH_MS) return loaded.fixes;
  const fixes = getDocs(query(collection(db, 'eventFixes'), where('until', '>=', Timestamp.now())))
    .then((snap) => new Map(snap.docs.flatMap((d) => { const fix = toFix(d.id, d.data()); return fix ? [[d.id, fix] as const] : []; })))
    .catch(() => {
      loaded = null; // try again next time
      return new Map<string, ListingFix>();
    });
  loaded = { at: Date.now(), fixes };
  return fixes;
}

/** Forget what was loaded, after an admin changes a fix, so every list shows the change. */
export function forgetListingFixes(): void {
  loaded = null;
  for (const listener of listeners) listener();
}

/** Be told when the fixes change in this tab. Returns the function that stops it. */
export function onListingFixesChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** A show as its fix has it: marked sold out or cancelled. A hidden show is left to `applyFixes`. */
export function applyFix(event: EventData, fix: ListingFix | undefined): EventData {
  if (!fix || (!fix.soldOut && !fix.cancelled)) return event;
  return {
    ...event,
    ...(fix.soldOut ? { soldOut: true } : {}),
    ...(fix.cancelled ? { status: 'cancelled' as const } : {}),
  };
}

/** A list with hidden shows taken out and the rest as their fixes have them. Unchanged when there are none. */
export function applyFixes(events: EventData[], fixes: ReadonlyMap<string, ListingFix>): EventData[] {
  if (fixes.size === 0) return events;
  return events.filter((e) => !fixes.get(e.id)?.hidden).map((e) => applyFix(e, fixes.get(e.id)));
}
