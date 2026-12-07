import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth } from '@/contexts/AuthContext';
import type { StubRecord } from '@/types';
import { AcceptedNote } from './components/AcceptedNote';
import { SectionTabs } from './components/SectionTabs';
import { ShowFilters } from './components/ShowFilters';
import { countArtists } from './lib/artists';
import { stubShowDate, toIsoDay } from './lib/dates';
import { findFestivals } from './lib/festival';
import { NO_FILTERS, activeFilterCount, facetsOf, filterStubs, isPastGoing } from './lib/filters';
import { formatShowDate, plural, whereLine } from './lib/format';
import { useMyStubs } from './useMyStubs';
import { CalendarView } from './views/CalendarView';
import { GridView } from './views/GridView';
import { ListView } from './views/ListView';

type ViewName = 'grid' | 'list' | 'calendar';
const VIEWS: { name: ViewName; label: string }[] = [
  { name: 'grid', label: 'Grid' },
  { name: 'list', label: 'List' },
  { name: 'calendar', label: 'Calendar' },
];
const VIEW_KEY = 'stub:shows-view';

function savedView(): ViewName {
  try {
    const value = localStorage.getItem(VIEW_KEY);
    if (value === 'grid' || value === 'list' || value === 'calendar') return value;
  } catch {
    // Storage can be blocked; fall through to the default.
  }
  return 'grid';
}

const primaryLink = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim';

