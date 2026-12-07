import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { listLog } from '@/services/firebase/admin';
import type { LogLine, Region } from '@/types/admin';
import { RegionFrame } from './RegionFrame';

/** One stored value in words: "name: Ember Music Hall; city: Richmond". */
function valueWords(value: unknown): string {
  if (value === null || value === undefined) return 'nothing';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) return value.map(valueWords).join(', ') || 'none';
  const pairs = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== null && v !== '' && !(typeof v === 'object' && v !== null && Object.keys(v).length === 0));
  return pairs.map(([key, v]) => `${key}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join('; ') || 'nothing';
}

function Log({ region }: { region: Region }): React.JSX.Element {
  const { user } = useAuth();
  const [lines, setLines] = useState<LogLine[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listLog(region.id).then((found) => { if (!cancelled) setLines(found); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [region.id]);

  const when = (date: Date): string => date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <>
      <p className="mt-1 text-sm text-stub-muted">Every change made in this region’s admin, newest first. The newest 50 are shown. Nothing here can be edited.</p>
      {failed ? (
        <p role="alert" className="mt-4 text-stub-coral">The log could not be loaded. Check your connection and reload the page.</p>
      ) : lines === null ? (
        <p role="status" className="mt-4 text-stub-muted">Loading the log…</p>
      ) : lines.length === 0 ? (
        <p className="mt-4 text-stub-text">Nothing has been changed here yet.</p>
      ) : (
        <ol className="mt-4 space-y-3">
          {lines.map((line) => (
            <li key={line.id} className="rounded-lg border-2 border-stub-border-light bg-stub-surface p-3">
              <p className="font-semibold text-stub-text">
                {line.action.charAt(0).toUpperCase() + line.action.slice(1)}: <span className="break-all font-mono text-sm font-normal">{line.target}</span>
              </p>
              <p className="mt-0.5 font-mono text-xs text-stub-muted">
                {when(line.at)} · {user && line.by === user.uid ? 'by you' : 'by another admin'}
              </p>
              {(line.before !== null || line.after !== null) && (
                <details className="mt-2 text-sm">
                  <summary className="inline-flex min-h-6 cursor-pointer items-center text-stub-text underline underline-offset-4">What changed</summary>
                  <dl className="mt-1 space-y-1">
                    <dt className="font-semibold text-stub-muted">Before</dt>
                    <dd className="break-words text-stub-text">{valueWords(line.before)}</dd>
                    <dt className="font-semibold text-stub-muted">After</dt>
                    <dd className="break-words text-stub-text">{valueWords(line.after)}</dd>
                  </dl>
                </details>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/** A record of what admins have changed in a region. */
export function RegionLogPage(): React.JSX.Element {
  return (
    <RegionFrame active="log" pageTitle="log" heading="Log: what has been changed">
      {(region) => <Log key={region.id} region={region} />}
    </RegionFrame>
  );
}
