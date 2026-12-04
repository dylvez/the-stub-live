import { describe, expect, it } from 'vitest';
import { ticketButtonLabel, ticketLinksFromTm } from './ticketOutlets';

const tm = 'https://www.ticketmaster.com/event/Z7r9jZ1A7Pte3';

describe('which ticket link a Ticketmaster show gets', () => {
  it('sends resale-listed shows to the venue\'s box office, with resale second', () => {
    expect(ticketLinksFromTm(tm, [
      { url: 'https://www.thenationalva.com/', type: 'venueBoxOffice' },
      { url: tm, type: 'tmMarketPlace' },
    ])).toEqual({ ticketUrl: 'https://www.thenationalva.com/', resaleUrl: tm });
  });

  it('says so when resale is the only way in', () => {
    const links = ticketLinksFromTm(tm, [{ url: tm, type: 'tmMarketPlace' }]);
    expect(links).toEqual({ ticketUrl: tm, ticketIsResale: true });
    expect(ticketButtonLabel(links)).toBe('Resale tickets');
  });

  it('leaves Ticketmaster\'s own sales alone', () => {
    expect(ticketLinksFromTm(tm, undefined)).toEqual({ ticketUrl: tm });
    expect(ticketButtonLabel({})).toBe('Tickets');
  });

  it('ignores a box office link that is not a web address', () => {
    expect(ticketLinksFromTm(tm, [
      { url: 'javascript:alert(1)', type: 'venueBoxOffice' },
      { url: tm, type: 'tmMarketPlace' },
    ])).toEqual({ ticketUrl: tm, ticketIsResale: true });
  });
});
