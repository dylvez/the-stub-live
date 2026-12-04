// Ticketmaster lists most Richmond shows through its resale market ("tmMarketPlace"), not as a
// first-hand sale. Its own resale page says so: the market "is not the primary ticket provider",
// and prices can be above face value. When Ticketmaster also names the venue's box office, that
// is where the Tickets button should go, with resale offered second and named as resale.

export interface TmOutlet {
  url: string;
  type: string;
}

export interface TicketLinks {
  /** Where the Tickets button goes. */
  ticketUrl?: string;
  /** True when ticketUrl itself is a resale market. */
  ticketIsResale?: boolean;
  /** Ticketmaster's resale page, when the button goes somewhere better. */
  resaleUrl?: string;
}

function safe(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** The ticket links for one Ticketmaster event, from its url and outlets. */
export function ticketLinksFromTm(url: string | undefined, outlets: TmOutlet[] | undefined): TicketLinks {
  const boxOffice = safe(outlets?.find((o) => o.type === 'venueBoxOffice')?.url);
  const market = safe(outlets?.find((o) => o.type === 'tmMarketPlace')?.url);
  if (!market) return { ticketUrl: safe(url) };
  if (boxOffice) return { ticketUrl: boxOffice, resaleUrl: market };
  return { ticketUrl: market, ticketIsResale: true };
}

/** What the Tickets button says. */
export function ticketButtonLabel(event: { ticketIsResale?: boolean } | undefined): string {
  return event?.ticketIsResale ? 'Resale tickets' : 'Tickets';
}
