import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ChevronRight } from 'lucide-react';
import { listRegions } from '@/services/firebase/admin';
import type { Region } from '@/types/admin';
import { useAdmin } from './useAdmin';

/** The admin's front page: the regions this person looks after. */
export function AdminHomePage(): React.JSX.Element {
  const { admin } = useAdmin();
  const [regions, setRegions] = useState<Region[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!admin) return;
    let cancelled = false;
    listRegions(admin)
      .then((found) => { if (!cancelled) setRegions(found); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [admin]);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-4 text-stub-text">
      <Helmet><title>Admin — The Stub Live</title></Helmet>
      <h1 className="sb-display sb-print text-5xl text-stub-text">Admin</h1>
      <p className="mt-2 text-stub-muted">
        {admin?.role === 'owner' ? 'You are the owner, so you see every region.' : 'You see the regions you look after.'}
        {' '}Nothing here shows anything about the people who use the app.
      </p>

      <h2 className="mt-6 font-display text-lg font-extrabold uppercase text-stub-text">Regions</h2>
      {admin?.role === 'owner' && (
        <p className="mt-2">
          <Link to="/admin/regions/new" className="inline-flex min-h-11 items-center justify-center rounded-md border-2 border-stub-text px-4 text-sm font-semibold text-stub-text hover:bg-stub-surface-hover">
            Add a region
          </Link>
        </p>
      )}
      {failed ? (
        <p role="alert" className="mt-2 text-stub-coral">The regions could not be loaded. Check your connection and reload the page.</p>
      ) : regions === null ? (
        <p role="status" className="mt-2 text-stub-muted">Loading regions…</p>
      ) : regions.length === 0 ? (
        <p className="mt-2 text-stub-muted">
          No regions yet. A region appears here after the venue reader's next run, which happens every 12 hours.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {regions.map((region) => (
            <li key={region.id}>
              <Link
                to={`/admin/${encodeURIComponent(region.id)}`}
                className="flex min-h-11 items-center justify-between gap-3 rounded-lg border-2 border-stub-border-light bg-stub-surface p-4 hover:border-stub-text hover:bg-stub-surface-hover"
              >
                <span>
                  <span className="block font-semibold text-stub-text">{region.name}{region.state ? `, ${region.state}` : ''}</span>
                  <span className="mt-0.5 block font-mono text-xs text-stub-muted">
                    {region.status === 'live' ? 'Live' : 'Draft'}
                    {region.radiusMiles ? ` · ${region.radiusMiles} miles around the centre` : ''}
                    <span className="sr-only">. Open its pages.</span>
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-stub-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
