import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CheckCircle2, FlaskConical, PauseCircle } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { listSources } from '@/services/firebase/admin';
import { actionProblem, removeSource, setSourceStatus } from '@/services/firebase/adminActions';
import type { AdminRecord, Region, SourceInfo, SourceStatus } from '@/types/admin';
import { RegionFrame } from './RegionFrame';
import { STATUS_WORDS, kindWords, statusMeaning } from './lib/forms';

const linkButton = 'inline-flex min-h-11 items-center justify-center rounded-md border-2 border-stub-text px-4 text-sm font-semibold text-stub-text hover:bg-stub-surface-hover';

/** The status in words, with an icon beside it. Colour is never the only sign. */
function StatusLabel({ status }: { status: SourceStatus }): React.JSX.Element {
  const Icon = status === 'live' ? CheckCircle2 : status === 'trial' ? FlaskConical : PauseCircle;
  const colour = status === 'live' ? 'text-stub-green' : status === 'trial' ? 'text-stub-amber' : 'text-stub-muted';
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wide ${colour}`}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      {STATUS_WORDS[status]}
    </span>
  );
}

interface SourceBlockProps {
  region: Region;
  admin: AdminRecord;
  source: SourceInfo;
  busy: boolean;
  onStatus: (source: SourceInfo, status: SourceStatus) => void;
  onRemove: (source: SourceInfo, opener: HTMLElement) => void;
}

function SourceBlock({ region, admin, source, busy, onStatus, onRemove }: SourceBlockProps): React.JSX.Element {
  const headingId = useId();
  const base = `/admin/${encodeURIComponent(region.id)}/sources/${encodeURIComponent(source.id)}`;
  const inDatabase = source.managedIn === 'database';
  const owner = admin.role === 'owner';
  const special = source.kind === 'reveler';
  // An operator cannot change or remove a source that is live: it was approved as it stands.
  const mayChange = inDatabase && (owner || source.status !== 'live');

  return (
    // An article, not a section: a named section is a landmark, and one per source is too many.
    <article aria-labelledby={headingId} className="rounded-lg border-2 border-stub-border-light bg-stub-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id={headingId} className="break-words font-display text-xl font-extrabold text-stub-text">{source.label}</h3>
        <StatusLabel status={source.status} />
      </div>
      <p className="mt-1 text-sm text-stub-muted">{statusMeaning(source.status, region.status === 'live')}</p>

      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-stub-muted">Read as</dt>
        <dd className="text-stub-text">{kindWords(source.kind)}</dd>
        <dt className="text-stub-muted">Rooms</dt>
        <dd className="text-stub-text">{source.rooms.length ? source.rooms.map((r) => r.name).join(', ') : 'Shown after its first read'}</dd>
        <dt className="text-stub-muted">Reads</dt>
        <dd className="break-words text-stub-text">{source.listUrls.map((u) => u.replace(/^https?:\/\//, '')).join(', ') || 'No address'}</dd>
      </dl>

      {inDatabase && (
        <div className="mt-3 flex flex-wrap gap-2">
          {source.status !== 'live' && (
            <Link to={`${base}/shows`} className={linkButton}>
              See its shows<span className="sr-only"> from {source.label}</span>
            </Link>
          )}
          {mayChange && !special && (
            <Link to={base} className={linkButton}>
              Change<span className="sr-only"> {source.label}</span>
            </Link>
          )}
          {source.status === 'trial' && owner && (
            <Button variant="secondary" disabled={busy} onClick={() => onStatus(source, 'live')}>
              Make live<span className="sr-only"> {source.label}</span>
            </Button>
          )}
          {source.status === 'live' && owner && (
            <Button variant="secondary" disabled={busy} onClick={() => onStatus(source, 'trial')}>
              Put back on trial<span className="sr-only"> {source.label}</span>
            </Button>
          )}
          {source.status === 'paused' ? (
            <Button variant="secondary" disabled={busy} onClick={() => onStatus(source, 'trial')}>
              Resume on trial<span className="sr-only"> {source.label}</span>
            </Button>
          ) : (
            <Button variant="secondary" disabled={busy} onClick={() => onStatus(source, 'paused')}>
              Pause<span className="sr-only"> {source.label}</span>
            </Button>
          )}
          {mayChange && (
            <Button variant="danger" disabled={busy} onClick={(e) => onRemove(source, e.currentTarget)}>
              Remove<span className="sr-only"> {source.label}</span>
            </Button>
          )}
        </div>
      )}
      {inDatabase && source.status === 'trial' && !owner && (
        <p className="mt-2 text-sm text-stub-muted">Only the owner can make a source live.</p>
      )}
    </article>
  );
}

const DONE: Record<SourceStatus, string> = {
  live: 'is now live. Its shows are in the app.',
  trial: 'is now on trial. Only admins can see its shows.',
  paused: 'is paused. Its shows are out of the app.',
};

function Sources({ region, admin }: { region: Region; admin: AdminRecord }): React.JSX.Element {
  const location = useLocation();
  const [sources, setSources] = useState<SourceInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // What just happened, said once: after an action here, or carried from the form that led here.
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(() => {
    const carried = (location.state as { note?: string } | null)?.note;
    return carried ? { text: carried, bad: false } : null;
  });
  const [removing, setRemoving] = useState<SourceInfo | null>(null);
  const noteRef = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setSources(await listSources(region.id));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [region.id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (note) noteRef.current?.focus(); }, [note]);

  async function run(work: () => Promise<void>, done: string): Promise<void> {
    setBusy(true);
    try {
      await work();
      await load();
      setNote({ text: done, bad: false });
    } catch (err) {
      setNote({ text: actionProblem(err), bad: true });
    } finally {
      setBusy(false);
    }
  }

  function closeRemove(): void {
    setRemoving(null);
    // Back to the button that opened the dialog, if it is still there.
    requestAnimationFrame(() => { if (opener.current?.isConnected) opener.current.focus(); });
  }

  return (
    <>
      <p className="mt-1 text-sm text-stub-muted">
        A source is one venue website the reader visits. A new one starts on trial: it is read, but only admins see its shows until the owner makes it live.
      </p>

      {note && (
        <p ref={noteRef} tabIndex={-1} role={note.bad ? 'alert' : 'status'} className={`mt-3 rounded-lg border-2 p-3 text-sm font-semibold ${note.bad ? 'border-stub-coral text-stub-coral' : 'border-stub-border-light text-stub-text'}`}>
          {note.text}
        </p>
      )}

      {!region.editable ? (
        <p className="mt-3 rounded-lg border-2 border-stub-border-light p-3 text-sm text-stub-text">
          This region's venue sites are still kept in the app's code, so they are shown here but cannot be changed yet. They can be changed here once they have been moved over.
        </p>
      ) : (
        <div className="mt-3">
          <Link to={`/admin/${encodeURIComponent(region.id)}/sources/new`} className="inline-flex min-h-11 items-center justify-center rounded-md border-2 border-stub-amber bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim">
            Add a source
          </Link>
        </div>
      )}

      {failed ? (
        <p role="alert" className="mt-4 text-stub-coral">The sources could not be loaded. Check your connection and reload the page.</p>
      ) : sources === null ? (
        <p role="status" className="mt-4 text-stub-muted">Loading the sources…</p>
      ) : sources.length === 0 ? (
        <p className="mt-4 text-stub-muted">No sources yet.</p>
      ) : (
        <div className="mt-4 space-y-4">
          {sources.map((source) => (
            <SourceBlock
              key={source.id}
              region={region}
              admin={admin}
              source={source}
              busy={busy}
              onStatus={(s, status) => { void run(() => setSourceStatus(region.id, s.id, status), `${s.label} ${DONE[status]}`); }}
              onRemove={(s, button) => { opener.current = button; setRemoving(s); }}
            />
          ))}
        </div>
      )}

      <Modal isOpen={removing !== null} onClose={closeRemove} title="Remove this source?">
        {removing && (
          <>
            <p className="text-stub-text">
              Remove <strong>{removing.label}</strong>? The reader stops visiting it, its shows leave the app, and its record of reads is deleted. This cannot be undone, though the source can be added again.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => {
                  const source = removing;
                  setRemoving(null);
                  void run(() => removeSource(region.id, source.id), `${source.label} was removed.`);
                }}
              >
                Remove {removing.label}
              </Button>
              <Button variant="secondary" onClick={closeRemove}>Keep it</Button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}

/** A region's venue sources: what each is, whether its shows are in the app, and what can be done with it. */
export function RegionSourcesPage(): React.JSX.Element {
  return (
    <RegionFrame active="sources" pageTitle="sources" heading="Sources: the venue websites that are read">
      {(region, admin) => <Sources key={region.id} region={region} admin={admin} />}
    </RegionFrame>
  );
}
