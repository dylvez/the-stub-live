import type { StubRecord } from '@/types';
import { parseIsoDay, stubShowDate } from './dates';

type DateStyle = 'card' | 'long' | 'short' | 'monthDay';

const STYLES: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  card: { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' },
  long: { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' },
  short: { month: 'short', day: 'numeric', year: 'numeric' },
  monthDay: { month: 'short', day: 'numeric' },
};

/** A "YYYY-MM-DD" day in words. Returns "Date unknown" for an empty or bad day. */
export function formatDay(day: string, style: DateStyle = 'card'): string {
  const date = parseIsoDay(day);
  if (Number.isNaN(date.getTime())) return 'Date unknown';
  return date.toLocaleDateString('en-US', STYLES[style]);
}

/** The stub's show day in words. */
export function formatShowDate(stub: Pick<StubRecord, 'showDate' | 'date'>, style: DateStyle = 'card'): string {
  return formatDay(stubShowDate(stub), style);
}

/** "Richmond, VA", "London, GB", or "" when the stub has no city. */
export function cityLine(stub: Pick<StubRecord, 'city' | 'state' | 'country'>): string {
  if (!stub.city) return '';
  const region = stub.state || (stub.country && stub.country !== 'US' ? stub.country : '');
  return region ? `${stub.city}, ${region}` : stub.city;
}

/** "The National · Richmond, VA" */
export function whereLine(stub: Pick<StubRecord, 'venueName' | 'city' | 'state' | 'country'>): string {
  return [stub.venueName, cityLine(stub)].filter(Boolean).join(' · ');
}

/** "1 show", "3 shows" */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** A small stable number from a string, for picking a card layout that never changes. */
export function hashOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
