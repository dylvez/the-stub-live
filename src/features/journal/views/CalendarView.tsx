import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StubRecord } from '@/types';
import { stubShowDate, toIsoDay } from '../lib/dates';
import { formatDay, plural, whereLine } from '../lib/format';

interface CalendarViewProps {
  stubs: StubRecord[];
  linkFor: (stub: StubRecord) => { to: string; note?: string };
}

const WEEKDAYS = [
  ['Sun', 'Sunday'], ['Mon', 'Monday'], ['Tue', 'Tuesday'], ['Wed', 'Wednesday'],
  ['Thu', 'Thursday'], ['Fri', 'Friday'], ['Sat', 'Saturday'],
] as const;

const monthKey = (year: number, month: number): string => `${year}-${String(month + 1).padStart(2, '0')}`;

/**
 * One month at a time. Days with shows are buttons named in full ("Saturday, August 1, 2026,
 * 3 shows"); pressing one lists that day's shows underneath.
 */
export function CalendarView({ stubs, linkFor }: CalendarViewProps): React.JSX.Element {
  const byDay = useMemo(() => {
    const map = new Map<string, StubRecord[]>();
    for (const stub of stubs) {
      const day = stubShowDate(stub);
      if (!day) continue;
      const list = map.get(day);
      if (list) list.push(stub);
      else map.set(day, [stub]);
    }
    return map;
  }, [stubs]);

  const today = toIsoDay(new Date());
  // Start on the month of the newest show that is not in the future, so the page is not empty.
  const startMonth = useMemo(() => {
    const days = Array.from(byDay.keys()).sort();
    const latest = days.filter((d) => d <= today).pop() ?? days[0] ?? today;
    return latest.slice(0, 7);
  }, [byDay, today]);
  const [month, setMonth] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  const shown = month ?? startMonth;
  const year = Number(shown.slice(0, 4));
  const monthIndex = Number(shown.slice(5, 7)) - 1;
  const monthName = new Date(year, monthIndex, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const leadingBlanks = new Date(year, monthIndex, 1).getDay();

  const cells: (number | null)[] = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));

  const inMonth = Array.from(byDay.entries()).filter(([day]) => day.startsWith(shown));
  const showCount = inMonth.reduce((n, [, list]) => n + list.length, 0);
  const venueCount = new Set(inMonth.flatMap(([, list]) => list.map((s) => s.venueName))).size;
  const selectedStubs = selectedDay ? byDay.get(selectedDay) ?? [] : [];

  function move(by: number): void {
    const next = new Date(year, monthIndex + by, 1);
    setMonth(monthKey(next.getFullYear(), next.getMonth()));
    setSelectedDay(null);
  }

  const navButton = 'inline-flex min-h-11 items-center rounded-lg border border-stub-border-light px-3 text-sm font-medium text-stub-text hover:bg-stub-surface-hover';

  return (
    <section aria-labelledby="calendar-month" className="mt-2">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="calendar-month" aria-live="polite" className="sb-display order-first basis-full text-center text-3xl text-stub-text sm:order-none sm:basis-auto">{monthName}</h2>
        <button type="button" onClick={() => move(-1)} className={`${navButton} sm:order-first`}>
          <span aria-hidden="true">←&nbsp;</span>Previous<span className="sr-only"> month</span>
        </button>
        <button type="button" onClick={() => move(1)} className={navButton}>
          Next<span className="sr-only"> month</span><span aria-hidden="true">&nbsp;→</span>
        </button>
      </div>

      <p className="mb-3 text-center text-sm text-stub-muted">
        {showCount === 0 ? 'No shows this month.' : `${plural(showCount, 'show')} at ${plural(venueCount, 'venue')} this month.`}
      </p>

      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">{monthName}. Days with shows are buttons.</caption>
        <thead>
          <tr>
            {WEEKDAYS.map(([short, long]) => (
              <th key={short} scope="col" className="border-b border-stub-border py-2 text-center font-mono text-xs uppercase tracking-wider text-stub-muted">
                <abbr title={long} className="no-underline">{short}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w}>
              {week.map((dayNumber, i) => {
                if (dayNumber === null) return <td key={i} className="border border-stub-border" />;
                const day = `${shown}-${String(dayNumber).padStart(2, '0')}`;
                const dayStubs = byDay.get(day) ?? [];
                const isToday = day === today;
                const isSelected = day === selectedDay;
                const base = 'flex h-16 w-full flex-col items-start gap-0.5 p-1 text-left sm:h-20';
                return (
                  <td key={i} className="border border-stub-border p-0 align-top" aria-current={isToday ? 'date' : undefined}>
                    {dayStubs.length > 0 ? (
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedDay(isSelected ? null : day)}
                        className={`${base} ${isSelected ? 'bg-stub-amber text-stub-bg' : 'bg-stub-surface text-stub-text hover:bg-stub-surface-hover'}`}
                      >
                        {/* The button's name is everything on it: the full date for screen readers,
                            then the words a sighted person sees, so voice control can use either. */}
                        <span aria-hidden="true" className={`text-sm font-bold ${isToday ? 'underline underline-offset-2' : ''}`}>{dayNumber}</span>
                        <span className="sr-only">{formatDay(day, 'long')}{isToday ? ', today' : ''}, {plural(dayStubs.length, 'show')}: </span>
                        <span className="w-full truncate text-xs font-medium">{dayStubs[0].artistName}</span>
                        {dayStubs.length > 1 && <span className="text-xs">+{dayStubs.length - 1} more</span>}
                      </button>
                    ) : (
                      <span className={`${base} text-stub-muted`}>
                        <span className={`text-sm ${isToday ? 'font-bold text-stub-text underline underline-offset-2' : ''}`}>{dayNumber}</span>
                        {isToday && <span className="sr-only">Today</span>}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <div aria-live="polite" className="mt-4">
        {selectedDay && (
          <section aria-labelledby="calendar-day">
            <h3 id="calendar-day" className="mb-2 font-mono text-sm text-stub-muted">{formatDay(selectedDay, 'long')}</h3>
            <ul className="space-y-2">
              {selectedStubs.map((stub) => (
                <li key={stub.id}>
                  <Link
                    to={linkFor(stub).to}
                    className="flex min-h-11 flex-col justify-center rounded-lg border border-stub-border bg-stub-surface px-3 py-2 hover:bg-stub-surface-hover"
                  >
                    <span className="font-semibold text-stub-text">{stub.artistName}</span>
                    <span className="text-sm text-stub-muted">{whereLine(stub)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}
