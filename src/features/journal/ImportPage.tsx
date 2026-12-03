import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth } from '@/contexts/AuthContext';
import { isSetlistFmConfigured } from '@/services/api/config';
import { findSetlists } from '@/services/api/setlistfm';
import { ModalDialog } from './components/ModalDialog';
import { SectionTabs } from './components/SectionTabs';
import { canSave, duplicateOf, isIncluded, stubIdFor } from './import/build';
import { ListInput } from './import/ListInput';
import { matchRow } from './import/match';
import type { ParsedRow } from './import/parse';
import { ReviewRow } from './import/ReviewRow';
import {
  createImport, discardImport, listImports, loadRows, saveRow, saveStubs, setImportStatus, undoImport,
} from './import/store';
import { UNDO_DAYS, type ImportBatch, type ImportRow, type ImportSource } from './import/types';
import { isIsoDay } from './lib/dates';
import { formatDay, plural } from './lib/format';
import type { Home } from './lib/stats';
import { useMyStubs } from './useMyStubs';

type Phase = 'start' | 'matching' | 'review' | 'done';

/** A pause between lookups, to stay well inside setlist.fm's limit of two a second. */
const LOOKUP_GAP_MS = 1100;

const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim disabled:cursor-not-allowed disabled:bg-stub-surface-hover disabled:text-stub-muted';
const quiet = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover disabled:cursor-not-allowed disabled:text-stub-muted';
const textLink = 'text-stub-amber underline underline-offset-4';
const control = 'min-h-11 w-full rounded-lg border bg-stub-surface px-3 text-base text-stub-text';
const stepHeading = 'font-display text-2xl font-extrabold uppercase text-stub-text';

