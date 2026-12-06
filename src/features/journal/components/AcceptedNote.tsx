import { useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StubRecord } from '@/types';
import { acceptedSince } from '../lib/people';

const quietButton = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover';
const textLink = 'text-stub-amber underline underline-offset-4';
const SHOWN = 5;

function seenAt(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

/**
 * "Sam accepted your invitation": shown on the next visit after someone accepts, until
 * dismissed. There is no email or push notice, so this is how the sender finds out. What has
 * been seen is remembered on this device only.
 */
export function AcceptedNote({ stubs, uid }: { stubs: readonly StubRecord[]; uid: string }): React.JSX.Element | null {
  const headingId = useId();
  const key = `stub:invitations-seen:${uid}`;
  const [seen, setSeen] = useState(() => seenAt(key));
  const [dismissed, setDismissed] = useState(false);
  const after = useRef<HTMLParagraphElement>(null);
  const accepted = useMemo(() => acceptedSince(stubs, seen), [stubs, seen]);

  function dismiss(): void {
    const latest = accepted[0]?.at ?? Date.now();
    try {
      localStorage.setItem(key, String(latest));
    } catch {
      // Not remembered on this device; it goes for this visit all the same.
    }
    setSeen(latest);
    setDismissed(true);
    // The button is about to go; leave focus on something that says what happened.
    requestAnimationFrame(() => after.current?.focus());
  }

  if (accepted.length === 0) {
    return dismissed ? <p ref={after} tabIndex={-1} className="mb-3 text-sm text-stub-muted">Notes dismissed.</p> : null;
  }

  return (
    <section aria-labelledby={headingId} className="mb-4 rounded-lg border border-stub-amber bg-stub-surface p-3">
      <h2 id={headingId} className="font-mono text-xs font-semibold uppercase tracking-wider text-stub-amber">Invitations accepted</h2>
      <ul className="mt-1">
        {accepted.slice(0, SHOWN).map((item) => (
          <li key={`${item.stubId}:${item.name}`}>
            <Link to={`/stub/${encodeURIComponent(item.stubId)}`} className={`inline-flex min-h-11 items-center ${textLink}`}>
              {item.name} accepted your invitation to {item.artistName} at {item.venueName}
            </Link>
          </li>
        ))}
      </ul>
      {accepted.length > SHOWN && <p className="text-sm text-stub-muted">And {accepted.length - SHOWN} more.</p>}
      <button type="button" onClick={dismiss} className={`mt-2 ${quietButton}`}>Dismiss</button>
    </section>
  );
}
