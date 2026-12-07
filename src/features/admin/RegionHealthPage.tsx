import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { listRuns, listSources } from '@/services/firebase/admin';
import type { SourceInfo, SourceRun } from '@/types/admin';
import { ago, healthOf, mostUrgentFirst, summaryOf, type HealthState, type SourceHealth } from './lib/health';
import { RegionFrame } from './RegionFrame';
import { STATUS_WORDS } from './lib/forms';

interface Loaded {
  sources: { source: SourceInfo; runs: SourceRun[] }[];
  at: Date;
}

const STATE_WORDS: Record<HealthState, string> = {
  working: 'Working',
  look: 'Needs a look',
  failed: 'Last read failed',
  never: 'Not read yet',
};

/** The state in words, with an icon beside it. Colour is never the only sign. */
function StateLabel({ state }: { state: HealthState }): React.JSX.Element {
  const Icon = state === 'working' ? CheckCircle2 : state === 'look' ? AlertTriangle : state === 'failed' ? XCircle : Clock;
  const colour = state === 'working' ? 'text-stub-green' : state === 'failed' ? 'text-stub-coral' : state === 'look' ? 'text-stub-amber' : 'text-stub-muted';
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wide ${colour}`}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      {STATE_WORDS[state]}
    </span>
  );
}

const when = (date: Date): string => date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function SourceSection({ source, health, now }: { source: SourceInfo; health: SourceHealth; now: Date }): React.JSX.Element {
  const headingId = useId();
  return (
    <article aria-labelledby={headingId} className="rounded-lg border-2 border-stub-border-light bg-stub-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id={headingId} className="break-words font-display text-xl font-extrabold text-stub-text">{source.label}</h3>
        <StateLabel state={health.state} />
      </div>
      {source.status !== 'live' && (
        <p className="mt-1 text-sm text-stub-muted">
          {STATUS_WORDS[source.status]}: {source.status === 'paused' ? 'it is not being read, so no new reads are expected.' : 'its shows are not in the app yet.'}
        </p>
      )}

      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-stub-muted">Last read</dt>
        <dd className="text-stub-text">{health.lastRead ? `${ago(health.lastRead, now)} (${when(health.lastRead)})` : 'Never'}</dd>
        {health.lastGood && health.lastRead && health.lastGood.getTime() !== health.lastRead.getTime() && (
          <>
            <dt className="text-stub-muted">Last worked</dt>
            <dd className="text-stub-text">{ago(health.lastGood, now)} ({when(health.lastGood)})</dd>
          </>
        )}
        <dt className="text-stub-muted">{health.state === 'failed' ? 'Shows still listed' : 'Shows found'}</dt>
        <dd className="text-stub-text">
          {health.shows === null ? 'None yet' : health.shows}
          {health.earlier.length > 0 && <span className="text-stub-muted"> · earlier reads: {health.earlier.join(', ')}</span>}
        </dd>
      </dl>

      {health.warnings.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-stub-text">
          {health.warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      )}

      {health.rooms.length > 1 && (
        <table className="mt-3 w-full text-left text-sm">
          <caption className="sr-only">Shows found for each room on {source.label}</caption>
          <thead>
            <tr className="border-b border-stub-border font-mono text-xs uppercase tracking-wide text-stub-muted">
              <th scope="col" className="py-1 pr-3 font-semibold">Room</th>
              <th scope="col" className="py-1 pr-3 font-semibold">Shows</th>
              <th scope="col" className="py-1 font-semibold">Usually</th>
            </tr>
          </thead>
          <tbody>
            {health.rooms.map((room) => (
              <tr key={room.key} className="border-b border-stub-border last:border-0">
                <th scope="row" className="py-1.5 pr-3 font-normal text-stub-text">
                  {room.name}
                  {room.warning && (
                    <span className="mt-0.5 flex items-center gap-1 text-stub-amber">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {room.warning}
                    </span>
                  )}
                </th>
                <td className="py-1.5 pr-3 align-top text-stub-text">{room.shows === null ? 'None yet' : room.shows}</td>
                <td className="py-1.5 align-top text-stub-muted">{room.usual === null ? 'Too soon to say' : room.usual}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {source.listUrls.length > 0 && (
        <p className="mt-3 break-words text-sm text-stub-muted">
          Reads{' '}
          {source.listUrls.map((url, i) => (
            <span key={url}>
              {i > 0 && ' and '}
              <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center text-stub-text underline underline-offset-4">
                {url.replace(/^https?:\/\//, '')}<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </span>
          ))}
        </p>
      )}
    </article>
  );
}

/** Is each of a region's venue sources still being read? */
function Health({ regionId }: { regionId: string }): React.JSX.Element {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const summary = useRef<HTMLParagraphElement>(null);

  const load = useCallback(async (): Promise<Loaded> => {
    const sources = await listSources(regionId);
    const withRuns = await Promise.all(sources.map(async (source) => ({ source, runs: await listRuns(regionId, source.id) })));
    return { sources: withRuns, at: new Date() };
  }, [regionId]);

  useEffect(() => {
    let cancelled = false;
    load()
      .then((result) => { if (!cancelled) setLoaded(result); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [load]);

  async function checkAgain(): Promise<void> {
    setChecking(true);
    try {
      setLoaded(await load());
      setFailed(false);
      // The button stays where it is; the sentence that may have changed takes focus.
      requestAnimationFrame(() => summary.current?.focus());
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }

  // A paused source is not expected to be read, so it is not judged as late.
  const judged = loaded
    ? mostUrgentFirst(loaded.sources.filter(({ source }) => source.status !== 'paused').map(({ source, runs }) => ({ source, health: healthOf(source, runs, loaded.at) })))
    : [];
  const paused = loaded ? loaded.sources.filter(({ source }) => source.status === 'paused') : [];

  return (
    <>
      {failed && (
        <p role="alert" className="mt-4 text-stub-coral">This page could not be loaded. Check your connection, then press Check again.</p>
      )}

      {!loaded && !failed ? (
        <p role="status" className="mt-4 text-stub-muted">Loading the latest reads…</p>
      ) : loaded && (
        <>
          <p ref={summary} tabIndex={-1} role="status" className="mt-2 text-lg font-semibold text-stub-text">
            {summaryOf(judged.map((j) => j.health.state))}
          </p>
          <p className="mt-1 text-sm text-stub-muted">
            The reader visits each site every 12 hours. This page shows what it recorded, as of {when(loaded.at)}.
          </p>
          <div className="mt-3">
            <button
              type="button"
              onClick={() => { void checkAgain(); }}
              aria-disabled={checking}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover"
            >
              {checking ? 'Checking…' : 'Check again'}
            </button>
          </div>

          {judged.length === 0 && paused.length === 0 ? (
            <p className="mt-6 text-stub-muted">No sources have been recorded for this region yet. They appear after the reader's next run.</p>
          ) : (
            <div className="mt-6 space-y-4">
              {judged.map(({ source, health }) => <SourceSection key={source.id} source={source} health={health} now={loaded.at} />)}
            </div>
          )}
          {paused.length > 0 && (
            <p className="mt-6 text-sm text-stub-muted">
              Paused, so not being read: {paused.map(({ source }) => source.label).join(', ')}.
            </p>
          )}
        </>
      )}
    </>
  );
}

export function RegionHealthPage(): React.JSX.Element {
  return (
    <RegionFrame active="health" pageTitle="health" heading="Health: are the venue sites still being read?">
      {(region) => <Health key={region.id} regionId={region.id} />}
    </RegionFrame>
  );
}