const BATCH_WORDS: Record<ImportBatch['status'], string> = {
  matching: 'Looking shows up',
  review: 'Ready to check',
  saved: 'Added to your Showbook',
  undone: 'Undone',
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Bring in a list of past shows: paste or upload, match on setlist.fm, check, then save. */
export function ImportPage(): React.JSX.Element {
  const id = useId();
  const { user, userData } = useAuth();
  const uid = user?.uid ?? null;
  const { stubs: myStubs, loading: stubsLoading } = useMyStubs();

  const [phase, setPhase] = useState<Phase>('start');
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [rows, setRowsState] = useState<ImportRow[]>([]);
  const rowsNow = useRef<ImportRow[]>([]);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [history, setHistory] = useState<ImportBatch[] | null>(null);
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [editing, setEditing] = useState<ImportRow | null>(null);
  const [undoing, setUndoing] = useState<ImportBatch | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const top = useRef<HTMLHeadingElement>(null);

  const setRows = useCallback((next: ImportRow[]): void => {
    rowsNow.current = next;
    setRowsState(next);
  }, []);

  const homeCity = userData?.location?.city;
  const homeState = userData?.location?.state;
  const homeLat = userData?.location?.lat;
  const homeLng = userData?.location?.lng;
  const home = useMemo<Home | null>(
    () => (homeCity && typeof homeLat === 'number' && typeof homeLng === 'number' ? { city: homeCity, state: homeState, lat: homeLat, lng: homeLng } : null),
    [homeCity, homeState, homeLat, homeLng],
  );

  const refreshHistory = useCallback(async (): Promise<void> => {
    if (!uid) return;
    try {
      setHistory(await listImports(uid));
    } catch {
      setHistory([]);
    }
  }, [uid]);

  useEffect(() => { void refreshHistory(); }, [refreshHistory]);

  // Look rows up one at a time, saving each answer as it arrives, so closing the page loses
  // nothing and coming back carries on from the first row still waiting.
  const batchId = batch?.id ?? null;
  useEffect(() => {
    if (phase !== 'matching' || paused || !uid || !batchId) return;
    let cancelled = false;
    void (async () => {
      for (;;) {
        const next = rowsNow.current.find((r) => r.status === 'pending');
        if (!next) break;
        let updated: ImportRow;
        if (!isSetlistFmConfigured) {
          updated = { ...next, status: 'unmatched', candidates: [], choice: -1 };
        } else {
          try {
            const result = await matchRow(next, findSetlists, home);
            // An exact match is chosen for the person. Anything less is theirs to pick.
            updated = { ...next, status: result.state, candidates: result.candidates, choice: result.state === 'exact' ? 0 : -1 };
            delete updated.error;
          } catch {
            updated = { ...next, status: 'error', candidates: [], choice: -1, error: 'setlist.fm did not answer.' };
          }
        }
        // Keep the answer even if the person paused or left while it was on its way.
        setRows(rowsNow.current.map((r) => (r.key === updated.key ? updated : r)));
        try {
          await saveRow(uid, batchId, updated);
        } catch {
          setProblem('Your progress could not be saved. Check your connection; the lookups will carry on.');
        }
        if (cancelled) return;
        if (isSetlistFmConfigured && rowsNow.current.some((r) => r.status === 'pending')) await sleep(LOOKUP_GAP_MS);
        if (cancelled) return;
      }
      if (cancelled) return;
      try {
        await setImportStatus(uid, batchId, 'review');
      } catch {
        // The rows are saved; the batch just shows as still matching until next time.
      }
      setBatch((current) => (current && current.id === batchId ? { ...current, status: 'review' } : current));
      setPhase('review');
      setMessage('All the lookups are done. Check the list below.');
    })();
    return () => { cancelled = true; };
  }, [phase, paused, uid, batchId, home, setRows]);

  // Move keyboard and screen reader users to the top of the new step when it changes, but
  // leave focus alone when the page first opens.
  const lastPhase = useRef(phase);
  useEffect(() => {
    if (lastPhase.current === phase) return;
    lastPhase.current = phase;
    top.current?.focus();
  }, [phase]);

  async function start(parsed: ParsedRow[], source: ImportSource): Promise<void> {
    if (!uid) return;
    setBusy(true);
    setProblem('');
    try {
      const created = await createImport(uid, source, parsed);
      setBatch(created.batch);
      setRows(created.rows);
      setPaused(false);
      setSavedCount(0);
      setMessage('');
      setPhase('matching');
    } catch {
      setProblem('The import could not be started. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function resume(existing: ImportBatch): Promise<void> {
    if (!uid) return;
    setBusy(true);
    setProblem('');
    try {
      const loaded = await loadRows(uid, existing.id);
      setBatch(existing);
      setRows(loaded);
      setPaused(false);
      setSavedCount(0);
      setMessage('');
      setPhase(loaded.some((r) => r.status === 'pending') ? 'matching' : 'review');
    } catch {
      setProblem('That import could not be opened. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  function changeRow(updated: ImportRow): void {
    setRows(rowsNow.current.map((r) => (r.key === updated.key ? updated : r)));
    if (uid && batch) saveRow(uid, batch.id, updated).catch(() => setProblem('That change could not be saved. Check your connection.'));
  }

  /** Send a row back to be looked up again, after an edit or a failed lookup. */
  function lookUpAgain(row: ImportRow): void {
    const reset: ImportRow = { ...row, status: 'pending', candidates: [], choice: -1 };
    delete reset.error;
    delete reset.include;
    changeRow(reset);
    setPaused(false);
    setPhase('matching');
  }

  const savedIds = useMemo(() => new Set(myStubs.map((s) => s.id)), [myStubs]);
  const isSaved = (row: ImportRow): boolean => !!batch && savedIds.has(stubIdFor(batch.id, row.key));
  const toSave = rows.filter((r) => !isSaved(r) && isIncluded(r, myStubs));
  const counts = {
    exact: rows.filter((r) => r.status === 'exact').length,
    likely: rows.filter((r) => r.status === 'likely').length,
    unmatched: rows.filter((r) => r.status === 'unmatched' || r.status === 'error').length,
    duplicates: rows.filter((r) => !isSaved(r) && !!duplicateOf(r, myStubs)).length,
    noDate: rows.filter((r) => r.status !== 'pending' && !canSave(r)).length,
  };
  const needsAttention = (row: ImportRow): boolean =>
    !isSaved(row) && (!canSave(row) || !!duplicateOf(row, myStubs) || row.status === 'error' || (row.status === 'likely' && row.choice === -1));
  const shownRows = onlyAttention ? rows.filter(needsAttention) : rows;
  const looked = rows.filter((r) => r.status !== 'pending').length;

  async function save(): Promise<void> {
    if (!uid || !batch || toSave.length === 0) return;
    setBusy(true);
    setProblem('');
    try {
      const created = await saveStubs(uid, batch, toSave, savedIds);
      setSavedCount(created.length);
      setBatch({ ...batch, status: 'saved', savedAt: batch.savedAt ?? new Date(), stubIds: [...(batch.stubIds ?? []), ...created.map((s) => s.id)] });
      setPhase('done');
      setMessage('');
      void refreshHistory();
    } catch {
      setProblem('The shows could not be added. Check your connection and try again. Nothing was half-saved that will be lost: saving again picks up the rest.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmUndo(): Promise<void> {
    if (!uid || !undoing) return;
    setBusy(true);
    setProblem('');
    try {
      const result = await undoImport(uid, undoing, myStubs);
      setMessage(result.kept > 0
        ? `Removed ${plural(result.removed, 'show')}. ${plural(result.kept, 'show')} stayed because you had changed ${result.kept === 1 ? 'it' : 'them'} since.`
        : `Removed ${plural(result.removed, 'show')}.`);
      if (batch?.id === undoing.id) { setBatch(null); setRows([]); setPhase('start'); }
      void refreshHistory();
    } catch {
      setProblem('The import could not be undone. Check your connection and try again.');
    } finally {
      setBusy(false);
      setUndoing(null);
    }
  }

  async function discard(target: ImportBatch): Promise<void> {
    if (!uid) return;
    setBusy(true);
    try {
      await discardImport(uid, target.id);
      if (batch?.id === target.id) { setBatch(null); setRows([]); setPhase('start'); }
      setMessage('That import was thrown away. Nothing had been added.');
      void refreshHistory();
    } catch {
      setProblem('That import could not be thrown away. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  // The button that adds the ticked shows. It sits above the list, and again below a long one.
  // It is not pinned to the screen, so it can never cover the row being worked on.
  const saveBar = (
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border-2 border-stub-text bg-stub-surface p-3">
      <button type="button" onClick={() => { void save(); }} disabled={busy || stubsLoading || toSave.length === 0} className={primary}>
        {busy ? 'Adding…' : toSave.length === 0 ? 'Nothing ticked to add' : `Add ${plural(toSave.length, 'show')} to your Showbook`}
      </button>
      <p className="text-sm text-stub-muted">They are added as private. You can undo the whole import for {UNDO_DAYS} days.</p>
    </div>
  );

  const canUndo = (b: ImportBatch): boolean =>
    b.status === 'saved' && !!b.savedAt && Date.now() - b.savedAt.getTime() < UNDO_DAYS * 86_400_000;
  const others = (history ?? []).filter((b) => b.id !== batch?.id || phase === 'start');

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-28 pt-4">
      <Helmet><title>Bring in past shows — Showbook — The Stub Live</title></Helmet>

      <header className="mb-3">
        <h1 className="sb-display sb-print text-5xl text-stub-text sm:text-6xl">Bring in past shows</h1>
        <p className="mt-2 text-sm text-stub-muted">
          Paste a list or upload a spreadsheet. Each show is looked up, you check the result, and only then is anything added.
        </p>
      </header>

      <SectionTabs />

      <div aria-live="polite" className="mt-3">
        {message && <p className="rounded-lg border border-stub-amber bg-stub-surface p-3 font-medium text-stub-text">{message}</p>}
      </div>
      <p role="alert" className="mt-2 text-stub-coral">{problem}</p>

      {phase === 'start' && (
        <section className="mt-2" aria-labelledby={`${id}-start`}>
          <h2 id={`${id}-start`} ref={top} tabIndex={-1} className="sr-only">Start an import</h2>
          <ListInput onReady={(parsed, source) => { void start(parsed, source); }} busy={busy} />
        </section>
      )}

      {phase === 'matching' && batch && (
        <section className="mt-2" aria-labelledby={`${id}-matching`}>
          <h2 id={`${id}-matching`} ref={top} tabIndex={-1} className={stepHeading}>2. Looking them up</h2>
          <label htmlFor={`${id}-progress`} className="mt-3 block text-stub-text">
            Looked up {looked} of {plural(rows.length, 'show')}
          </label>
          <progress id={`${id}-progress`} value={looked} max={rows.length} className="mt-1 h-3 w-full accent-[var(--color-stub-amber)]" />
          <p className="mt-2 text-sm text-stub-muted">
            {isSetlistFmConfigured
              ? 'You can leave this page. What has been found so far is saved, and the rest carries on when you come back.'
              : 'setlist.fm is not set up, so the shows will be kept just as you typed them.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setPaused((v) => !v)} aria-pressed={paused} className={quiet}>
              {paused ? 'Carry on looking up' : 'Pause'}
            </button>
            {looked > 0 && (
              <button
                type="button"
                className={quiet}
                onClick={() => { setPaused(true); setPhase('review'); setMessage('Paused. The shows still waiting are marked. Press “Look up the rest” to carry on.'); }}
              >
                Check what has been found so far
              </button>
            )}
          </div>
        </section>
      )}

      {phase === 'review' && batch && (
        <section className="mt-2" aria-labelledby={`${id}-review`}>
          <h2 id={`${id}-review`} ref={top} tabIndex={-1} className={stepHeading}>3. Check the list</h2>
          <p className="mt-2 text-stub-text">
            {plural(rows.length, 'show')}: {counts.exact} matched exactly, {counts.likely} with possible matches to pick from, {counts.unmatched} with no match.
            {counts.duplicates > 0 && ` ${counts.duplicates} ${counts.duplicates === 1 ? 'is' : 'are'} already in your Showbook.`}
            {counts.noDate > 0 && ` ${counts.noDate} still ${counts.noDate === 1 ? 'needs' : 'need'} a date before ${counts.noDate === 1 ? 'it' : 'they'} can be added.`}
          </p>
          <p className="mt-1 text-sm text-stub-muted">
            What you typed is kept as you typed it. A match only fills in what you left out, and brings the setlist.
            Shows that were not an exact match are marked “needs checking” in your Showbook.
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {rows.some((r) => r.status === 'pending') && (
              <button type="button" onClick={() => { setPaused(false); setPhase('matching'); setMessage(''); }} className={quiet}>Look up the rest</button>
            )}
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stub-text">
              <input type="checkbox" checked={onlyAttention} onChange={(e) => setOnlyAttention(e.target.checked)} className="h-5 w-5 accent-[var(--color-stub-amber)]" />
              Show only the {rows.filter(needsAttention).length} that need a decision
            </label>
          </div>

          {saveBar}

          {shownRows.length === 0 ? (
            <p className="mt-4 text-stub-muted">Nothing here needs a decision.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {shownRows.map((row) => (
                <ReviewRow key={row.key} row={row} existing={myStubs} saved={isSaved(row)} onChange={changeRow} onEdit={setEditing} onRetry={lookUpAgain} />
              ))}
            </ul>
          )}

          {shownRows.length > 4 && saveBar}
          {!rows.some((r) => isSaved(r)) && (
            <button type="button" onClick={() => { void discard(batch); }} disabled={busy} className={`${quiet} mt-3 border-stub-coral text-stub-coral`}>
              Throw this import away
            </button>
          )}
        </section>
      )}

      {phase === 'done' && batch && (
        <section className="mt-2" aria-labelledby={`${id}-done`}>
          <h2 id={`${id}-done`} ref={top} tabIndex={-1} className={stepHeading}>
            {plural(savedCount, 'show')} added
          </h2>
          <p className="mt-2 text-stub-text">
            {savedCount === 1 ? 'It is' : 'They are'} in your Showbook now, private and unrated.
            {rows.some((r) => !isSaved(r)) && ` ${plural(rows.filter((r) => !isSaved(r)).length, 'row')} from your list ${rows.filter((r) => !isSaved(r)).length === 1 ? 'was' : 'were'} not added.`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to="/stubs" className={primary}>See your Showbook</Link>
            {rows.some((r) => !isSaved(r)) && (
              <button type="button" onClick={() => setPhase('review')} className={quiet}>Go back to the rest of the list</button>
            )}
            <button type="button" onClick={() => setUndoing(batch)} className={quiet}>Undo this import</button>
            <button type="button" onClick={() => { setBatch(null); setRows([]); setPhase('start'); }} className={quiet}>Import another list</button>
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="mt-10 border-t border-stub-border pt-4" aria-labelledby={`${id}-history`}>
          <h2 id={`${id}-history`} className="font-mono text-sm font-semibold uppercase tracking-wider text-stub-muted">Your imports</h2>
          <ul className="mt-2 space-y-2">
            {others.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stub-border bg-stub-surface p-3">
                <p className="text-stub-text">
                  <span className="font-semibold">{b.source === 'csv' ? 'Spreadsheet' : 'Pasted list'} of {plural(b.rowCount, 'show')}</span>
                  <span className="block text-sm text-stub-muted">
                    {formatDay(b.createdAt.toISOString().slice(0, 10), 'short')} · {BATCH_WORDS[b.status]}
                    {b.status === 'saved' && ` (${plural(b.stubIds?.length ?? 0, 'show')})`}
                  </span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {(b.status === 'matching' || b.status === 'review' || b.status === 'saved') && (
                    <button type="button" onClick={() => { void resume(b); }} disabled={busy} className={quiet}>
                      {b.status === 'saved' ? 'Open' : 'Carry on'}<span className="sr-only">: import from {formatDay(b.createdAt.toISOString().slice(0, 10), 'short')}</span>
                    </button>
                  )}
                  {canUndo(b) && (
                    <button type="button" onClick={() => setUndoing(b)} disabled={busy} className={quiet}>
                      Undo<span className="sr-only">: import from {formatDay(b.createdAt.toISOString().slice(0, 10), 'short')}</span>
                    </button>
                  )}
                  {(b.status === 'matching' || b.status === 'review') && (
                    <button type="button" onClick={() => { void discard(b); }} disabled={busy} className={`${quiet} border-stub-coral text-stub-coral`}>
                      Throw away<span className="sr-only">: import from {formatDay(b.createdAt.toISOString().slice(0, 10), 'short')}</span>
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ModalDialog open={!!undoing} title="Undo this import?" onClose={() => { if (!busy) setUndoing(null); }}>
        <p className="mt-2 text-stub-text">
          The shows this import added will be removed from your Showbook. Any you have changed since are kept. This cannot be reversed.
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => setUndoing(null)} disabled={busy} className={quiet}>Keep the shows</button>
          <button type="button" onClick={() => { void confirmUndo(); }} disabled={busy} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-coral px-4 text-sm font-semibold text-stub-bg disabled:opacity-60">
            {busy ? 'Removing…' : 'Remove them'}
          </button>
        </div>
      </ModalDialog>

      <EditDialog
        row={editing}
        onClose={() => setEditing(null)}
        onSave={(updated, lookup) => { setEditing(null); if (lookup) lookUpAgain(updated); else changeRow(updated); }}
        control={control}
        quiet={quiet}
        primary={primary}
      />

      <p className="mt-10 text-sm text-stub-muted">
        Show details come from <a href="https://www.setlist.fm" target="_blank" rel="noreferrer" className={textLink}>setlist.fm<span className="sr-only"> (opens in a new tab)</span></a>.
      </p>
    </div>
  );
}

interface EditDialogProps {
  row: ImportRow | null;
  onClose: () => void;
  /** `lookup` is true when the artist or date changed and the row should be looked up again. */
  onSave: (row: ImportRow, lookup: boolean) => void;
  control: string;
  quiet: string;
  primary: string;
}

/** Fix what was read from one line. */
function EditDialog({ row, onClose, onSave, control, quiet, primary }: EditDialogProps): React.JSX.Element {
  return (
    <ModalDialog open={!!row} title="Edit this show" onClose={onClose}>
      {row && <EditForm key={row.key} row={row} onClose={onClose} onSave={onSave} control={control} quiet={quiet} primary={primary} />}
    </ModalDialog>
  );
}

function EditForm({ row, onClose, onSave, control, quiet, primary }: EditDialogProps & { row: ImportRow }): React.JSX.Element {
  const id = useId();
  const [artist, setArtist] = useState(row.artist);
  const [date, setDate] = useState(row.date ?? '');
  const [venue, setVenue] = useState(row.venue ?? '');
  const [city, setCity] = useState(row.city ?? '');
  const [state, setState] = useState(row.state ?? '');
  const [genre, setGenre] = useState(row.genre ?? '');
  const badDate = date !== '' && !isIsoDay(date);

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    if (!artist.trim() || badDate) return;
    const updated: ImportRow = { ...row, artist: artist.trim() };
    const put = (key: 'date' | 'venue' | 'city' | 'state' | 'genre', value: string): void => {
      if (value.trim()) updated[key] = key === 'state' ? value.trim().toUpperCase() : value.trim();
      else delete updated[key];
    };
    put('date', date);
    put('venue', venue);
    put('city', city);
    put('state', state);
    put('genre', genre);
    if (updated.date) { delete updated.year; delete updated.month; }
    onSave(updated, updated.artist !== row.artist || updated.date !== row.date);
  }

  const field = (label: string, value: string, set: (v: string) => void, props: React.InputHTMLAttributes<HTMLInputElement> = {}): React.JSX.Element => {
    const fieldId = `${id}-${label.toLowerCase().replace(/\W+/g, '-')}`;
    return (
      <div>
        <label htmlFor={fieldId} className="mb-1 block text-sm font-medium text-stub-text">{label}</label>
        <input id={fieldId} value={value} onChange={(e) => set(e.target.value)} className={control} {...props} />
      </div>
    );
  };

  return (
    <form onSubmit={submit} className="mt-3 space-y-3">
      <p className="break-words font-mono text-sm text-stub-muted"><span className="sr-only">You typed: </span>{row.raw}</p>
      {field('Artist (needed)', artist, setArtist, { required: true, autoComplete: 'off' })}
      <div>
        {field('Date', date, setDate, { type: 'date', 'aria-describedby': `${id}-date-help` })}
        <p id={`${id}-date-help`} className="mt-1 text-sm text-stub-muted">Leave empty if you do not know it; you can pick a match instead.</p>
      </div>
      {field('Venue', venue, setVenue, { autoComplete: 'off' })}
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        {field('City', city, setCity, { autoComplete: 'off' })}
        {field('State', state, setState, { maxLength: 3, autoComplete: 'off' })}
      </div>
      {field('Genre', genre, setGenre, { autoComplete: 'off' })}
      <p className="text-sm text-stub-muted">Changing the artist or the date looks the show up again.</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} className={quiet}>Cancel</button>
        <button type="submit" disabled={!artist.trim() || badDate} className={primary}>Save</button>
      </div>
    </form>
  );
}
