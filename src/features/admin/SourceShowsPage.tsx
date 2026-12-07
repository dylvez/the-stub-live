import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { NotFound } from '@/components/layout/NotFound';
import { getSource, listTrialShows } from '@/services/firebase/admin';
import type { Region, SourceInfo, TrialShow } from '@/types/admin';
import { RegionFrame } from './RegionFrame';
import { STATUS_WORDS } from './lib/forms';

function Shows({ region }: { region: Region }): React.JSX.Element {
  const { sourceId = '' } = useParams<{ sourceId: string }>();
  const [loaded, setLoaded] = useState<{ id: string; source: SourceInfo | null; shows: TrialShow[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getSource(region.id, sourceId), listTrialShows(region.id, sourceId)])
      .then(([source, shows]) => { if (!cancelled) setLoaded({ id: sourceId, source, shows }); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [region.id, sourceId]);

  const sourcesPath = `/admin/${encodeURIComponent(region.id)}/sources`;
  const known = loaded && loaded.id === sourceId ? loaded : null;
  if (failed) return <p role="alert" className="mt-4 text-stub-coral">The shows could not be loaded. Check your connection and reload the page.</p>;
  if (!known) return <p role="status" className="mt-4 text-stub-muted">Loading the shows…</p>;
  if (!known.source) return <NotFound />;

  const { source, shows } = known;
  // The times are shown as the venue's own clock reads, whatever clock this device keeps.
  const when = (show: TrialShow): string => show.start.toLocaleString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
    ...(show.hasTime ? { hour: 'numeric', minute: '2-digit' } : {}),
    timeZone: region.timeZone || undefined,
  });

  return (
    <>
      <p className="mt-2 text-sm text-stub-muted">
        <Link to={sourcesPath} className="inline-flex min-h-6 items-center text-stub-text underline underline-offset-4">Back to the sources</Link>
      </p>
      <h3 className="mt-3 break-words font-display text-xl font-extrabold text-stub-text">{source.label}</h3>
      {source.status === 'live' ? (
        <p className="mt-1 text-stub-text">This source is live, so its shows are in the app and are not listed here.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-stub-muted">
            {STATUS_WORDS[source.status]}. These are the shows the reader found at its last read. Only admins can see them. Times are {region.name}’s.
          </p>
          {shows.length === 0 ? (
            <p className="mt-4 text-stub-text">
              No shows yet. A new source is first read at the reader’s next run, within 12 hours. If it has been read and this is still empty, look at the Health page.
            </p>
          ) : (
            <table className="mt-4 w-full text-left text-sm">
              <caption className="mb-2 text-left font-semibold text-stub-text">{shows.length} {shows.length === 1 ? 'show' : 'shows'}, soonest first</caption>
              <thead>
                <tr className="border-b border-stub-border font-mono text-xs uppercase tracking-wide text-stub-muted">
                  <th scope="col" className="py-1 pr-3 font-semibold">Show</th>
                  <th scope="col" className="py-1 pr-3 font-semibold">When</th>
                  <th scope="col" className="py-1 font-semibold">Room</th>
                </tr>
              </thead>
              <tbody>
                {shows.map((show) => (
                  <tr key={show.id} className="border-b border-stub-border align-top last:border-0">
                    <th scope="row" className="break-words py-1.5 pr-3 font-normal text-stub-text">{show.title}</th>
                    <td className="py-1.5 pr-3 text-stub-text">{when(show)}</td>
                    <td className="py-1.5 text-stub-muted">{show.venueName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  );
}

/** The shows a source has found while it is not live, so an admin can judge it before it is. */
export function SourceShowsPage(): React.JSX.Element {
  return (
    <RegionFrame active="sources" pageTitle="a source's shows" heading="A source’s shows">
      {(region) => <Shows key={region.id} region={region} />}
    </RegionFrame>
  );
}
