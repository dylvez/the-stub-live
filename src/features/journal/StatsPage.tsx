import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth } from '@/contexts/AuthContext';
import { BarChart } from './charts/BarChart';
import { ChartFrame } from './charts/ChartFrame';
import { CityMap } from './charts/CityMap';
import { ColumnChart, type Column } from './charts/ColumnChart';
import { SectionTabs } from './components/SectionTabs';
import { facetsOf } from './lib/filters';
import { formatDay, formatShowDate, plural } from './lib/format';
import { computeStats, monthName, showsInView, type Home, type Ranked } from './lib/stats';
import { useMyStubs } from './useMyStubs';

const control = 'min-h-11 w-full rounded-lg border bg-stub-surface px-3 text-base text-stub-text';
const fieldLabel = 'mb-1 block font-mono text-xs uppercase tracking-wider text-stub-muted';

const tableRows = (rows: Ranked[]): [string, number][] => rows.map((r) => [r.label, r.count]);

/** The numbers behind the archive: tiles, then charts, each with its table. */
export function StatsPage(): React.JSX.Element {
  const id = useId();
  const { userData } = useAuth();
  const { stubs, loading, error } = useMyStubs();
  const [year, setYear] = useState('all');
  const [person, setPerson] = useState('all');

  // Home is the city on the profile. It anchors the map and the "out of town" count.
  const homeCity = userData?.location?.city;
  const homeState = userData?.location?.state;
  const homeLat = userData?.location?.lat;
  const homeLng = userData?.location?.lng;
  const home = useMemo<Home | null>(
    () => (homeCity && typeof homeLat === 'number' && typeof homeLng === 'number'
      ? { city: homeCity, state: homeState, lat: homeLat, lng: homeLng }
      : null),
    [homeCity, homeState, homeLat, homeLng],
  );
  const attended = useMemo(() => stubs.filter((s) => s.status !== 'going'), [stubs]);
  const facets = useMemo(() => facetsOf(attended), [attended]);
  const shows = useMemo(() => showsInView(stubs, { year, person }), [stubs, year, person]);
  const stats = useMemo(() => computeStats(shows, home), [shows, home]);

  const months: Column[] = stats.byMonth.map((m, i) => {
    const [y, mo] = m.month.split('-').map(Number);
    const firstOfYear = mo === 1 || i === 0;
    return {
      label: monthName(m.month).charAt(0),
      long: monthName(m.month, 'long'),
      value: m.count,
      tick: firstOfYear,
      tick2: firstOfYear ? String(y) : undefined,
    };
  });
  const near = stats.cities.filter((c) => c.geo && !c.far);
  const far = stats.cities.filter((c) => c.far);
  const unplaced = stats.cities.filter((c) => !c.geo);
  const listed = (cities: typeof far): string => cities.map((c) => `${c.label} (${c.count})`).join(' · ');

  const tiles: { label: string; value: string; note?: string; words?: boolean }[] = [
    { label: 'Shows', value: String(stats.count), note: stats.firstDay ? `Since ${formatDay(stats.firstDay, 'short')}` : undefined },
    { label: 'Artists', value: String(stats.artists) },
    { label: 'Venues', value: String(stats.venues) },
    stats.busiestMonth
      ? { label: 'Busiest month', value: monthName(stats.busiestMonth.month), note: plural(stats.busiestMonth.count, 'show'), words: true }
      : { label: 'Busiest month', value: 'None yet', words: true },
    stats.mostSeen
      ? { label: 'Most seen', value: stats.mostSeen.artist, note: plural(stats.mostSeen.count, 'time'), words: true }
      : { label: 'Most seen', value: 'No repeats', note: 'in view', words: true },
    stats.longestGap
      ? { label: 'Longest gap', value: plural(stats.longestGap.days, 'day'), note: `${formatShowDate(stats.longestGap.from, 'short')} to ${formatShowDate(stats.longestGap.to, 'short')}`, words: true }
      : { label: 'Longest gap', value: 'None yet', words: true },
    stats.outOfTown
      ? { label: 'Out of town', value: String(stats.outOfTown.count), note: `${stats.outOfTown.percent}% of shows` }
      : { label: 'Out of town', value: 'Unknown', note: 'No home city set', words: true },
    stats.averageRating
      ? { label: 'Average rating', value: `${stats.averageRating.value} of 5`, note: `${plural(stats.averageRating.rated, 'show')} rated`, words: true }
      : { label: 'Average rating', value: 'None yet', note: 'No shows rated', words: true },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-4">
      <Helmet><title>Stats — Showbook — The Stub Live</title></Helmet>

      <header className="mb-3">
        <h1 className="sb-display sb-print text-6xl text-stub-text">By the numbers</h1>
        <p className="mt-2 text-sm text-stub-muted">Where the nights out went. Every chart has a table version under it.</p>
      </header>

      <SectionTabs />

      {loading && <p role="status" className="py-16 text-center text-stub-muted">Loading your shows…</p>}

      {!loading && error && (
        <p role="alert" className="mt-6 rounded-lg border border-stub-coral p-4 text-stub-coral">
          {error} Check your connection and reload the page.
        </p>
      )}

      {!loading && !error && attended.length === 0 && (
        <div className="py-16 text-center">
          <h2 className="font-display text-3xl font-extrabold uppercase text-stub-text">Nothing to count yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-stub-muted">Add a show you went to and the numbers start here.</p>
          <Link to="/create" className="mt-6 inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim">
            Add a show
          </Link>
        </div>
      )}

      {!loading && !error && attended.length > 0 && (
        <>
          <form aria-label="Filter the stats" onSubmit={(e) => e.preventDefault()} className="mt-4 grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,12rem)_1fr]">
            <div>
              <label htmlFor={`${id}-year`} className={fieldLabel}>Year</label>
              <select id={`${id}-year`} value={year} onChange={(e) => setYear(e.target.value)} className={control}>
                <option value="all">All years</option>
                {facets.years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-person`} className={fieldLabel}>Who came</label>
              <select id={`${id}-person`} value={person} onChange={(e) => setPerson(e.target.value)} className={control}>
                <option value="all">Anyone</option>
                {facets.people.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <p role="status" className="font-mono text-sm text-stub-muted sm:pb-3">{plural(stats.count, 'show')} in view</p>
          </form>

          {stats.count === 0 ? (
            <p className="py-12 text-center text-stub-muted">No shows match those filters.</p>
          ) : (
            <>
              <dl className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
                {tiles.map((tile) => (
                  <div key={tile.label} className="flex min-w-0 flex-col rounded-lg border-2 border-stub-text bg-stub-surface p-3">
                    <dt className="font-mono text-xs uppercase tracking-wider text-stub-muted">{tile.label}</dt>
                    <dd className="mt-1 min-w-0">
                      <span className={`block break-words font-bold text-stub-text ${tile.words ? 'text-xl leading-tight' : 'text-3xl'}`}>{tile.value}</span>
                      {tile.note && <span className="mt-0.5 block text-sm text-stub-muted">{tile.note}</span>}
                    </dd>
                  </div>
                ))}
              </dl>

              {!home && (
                <p className="mt-3 rounded-lg border border-dashed border-stub-border-light p-3 text-sm text-stub-muted">
                  Set a home city in your profile to see how many shows were out of town, and lines from home on the map.
                </p>
              )}

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <ChartFrame
                  wide
                  title="Shows by month"
                  description="How many shows each month. The busiest month is marked and has its number above it."
                  table={{ columns: ['Month', 'Shows'], rows: stats.byMonth.map((m) => [monthName(m.month), m.count]) }}
                >
                  {(ids) => <ColumnChart data={months} unit="show" highlightMax every={months.length > 30 ? 3 : 1} {...ids} />}
                </ChartFrame>

                <ChartFrame
                  wide
                  title="Where"
                  description={home
                    ? `Shows by city, with a line from ${home.city} to each. A bigger dot means more shows.`
                    : 'Shows by city. A bigger dot means more shows.'}
                  table={{ columns: ['City', 'Shows'], rows: stats.cities.map((c) => [c.label, c.count]) }}
                >
                  {(ids) => (
                    <>
                      <CityMap cities={near} home={home} {...ids} />
                      {far.length > 0 && <p className="mt-1 text-sm text-stub-muted">Farther afield: {listed(far)}</p>}
                      {unplaced.length > 0 && <p className="mt-1 text-sm text-stub-muted">Not on the map: {listed(unplaced)}</p>}
                    </>
                  )}
                </ChartFrame>

                <ChartFrame title="Genres" description="Shows per genre." table={{ columns: ['Genre', 'Shows'], rows: tableRows(stats.genres) }}>
                  {(ids) => <BarChart rows={stats.genres} unit="show" {...ids} />}
                </ChartFrame>

                <ChartFrame title="Venues" description="The venues with the most shows." table={{ columns: ['Venue', 'Shows'], rows: tableRows(stats.venuesRanked) }}>
                  {(ids) => <BarChart rows={stats.venuesRanked} unit="show" {...ids} />}
                </ChartFrame>

                <ChartFrame
                  title="Night of the week"
                  description="Which nights the shows fell on."
                  table={{ columns: ['Night', 'Shows'], rows: stats.weekdays.map((d) => [d.long, d.count]) }}
                >
                  {(ids) => <ColumnChart data={stats.weekdays.map((d) => ({ label: d.label, long: d.long, value: d.count }))} unit="show" highlightMax {...ids} />}
                </ChartFrame>

                <ChartFrame
                  title="Time between shows"
                  description="Days from one show to the next. Festival sets make the “same day” column."
                  table={{ columns: ['Gap', 'Times'], rows: stats.gaps.map((g) => [g.label, g.count]) }}
                >
                  {(ids) => (
                    <ColumnChart
                      data={stats.gaps.map((g) => ({ label: g.label.replace(' days', '').replace(' or more', '+').replace(' to ', '–'), long: g.label, value: g.count }))}
                      unit="time"
                      {...ids}
                    />
                  )}
                </ChartFrame>

                {stats.people.length > 0 && (
                  <ChartFrame title="Who came along" description="Shows each person was at with you." table={{ columns: ['Person', 'Shows'], rows: tableRows(stats.people) }}>
                    {(ids) => <BarChart rows={stats.people} unit="show" {...ids} />}
                  </ChartFrame>
                )}

                {stats.highlights.length > 0 && (
                  <ChartFrame title="Highlights" description="The highlight moments you marked most often." table={{ columns: ['Highlight', 'Shows'], rows: tableRows(stats.highlights) }}>
                    {(ids) => <BarChart rows={stats.highlights} unit="show" {...ids} />}
                  </ChartFrame>
                )}

                <section aria-labelledby={`${id}-repeats`} className="min-w-0 rounded-lg border-2 border-stub-text bg-stub-surface p-4">
                  <h2 id={`${id}-repeats`} className="font-display text-2xl font-extrabold uppercase text-stub-text">Seen more than once</h2>
                  <p className="mt-1 text-sm text-stub-muted">Artists you saw at two or more shows, counting double bills.</p>
                  {stats.repeats.length > 0 ? (
                    <ul className="mt-3 divide-y divide-stub-border">
                      {stats.repeats.map((r) => (
                        <li key={r.artist} className="flex items-baseline justify-between gap-3 py-1.5">
                          <span className="min-w-0 break-words text-stub-text">{r.artist}</span>
                          <span className="shrink-0 font-mono text-sm text-stub-muted">{plural(r.count, 'show')}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm text-stub-muted">No repeats in this view.</p>
                  )}
                </section>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
