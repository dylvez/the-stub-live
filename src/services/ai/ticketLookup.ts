import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '@/services/firebase/config';

/** Answers already given in this visit, so an event is asked about once. */
const ticketUrlCache = new Map<string, string | null>();

const findTicketUrlFn = httpsCallable<{ artistName: string; venueName: string; eventDate: string }, { url: string | null }>(functions, 'findTicketUrl');

/**
 * Where to buy tickets for one event that came without a link, found by this app's function
 * (which holds the search key and counts each person's lookups). Signed-in people only; null
 * when there is none, or when the lookup is not possible.
 */
export async function lookupTicketUrl(artistName: string, venueName: string, eventDate: Date): Promise<string | null> {
  if (!auth.currentUser || Number.isNaN(eventDate.getTime())) return null;
  const day = eventDate.toISOString().slice(0, 10);
  const key = `${artistName}|${venueName}|${day}`.toLowerCase();
  if (ticketUrlCache.has(key)) return ticketUrlCache.get(key) ?? null;
  try {
    const result = await findTicketUrlFn({ artistName, venueName, eventDate: day });
    const url = typeof result.data.url === 'string' && /^https?:\/\//i.test(result.data.url) ? result.data.url : null;
    ticketUrlCache.set(key, url);
    return url;
  } catch (err) {
    console.warn('Ticket lookup failed:', err);
    return null;
  }
}