/** The archive: every show the signed-in user has recorded, as a grid, a table or a calendar. */
export function ShowsPage(): React.JSX.Element {
  const { user } = useAuth();
  const { stubs, loading, error } = useMyStubs();
  const location = useLocation();
  // "See their shows" on the People page opens the Showbook narrowed to one person.
  const [filters, setFilters] = useState(() => {
    const person = (location.state as { person?: string } | null)?.person;
    return typeof person === 'string' && person ? { ...NO_FILTERS, person } : NO_FILTERS;
  });
  const [view, setView] = useState<ViewName>(savedView);

  const today = useMemo(() => new Date(), []);
  const facets = useMemo(() => facetsOf(stubs), [stubs]);
  const festivals = useMemo(() => findFestivals(stubs), [stubs]);
  const filtered = useMemo(() => filterStubs(stubs, filters), [stubs, filters]);
  const pastGoing = useMemo(() => stubs.filter((s) => isPastGoing(s, today)), [stubs, today]);

  const tiles = useMemo(() => ({
    shows: stubs.length,
    artists: countArtists(stubs.map((s) => s.artistName)).length,
    venues: new Set(stubs.map((s) => s.venueName.trim().toLowerCase()).filter(Boolean)).size,
  }), [stubs]);

  const onThisDay = useMemo(() => {
    const monthDay = toIsoDay(today).slice(5);
    const thisYear = String(today.getFullYear());
    return stubs.filter((s) => {
      const day = stubShowDate(s);
      return day.slice(5) === monthDay && day.slice(0, 4) !== thisYear && s.status !== 'going';
    });
  }, [stubs, today]);

  function chooseView(next: ViewName): void {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Not remembered this time; the view still changes.
    }
  }

  // A show marked "going" whose day has passed opens the capture form, not its page.
  const linkFor = (stub: StubRecord): { to: string; note?: string } => (isPastGoing(stub, today)
    ? { to: `/create?editId=${encodeURIComponent(stub.id)}`, note: 'How was it? Capture it' }
    : { to: `/stub/${encodeURIComponent(stub.id)}` });

  const narrowed = filters.query.trim() !== '' || activeFilterCount(filters) > 0;
  const resultLine = narrowed
    ? `Showing ${filtered.length} of ${plural(stubs.length, 'show')}`
    : plural(stubs.length, 'show');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-4">
      <Helmet><title>Showbook — The Stub Live</title></Helmet>

      <header className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="sb-display sb-print text-6xl text-stub-text">Showbook</h1>
          <p className="mt-2 text-sm text-stub-muted">Every show you were at.</p>
        </div>
        <Link to="/create" className={primaryLink}>Add a show</Link>
      </header>

      <SectionTabs />

      {!loading && user && <AcceptedNote stubs={stubs} uid={user.uid} />}

      {loading && <p role="status" className="py-16 text-center text-stub-muted">Loading your shows…</p>}

      {!loading && error && (
        <p role="alert" className="mt-6 rounded-lg border border-stub-coral p-4 text-stub-coral">
          {error} Check your connection and reload the page.
        </p>
      )}

      {!loading && !error && stubs.length === 0 && (
        <div className="py-16 text-center">
          <h2 className="font-display text-3xl font-extrabold uppercase text-stub-text">No shows yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-stub-muted">
            After your next show, add it here to keep the night. Your collection starts with one.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to="/create" className={primaryLink}>Add your first show</Link>
            <Link to="/stubs/import" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover">
              Bring in your past shows
            </Link>
          </div>
        </div>
      )}

      {!loading && !error && stubs.length > 0 && (
        <>
          <dl className="mt-4 grid grid-cols-3 gap-2">
            {([['Shows', tiles.shows], ['Artists', tiles.artists], ['Venues', tiles.venues]] as const).map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse rounded-lg border-2 border-stub-text bg-stub-surface p-3">
                <dt className="font-mono text-xs uppercase tracking-wider text-stub-muted">{label}</dt>
                <dd className="text-3xl font-bold text-stub-text">{value}</dd>
              </div>
            ))}
          </dl>

          {pastGoing.length > 0 && (
            <section aria-labelledby="capture-heading" className="mt-4 rounded-lg border-l-4 border-stub-amber bg-stub-surface p-3">
              <h2 id="capture-heading" className="font-semibold text-stub-text">
                {pastGoing.length === 1
                  ? `You went to ${pastGoing[0].artistName}. How was it?`
                  : `${pastGoing.length} shows have happened. How were they?`}
              </h2>
              <ul className="mt-2 space-y-1">
                {pastGoing.map((stub) => (
                  <li key={stub.id}>
                    <Link
                      to={`/create?editId=${encodeURIComponent(stub.id)}`}
                      className="inline-flex min-h-11 items-center font-medium text-stub-amber underline underline-offset-4"
                    >
                      Capture {stub.artistName} at {stub.venueName}, {formatShowDate(stub, 'monthDay')}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {onThisDay.length > 0 && (
            <section aria-labelledby="on-this-day" className="mt-4 rounded-lg border border-stub-border bg-stub-surface p-3">
              <h2 id="on-this-day" className="font-mono text-xs uppercase tracking-wider text-stub-amber">On this day</h2>
              <ul className="mt-1">
                {onThisDay.map((stub) => (
                  <li key={stub.id}>
                    <Link to={`/stub/${encodeURIComponent(stub.id)}`} className="flex min-h-11 flex-col justify-center rounded-md hover:bg-stub-surface-hover">
                      <span className="font-semibold text-stub-text">{stub.artistName}</span>
                      <span className="text-sm text-stub-muted">{whereLine(stub)}, {formatShowDate(stub, 'short')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="mt-5 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-80">
              <ShowFilters filters={filters} facets={facets} onChange={setFilters} resultLine={resultLine} />
            </div>
            <div role="group" aria-label="View" className="flex overflow-hidden rounded-lg border border-stub-border-light">
              {VIEWS.map(({ name, label }) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={view === name}
                  onClick={() => chooseView(name)}
                  className={`min-h-11 px-4 text-sm font-medium ${view === name ? 'bg-stub-amber text-stub-bg' : 'bg-stub-surface text-stub-text hover:bg-stub-surface-hover'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-stub-muted">No shows match.</p>
              <button
                type="button"
                onClick={() => setFilters(NO_FILTERS)}
                className="mt-2 inline-flex min-h-11 items-center font-medium text-stub-amber underline underline-offset-4"
              >
                Clear search and filters
              </button>
            </div>
          ) : (
            <>
              {view === 'grid' && <GridView stubs={filtered} festivals={festivals} linkFor={linkFor} />}
              {view === 'list' && <ListView stubs={filtered} linkFor={linkFor} />}
              {view === 'calendar' && <CalendarView stubs={filtered} linkFor={linkFor} />}
            </>
          )}
        </>
      )}
    </div>
  );
}
