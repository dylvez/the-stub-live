import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { lookupTicketUrl } from '@/services/ai/ticketLookup';

/**
 * Where to buy tickets for an event with no link of its own, looked up once the event is
 * opened by someone signed in. Feed cards do not use this: a lookup costs money, so it runs for
 * the event a person is looking at, not for every card on the page.
 */
export function useTicketLookup(
  artistName: string | undefined,
  venueName: string | undefined,
  eventDate: Date | undefined,
  existingTicketUrl: string | undefined,
): string | undefined {
  const { user } = useAuth();
  const [foundUrl, setFoundUrl] = useState<string | undefined>(undefined);
  const day = eventDate && !Number.isNaN(eventDate.getTime()) ? eventDate.toISOString().slice(0, 10) : '';

  useEffect(() => {
    if (existingTicketUrl || !user || !artistName || !venueName || !day) return;
    let cancelled = false;
    lookupTicketUrl(artistName, venueName, new Date(`${day}T12:00:00Z`)).then((url) => {
      if (!cancelled && url) setFoundUrl(url);
    });
    return () => { cancelled = true; };
  }, [artistName, venueName, day, existingTicketUrl, user]);

  return existingTicketUrl || foundUrl;
}
