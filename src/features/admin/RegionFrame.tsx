import { useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { NotFound } from '@/components/layout/NotFound';
import { canSee, getRegion } from '@/services/firebase/admin';
import type { AdminRecord, Region } from '@/types/admin';
import { useAdmin } from './useAdmin';

export type RegionTab = 'health' | 'sources' | 'rooms' | 'listings' | 'log' | 'settings';

const TABS: { tab: RegionTab; label: string; path: string; ownerOnly?: boolean }[] = [
  { tab: 'health', label: 'Health', path: '' },
  { tab: 'sources', label: 'Sources', path: '/sources' },
  { tab: 'rooms', label: 'Rooms', path: '/rooms' },
  { tab: 'listings', label: 'Listings', path: '/listings' },
  { tab: 'log', label: 'Log', path: '/log' },
  { tab: 'settings', label: 'Settings', path: '/settings', ownerOnly: true },
];

interface RegionFrameProps {
  /** Which of the region's pages this is. */
  active: RegionTab;
  /** This page's name, for the browser tab: "Sources", "Add a source". */
  pageTitle: string;
  /** What this page is for, as the heading under the tabs. */
  heading: string;
  children: (region: Region, admin: AdminRecord, reload: () => void) => ReactNode;
}

/**
 * The frame every page of one region shares: its name, the links between its pages, and the
 * check that this admin may see it. A region that does not exist, or that this admin is not
 * named on, looks like any unknown page.
 */
export function RegionFrame({ active, pageTitle, heading, children }: RegionFrameProps): React.JSX.Element {
  const { regionId = '' } = useParams<{ regionId: string }>();
  const { admin } = useAdmin();
  const allowed = canSee(admin, regionId);
  const [found, setFound] = useState<{ id: string; region: Region | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    getRegion(regionId)
      .then((region) => { if (!cancelled) { setFound({ id: regionId, region }); setFailed(false); } })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [regionId, allowed, turn]);

  const known = found && found.id === regionId ? found : null;
  if (!admin || !allowed || (known && !known.region)) return <NotFound />;

  const region = known?.region ?? null;
  const title = region ? `${region.name}${region.state ? `, ${region.state}` : ''}` : 'Region';
  const base = `/admin/${encodeURIComponent(regionId)}`;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-4 text-stub-text">
      <Helmet><title>{`${title}: ${pageTitle} — Admin — The Stub Live`}</title></Helmet>
      <nav aria-label="Admin">
        <Link to="/admin" className="inline-flex min-h-11 items-center text-sm text-stub-text underline underline-offset-4">All regions</Link>
      </nav>
      <h1 className="sb-display sb-print break-words text-5xl text-stub-text">{title}</h1>
      {region && region.status !== 'live' && (
        <p className="mt-1 text-sm text-stub-muted">This region is a draft. Nothing in it is in the app yet.</p>
      )}

      <nav aria-label={`Pages for ${title}`} className="mt-3 border-b-2 border-stub-border">
        <ul className="-mb-0.5 flex flex-wrap gap-x-1">
          {TABS.filter((t) => !t.ownerOnly || admin.role === 'owner').map((t) => (
            <li key={t.tab}>
              <Link
                to={`${base}${t.path}`}
                aria-current={t.tab === active ? 'page' : undefined}
                // The page you are on has a line under it; the others have none at all (not a
                // transparent one, which forced-colours mode would draw).
                className={`inline-flex min-h-11 items-center px-3 text-sm font-semibold ${
                  t.tab === active ? 'border-b-2 border-stub-text text-stub-text' : 'pb-0.5 text-stub-muted hover:text-stub-text'
                }`}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <h2 className="mt-4 font-display text-lg font-extrabold uppercase text-stub-text">{heading}</h2>

      {failed ? (
        <p role="alert" className="mt-4 text-stub-coral">This page could not be loaded. Check your connection and reload the page.</p>
      ) : !region ? (
        <p role="status" className="mt-4 text-stub-muted">Loading…</p>
      ) : (
        children(region, admin, () => setTurn((n) => n + 1))
      )}
    </div>
  );
}
