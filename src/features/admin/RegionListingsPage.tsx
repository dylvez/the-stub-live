import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { isTicketmasterConfigured } from '@/services/api/config';
import { forgetListingFixes, type ListingFix } from '@/services/api/listingFixes';
import { parseTmEvents, searchEvents } from '@/services/api/ticketmaster';
import { listFixes, listRegionShows } from '@/services/firebase/admin';
import { actionProblem, removeListingFix, setListingFix } from '@/services/firebase/adminActions';
import type { FixableShow, Region } from '@/types/admin';
import { RegionFrame } from './RegionFrame';
import { Field, control } from './Field';

const plainButton = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border-2 border-stub-text bg-transparent px-4 text-sm font-semibold text-stub-text hover:bg-stub-surface-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
const mainButton = 'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md border-2 border-stub-amber bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim aria-disabled:cursor-not-allowed aria-disabled:opacity-50';

/** The reasons offered for hiding a show; the same list the server knows. */
const HIDE_REASONS = ['A duplicate of another listing', 'A private event', 'Not a show', 'Not in this region'];
const OTHER = 'Something else';

type Choice = 'hide' | 'soldOut' | 'cancelled';

/** What a fix does, in words. */
function fixWords(fix: Pick<ListingFix, 'hidden' | 'soldOut' | 'cancelled' | 'reason'>): string {
  if (fix.hidden) return `Hidden: ${fix.reason || 'no reason given'}`;
  const marks = [fix.cancelled ? 'cancelled' : '', fix.soldOut ? 'sold out' : ''].filter(Boolean).join(' and ');
  return `Marked ${marks}${fix.reason ? `: ${fix.reason}` : ''}`;
}

const whenIn = (region: Region) => (date: Date): string => date.toLocaleString(undefined, {
  weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: region.timeZone || undefined,
});

interface FixFormProps {
  region: Region;
  show: FixableShow;
  existing: ListingFix | undefined;
  onDone: (message: string) => void;
  onCancel: () => void;
}

/** Hide one show, or mark it sold out or cancelled. */
function FixForm({ region, show, existing, onDone, onCancel }: FixFormProps): React.JSX.Element {
  const headingId = useId();
  const name = useId();
  const [choice, setChoice] = useState<Choice>(existing?.hidden ? 'hide' : existing?.cancelled ? 'cancelled' : existing?.soldOut ? 'soldOut' : 'hide');
  const known = existing?.reason && HIDE_REASONS.includes(existing.reason) ? existing.reason : existing?.reason ? OTHER : HIDE_REASONS[0];
  const [reasonChoice, setReasonChoice] = useState(known);
  const [otherReason, setOtherReason] = useState(existing?.reason && !HIDE_REASONS.includes(existing.reason) ? existing.reason : '');
  const [note, setNote] = useState(existing && !existing.hidden ? existing.reason : '');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const problemRef = useRef<HTMLParagraphElement>(null);
  const when = whenIn(region);

  useEffect(() => { headingRef.current?.focus(); }, []);
  useEffect(() => { if (problem) problemRef.current?.focus(); }, [problem]);

  async function save(): Promise<void> {
    if (saving) return;
    const reason = choice === 'hide' ? (reasonChoice === OTHER ? otherReason.trim() : reasonChoice) : note.trim();
    if (choice === 'hide' && !reason) { setProblem('Say why the show is hidden.'); return; }
    setSaving(true);
    setProblem('');
    try {
      await setListingFix(region.id, show.eventId, { hidden: choice === 'hide', soldOut: choice === 'soldOut', cancelled: choice === 'cancelled', reason });
      forgetListingFixes();
      const done = choice === 'hide' ? 'is hidden from the app' : choice === 'cancelled' ? 'is marked cancelled' : 'is marked sold out';
      onDone(`${show.title} ${done}. It stays that way until the show is over, or until you undo it.`);
    } catch (err) {
      setProblem(actionProblem(err));
      setSaving(false);
    }
  }

  // The hint is read as a description, not as part of the option's name.
  const option = (value: Choice, label: string, hint: string): React.JSX.Element => (
    <div className="py-1">
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-stub-text">
        <input type="radio" name={name} className="h-6 w-6 shrink-0" checked={choice === value} onChange={() => setChoice(value)} aria-describedby={`${name}-${value}`} />
        <span className="font-semibold">{label}</span>
      </label>
      <p id={`${name}-${value}`} className="-mt-1 pl-9 text-sm text-stub-muted">{hint}</p>
    </div>
  );

  return (
    <section aria-labelledby={headingId} className="mt-3 rounded-lg border-2 border-stub-amber bg-stub-surface p-4">
      <h3 id={headingId} ref={headingRef} tabIndex={-1} className="break-words font-display text-xl font-extrabold text-stub-text">
        Fix: {show.title}
      </h3>
      <p className="mt-0.5 text-sm text-stub-muted">{show.venueName} · {when(show.start)} · from {show.from}</p>
      <form className="mt-3 space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-stub-text">What is wrong with this listing?</legend>
          {option('hide', 'Hide it', 'For a duplicate, a private event, or something that is not a show.')}
          {option('soldOut', 'Mark it sold out', 'When the source does not say so.')}
          {option('cancelled', 'Mark it cancelled', 'When the source does not say so.')}
        </fieldset>
        {choice === 'hide' ? (
          <>
            <Field label="Why hide it?">
              {(props) => (
                <select {...props} className={control} value={reasonChoice} onChange={(e) => setReasonChoice(e.target.value)}>
                  {[...HIDE_REASONS, OTHER].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              )}
            </Field>
            {reasonChoice === OTHER && (
              <Field label="The reason, in a few words">
                {(props) => <input {...props} type="text" maxLength={200} autoComplete="off" className={control} value={otherReason} onChange={(e) => setOtherReason(e.target.value)} />}
              </Field>
            )}
          </>
        ) : (
          <Field label="A note for the other admins (optional)" hint="For example where you saw it, such as the venue's social media.">
            {(props) => <input {...props} type="text" maxLength={200} autoComplete="off" className={control} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        )}
        {problem && <p ref={problemRef} tabIndex={-1} role="alert" className="font-semibold text-stub-coral">{problem}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" aria-disabled={saving || undefined} className={mainButton}>{saving ? 'Saving…' : 'Save the fix'}</button>
          <button type="button" className={plainButton} onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

function ShowRow({ show, fix, region, onFix }: { show: FixableShow; fix: ListingFix | undefined; region: Region; onFix: (show: FixableShow) => void }): React.JSX.Element {
  const when = whenIn(region);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-40 flex-1">
        <p className="break-words font-semibold text-stub-text">{show.title}</p>
        <p className="text-sm text-stub-muted">{show.venueName} · {when(show.start)} · from {show.from}</p>
        {fix && <p className="text-sm font-semibold text-stub-amber">{fixWords(fix)}</p>}
      </div>
      <button type="button" className={plainButton} onClick={() => onFix(show)}>
        {fix ? 'Change the fix' : 'Fix'}<span className="sr-only">: {show.title}, {when(show.start)}</span>
      </button>
    </li>
  );
}

function Listings({ region }: { region: Region }): React.JSX.Element {
  const location = useLocation();
  const searchId = useId();
  const [fixes, setFixes] = useState<ListingFix[] | null>(null);
  const [shows, setShows] = useState<FixableShow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [fixing, setFixing] = useState<FixableShow | null>(() => {
    const carried = (location.state as { fixTarget?: Omit<FixableShow, 'start'> & { start: number } } | null)?.fixTarget;
    return carried ? { ...carried, start: new Date(carried.start) } : null;
  });
  const [words, setWords] = useState('');
  const [asked, setAsked] = useState('');
  const [tmShows, setTmShows] = useState<FixableShow[] | null>(null);
  const [tmState, setTmState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [busy, setBusy] = useState(false);
  const noteRef = useRef<HTMLParagraphElement>(null);
  // The show a link names is opened once; after it is saved or cancelled it stays closed.
  const linkOpened = useRef(fixing !== null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [found, listed] = await Promise.all([listFixes(region.id), listRegionShows(region.id)]);
      setFixes(found);
      setShows(listed);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [region.id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (note) noteRef.current?.focus(); }, [note]);

  // A link from a show's page with no details carried (after a reload): find the show by its id.
  useEffect(() => {
    if (linkOpened.current || fixing || !shows || !fixes) return;
    const wanted = new URLSearchParams(location.search).get('event');
    if (!wanted) return;
    linkOpened.current = true;
    const listed = shows.find((s) => s.eventId === wanted);
    const fixed = fixes.find((f) => f.eventId === wanted);
    const show = listed ?? (fixed ? { eventId: fixed.eventId, title: fixed.show.title, venueName: fixed.show.venueName, start: fixed.show.start, from: fixed.eventId.startsWith('tm-') ? 'Ticketmaster' : 'a venue’s website' } : null);
    // A one-off: open the show the link names, once the lists are in.
    if (show) setFixing(show);
  }, [shows, fixes, fixing, location.search]);

  const fixOf = useMemo(() => new Map((fixes ?? []).map((f) => [f.eventId, f])), [fixes]);
  const matches = useMemo(() => {
    const w = asked.trim().toLowerCase();
    if (!w || !shows) return [];
    return shows.filter((s) => `${s.title} ${s.venueName}`.toLowerCase().includes(w)).slice(0, 25);
  }, [asked, shows]);

  async function searchTicketmaster(): Promise<void> {
    const w = asked.trim();
    if (!w || tmState === 'loading') return;
    setTmState('loading');
    try {
      const result = await searchEvents({
        keyword: w, latlong: `${region.lat},${region.lng}`, radius: String(region.radiusMiles), unit: 'miles',
        startDateTime: `${new Date().toISOString().split('.')[0]}Z`, size: 20, sort: 'date,asc',
      });
      const parsed = parseTmEvents(result.events);
      setTmShows(parsed.events.map((e) => ({
        eventId: e.id,
        title: e.artistIds.map((id) => parsed.artists.get(id)?.name).filter(Boolean).join(', ') || 'A show',
        venueName: parsed.venues.get(e.venueId)?.name ?? '',
        start: e.date.toDate(),
        from: 'Ticketmaster',
      })));
      setTmState('idle');
    } catch {
      setTmState('failed');
    }
  }

  async function undo(fix: ListingFix): Promise<void> {
    setBusy(true);
    try {
      await removeListingFix(region.id, fix.eventId);
      forgetListingFixes();
      await load();
      setNote({ text: `${fix.show.title} is listed as its source has it again.`, bad: false });
    } catch (err) {
      setNote({ text: actionProblem(err), bad: true });
    } finally {
      setBusy(false);
    }
  }

  const when = whenIn(region);
  const openFix = (show: FixableShow): void => { setNote(null); setFixing(show); };

  return (
    <>
      <p className="mt-1 text-sm text-stub-muted">
        Hide a listing that is a duplicate, a private event or not a show, or mark one sold out or cancelled when its source does not say. A fix lasts until the show is over, and can be undone. Ticketmaster’s listings are never reworded, only hidden or marked.
      </p>

      {note && (
        <p ref={noteRef} tabIndex={-1} role={note.bad ? 'alert' : 'status'} className={`mt-3 rounded-lg border-2 p-3 text-sm font-semibold ${note.bad ? 'border-stub-coral text-stub-coral' : 'border-stub-border-light text-stub-text'}`}>
          {note.text}
        </p>
      )}

      {/* Opened only once the fixes are in, so a show already fixed starts from its fix. */}
      {fixing && fixes !== null && (
        <FixForm
          key={fixing.eventId}
          region={region}
          show={fixing}
          existing={fixOf.get(fixing.eventId)}
          onCancel={() => setFixing(null)}
          onDone={(message) => { setFixing(null); void load().then(() => setNote({ text: message, bad: false })); }}
        />
      )}

      <h3 className="mt-6 font-display text-xl font-extrabold text-stub-text">Fixes in place</h3>
      {failed ? (
        <p role="alert" className="mt-2 text-stub-coral">The listings could not be loaded. Check your connection and reload the page.</p>
      ) : fixes === null ? (
        <p role="status" className="mt-2 text-stub-muted">Loading the fixes…</p>
      ) : fixes.length === 0 ? (
        <p className="mt-2 text-stub-text">None. Every listing in {region.name} is shown as its source has it.</p>
      ) : (
        <ul className="mt-1 divide-y divide-stub-border">
          {fixes.map((fix) => (
            <li key={fix.eventId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
              <div className="min-w-40 flex-1">
                <p className="break-words font-semibold text-stub-text">{fix.show.title}</p>
                <p className="text-sm text-stub-muted">{fix.show.venueName} · {when(fix.show.start)}</p>
                <p className="text-sm font-semibold text-stub-amber">{fixWords(fix)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={plainButton} onClick={() => openFix({ eventId: fix.eventId, title: fix.show.title, venueName: fix.show.venueName, start: fix.show.start, from: fix.eventId.startsWith('tm-') ? 'Ticketmaster' : 'a venue’s website' })}>
                  Change<span className="sr-only"> the fix for {fix.show.title}</span>
                </button>
                <button type="button" aria-disabled={busy || undefined} className={plainButton} onClick={() => { if (!busy) void undo(fix); }}>
                  Undo<span className="sr-only"> the fix for {fix.show.title}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-6 font-display text-xl font-extrabold text-stub-text">Find a show to fix</h3>
      <p className="mt-1 text-sm text-stub-muted">
        Or open the show in the app and press “Fix this listing”, which is quicker on a phone.
      </p>
      <form role="search" aria-label={`Find a show in ${region.name}`} className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setAsked(words); setTmShows(null); setTmState('idle'); }}>
        <div className="min-w-48 flex-1">
          <label htmlFor={searchId} className="mb-1 block text-sm font-semibold text-stub-text">An act, a show or a venue</label>
          <input id={searchId} type="search" autoComplete="off" className={control} value={words} onChange={(e) => setWords(e.target.value)} />
        </div>
        <button type="submit" className={plainButton}>Find</button>
      </form>

      {asked.trim() && (
        <div className="mt-3" aria-live="polite">
          <h4 className="text-sm font-semibold text-stub-text">From venues’ own websites</h4>
          {shows === null ? (
            <p className="mt-1 text-stub-muted">Loading…</p>
          ) : matches.length === 0 ? (
            <p className="mt-1 text-stub-text">No upcoming show from a venue’s website matches “{asked.trim()}”.</p>
          ) : (
            <ul className="divide-y divide-stub-border">
              {matches.map((show) => <ShowRow key={show.eventId} show={show} fix={fixOf.get(show.eventId)} region={region} onFix={openFix} />)}
            </ul>
          )}

          {isTicketmasterConfigured && (
            <>
              <h4 className="mt-4 text-sm font-semibold text-stub-text">From Ticketmaster</h4>
              {tmShows === null ? (
                <div className="mt-1">
                  <button type="button" aria-disabled={tmState === 'loading' || undefined} className={plainButton} onClick={() => { void searchTicketmaster(); }}>
                    {tmState === 'loading' ? 'Searching Ticketmaster…' : `Search Ticketmaster for “${asked.trim()}”`}
                  </button>
                  {tmState === 'failed' && <p role="alert" className="mt-1 text-sm font-semibold text-stub-coral">Ticketmaster did not answer. Try again in a minute.</p>}
                </div>
              ) : tmShows.length === 0 ? (
                <p className="mt-1 text-stub-text">Ticketmaster has no upcoming show in {region.name} matching “{asked.trim()}”.</p>
              ) : (
                <ul className="divide-y divide-stub-border">
                  {tmShows.map((show) => <ShowRow key={show.eventId} show={show} fix={fixOf.get(show.eventId)} region={region} onFix={openFix} />)}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

/** A region's listings: the fixes in place, and finding a show to fix. */
export function RegionListingsPage(): React.JSX.Element {
  return (
    <RegionFrame active="listings" pageTitle="listings" heading="Listings: fixing a wrong show">
      {(region) => <Listings key={region.id} region={region} />}
    </RegionFrame>
  );
}
