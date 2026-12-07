import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { createInvitationFor, invitationError, invitationLink } from '@/services/firebase/invitations';
import { getProfile } from '@/services/firebase/profiles';
import type { StubRecord } from '@/types';
import { ModalDialog } from './components/ModalDialog';
import { SectionTabs } from './components/SectionTabs';
import { isIsoDay, parseIsoDay } from './lib/dates';
import { plural } from './lib/format';
import { maybeSame, mergePlan, peopleInBook, showsToInvite, type PersonInBook } from './lib/peopleBook';
import { writeMerge } from './showbookActions';
import { useMyStubs } from './useMyStubs';

const quietButton = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover disabled:opacity-60';
const primaryButton = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim disabled:opacity-60';
const control = 'min-h-11 w-full rounded-lg border border-stub-border-light bg-stub-surface px-3 text-base text-stub-text';

function lastShow(iso: string): string {
  if (!isIsoDay(iso)) return '';
  return parseIsoDay(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Merge one name into another, after saying exactly what changes. */
function MergeDialog({ person, people, stubs, onClose }: { person: PersonInBook; people: PersonInBook[]; stubs: StubRecord[]; onClose: (said: string) => void }): React.JSX.Element {
  const fieldId = useId();
  const suggestions = maybeSame(person.name, people);
  const others = people.filter((p) => p.name !== person.name);
  const ordered = [...others.filter((p) => suggestions.includes(p.name)), ...others.filter((p) => !suggestions.includes(p.name))];
  const [open, setOpen] = useState(true);
  // Only a likely match is chosen for them; otherwise they pick, so nothing merges by default.
  const [into, setInto] = useState(suggestions.length > 0 ? (ordered[0]?.name ?? '') : '');
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const said = useRef('');
  const plan = useMemo(() => mergePlan(stubs, person.name, into), [stubs, person.name, into]);

  async function merge(): Promise<void> {
    if (!into || plan.changes.length === 0) return;
    setWorking(true);
    setProblem('');
    try {
      await writeMerge(plan.changes);
      said.current = `“${person.name}” is now “${into}” on ${plural(plan.changes.length, 'show')}.${plan.skipped ? ` ${plural(plan.skipped, 'show')} left as it was.` : ''}`;
      setOpen(false);
    } catch {
      setWorking(false);
      setProblem('The names could not be merged. Check your connection and try again. Nothing was changed on the shows that failed.');
    }
  }

  return (
    <ModalDialog open={open} title={`Merge “${person.name}”`} onClose={() => onClose(said.current)}>
      {ordered.length === 0 ? (
        <p className="mt-2 text-stub-text">There is no other name to merge it with.</p>
      ) : (
        <>
          <label htmlFor={fieldId} className="mt-3 block text-sm font-semibold text-stub-text">The same person as</label>
          <select id={fieldId} className={`${control} mt-1`} value={into} onChange={(e) => setInto(e.target.value)}>
            {suggestions.length === 0 && <option value="">Choose a name</option>}
            {suggestions.length > 0 && (
              <optgroup label="Likely the same">
                {ordered.filter((p) => suggestions.includes(p.name)).map((p) => <option key={p.name} value={p.name}>{p.name} ({plural(p.shows, 'show')})</option>)}
              </optgroup>
            )}
            <optgroup label={suggestions.length > 0 ? 'Everyone else' : 'Everyone'}>
              {ordered.filter((p) => !suggestions.includes(p.name)).map((p) => <option key={p.name} value={p.name}>{p.name} ({plural(p.shows, 'show')})</option>)}
            </optgroup>
          </select>
          <p className="mt-3 text-stub-text">
            {into ? <>On {plural(plan.changes.length, 'show')}, “{person.name}” becomes “{into}”.</> : <>Choose the name that is the same person as “{person.name}”.</>}
            {plan.skipped > 0 && ` ${plural(plan.skipped, 'show')} ${plan.skipped === 1 ? 'is' : 'are'} left as ${plan.skipped === 1 ? 'it is' : 'they are'}, because the two names are linked to two different people there.`}
            {into && ' To undo it you would change the name back on each show yourself.'}
          </p>
        </>
      )}
      <p role="alert" className="mt-2 min-h-5 text-sm text-stub-coral">{problem}</p>
      <div className="mt-2 flex flex-wrap justify-end gap-2">
        <button type="button" className={quietButton} onClick={() => setOpen(false)} disabled={working}>Cancel</button>
        {ordered.length > 0 && (
          <button type="button" className={primaryButton} onClick={() => { void merge(); }} disabled={working || plan.changes.length === 0}>
            {working ? 'Merging…' : into ? `Merge into “${into}”` : 'Merge'}
          </button>
        )}
      </div>
    </ModalDialog>
  );
}

/** One invitation for everything a person was at with you. */
function InviteAllDialog({ person, stubIds, onClose }: { person: PersonInBook; stubIds: string[]; onClose: (shows: number) => void }): React.JSX.Element {
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(true);
  const [share, setShare] = useState(true);
  const [made, setMade] = useState<{ inviteId: string; shows: number } | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');
  const link = made ? invitationLink(made.inviteId) : '';
  const canShare = typeof navigator.share === 'function';
  const capped = person.shows > stubIds.length && stubIds.length === 100;

  async function makeLink(): Promise<void> {
    setWorking(true);
    setProblem('');
    try {
      const result = await createInvitationFor(stubIds, person.name, share);
      setMade(result);
      setSaid(`The link is ready. It covers ${plural(result.shows, 'show')}.`);
      requestAnimationFrame(() => field.current?.focus());
    } catch (err) {
      setProblem(invitationError(err, 'The link could not be made. Check your connection and try again.'));
    } finally {
      setWorking(false);
    }
  }

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      setSaid('Link copied.');
    } catch {
      setSaid('The link could not be copied. Select it above and copy it yourself.');
    }
  }

  return (
    <ModalDialog open={open} title={`Invite ${person.name}`} onClose={() => onClose(made?.shows ?? 0)}>
      <p className="mt-2 text-stub-text">
        One link for {plural(stubIds.length, 'show')} you were at with {person.name}{capped ? ': your 100 most recent' : ''}. You send it yourself; the app contacts nobody.
      </p>
      {link && (
        <div className="mt-4">
          <label htmlFor={fieldId} className="block text-sm font-semibold text-stub-text">Invitation link</label>
          <input id={fieldId} ref={field} readOnly value={link} onFocus={(e) => e.currentTarget.select()}
            className="mt-1 block min-h-11 w-full rounded-lg border border-stub-border-light bg-stub-bg px-3 font-mono text-sm text-stub-text" />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={primaryButton} onClick={() => { void copy(); }}>Copy link</button>
            {canShare && (
              <button type="button" className={quietButton}
                onClick={() => { navigator.share({ title: 'The Stub Live', text: `We went to ${stubIds.length} shows together. Add them to your shows:`, url: link }).catch(() => {}); }}>
                Send with another app
              </button>
            )}
          </div>
        </div>
      )}
      <h3 className="mt-4 text-sm font-semibold text-stub-text">What {person.name} will see</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-stub-text">
        <li>Before they sign in: your name, and each show’s act, venue and date. Nothing else.</li>
        <li>They choose which shows to add. Each is added to their own shows with its setlist and poster, or linked to one they already have.</li>
        <li>They never see your private notes, your links, or the other names you typed.</li>
        <li>The link lasts 30 days. Cancelling it from any of the shows cancels it for all of them.</li>
      </ul>
      {!link && (
        <>
          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3">
            <input type="checkbox" className="h-6 w-6 shrink-0" checked={share} onChange={(e) => setShare(e.target.checked)} />
            <span className="text-stub-text">Share my rating, write-up and described photos of these shows with {person.name}, where I have not already chosen</span>
          </label>
          <div className="mt-3">
            <button type="button" className={primaryButton} onClick={() => { void makeLink(); }} disabled={working}>
              {working ? 'Making the link…' : 'Make the link'}
            </button>
          </div>
        </>
      )}
      <p role="status" className="mt-2 min-h-5 text-sm text-stub-amber">{said}</p>
      <p role="alert" className="min-h-5 text-sm text-stub-coral">{problem}</p>
      <div className="mt-1 flex justify-end">
        <button type="button" className={quietButton} onClick={() => setOpen(false)}>{link ? 'Done' : 'Not now'}</button>
      </div>
    </ModalDialog>
  );
}

/**
 * Everyone in your "Who came" lists: how many shows each, linked or invited, and the ways to
 * tidy and use the list. Your own list: nobody else sees it.
 */
export function PeoplePage(): React.JSX.Element {
  const searchId = useId();
  const { stubs, loading, error } = useMyStubs();
  const people = useMemo(() => peopleInBook(stubs), [stubs]);
  const [words, setWords] = useState('');
  const [merging, setMerging] = useState<PersonInBook | null>(null);
  const [inviting, setInviting] = useState<{ person: PersonInBook; stubIds: string[] } | null>(null);
  const [said, setSaid] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  const saidRef = useRef<HTMLParagraphElement>(null);

  const shown = useMemo(() => {
    const w = words.trim().toLowerCase();
    return w ? people.filter((p) => p.name.toLowerCase().includes(w)) : people;
  }, [people, words]);

  // The names linked people go by, for "linked as …".
  const linkedIds = people.map((p) => p.uid).filter((id): id is string => !!id).join(',');
  useEffect(() => {
    if (!linkedIds) return;
    let cancelled = false;
    Promise.all(linkedIds.split(',').map(async (uid) => [uid, (await getProfile(uid).catch(() => null))?.displayName ?? ''] as const))
      .then((pairs) => { if (!cancelled) setNames(Object.fromEntries(pairs)); });
    return () => { cancelled = true; };
  }, [linkedIds]);

  useEffect(() => { if (said) saidRef.current?.focus(); }, [said]);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-28 pt-4">
      <Helmet><title>People — Showbook — The Stub Live</title></Helmet>
      <header className="mb-3">
        <h1 className="sb-display sb-print text-6xl text-stub-text">People</h1>
        <p className="mt-2 text-sm text-stub-muted">Everyone you have listed under “Who came”. This list is yours: nobody else sees it.</p>
      </header>
      <SectionTabs />

      {loading && <p role="status" className="py-16 text-center text-stub-muted">Loading your shows…</p>}
      {!loading && error && <p role="alert" className="mt-6 rounded-lg border border-stub-coral p-4 text-stub-coral">{error} Check your connection and reload the page.</p>}

      {!loading && !error && people.length === 0 && (
        <div className="py-16 text-center">
          <h2 className="font-display text-3xl font-extrabold uppercase text-stub-text">Nobody listed yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-stub-muted">When you add a show, type who came with you. They appear here, with every show you were at together.</p>
        </div>
      )}

      {!loading && !error && people.length > 0 && (
        <>
          <p ref={saidRef} tabIndex={-1} role="status" className="mt-3 min-h-5 text-sm font-semibold text-stub-text">{said}</p>
          <div className="mt-2 max-w-sm">
            <label htmlFor={searchId} className="mb-1 block text-sm font-semibold text-stub-text">Find a name</label>
            <input id={searchId} type="search" autoComplete="off" className={control} value={words} onChange={(e) => setWords(e.target.value)} />
          </div>
          <p className="mt-2 text-sm text-stub-muted" aria-live="polite">
            {shown.length === people.length ? `${plural(people.length, 'person', 'people')}.` : `${shown.length} of ${plural(people.length, 'person', 'people')}.`}
          </p>
          <ul className="mt-2 divide-y divide-stub-border">
            {shown.map((person) => {
              const toInvite = showsToInvite(stubs, person);
              const alsoSame = maybeSame(person.name, people);
              return (
                <li key={person.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                  <div className="min-w-48 flex-1">
                    <p className="break-words text-lg font-semibold text-stub-text">{person.name}</p>
                    <p className="text-sm text-stub-muted">
                      {plural(person.shows, 'show')}{person.lastDay ? ` · last on ${lastShow(person.lastDay)}` : ''}
                    </p>
                    {(person.linked > 0 || person.invited > 0) && (
                      <p className="text-sm text-stub-text">
                        {person.linked > 0 && `Linked${person.uid && names[person.uid] && names[person.uid] !== person.name ? ` as ${names[person.uid]}` : ''} on ${plural(person.linked, 'show')}`}
                        {person.linked > 0 && person.invited > 0 && ' · '}
                        {person.invited > 0 && `Invited on ${plural(person.invited, 'show')}`}
                      </p>
                    )}
                    {alsoSame.length > 0 && <p className="text-sm text-stub-amber">Maybe the same as {alsoSame.map((n) => `“${n}”`).join(', ')}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link to="/stubs" state={{ person: person.name }} className={quietButton}>
                      See their shows<span className="sr-only">: {person.name}</span>
                    </Link>
                    {people.length > 1 && (
                      <button type="button" className={quietButton} onClick={() => { setSaid(''); setMerging(person); }}>
                        Merge<span className="sr-only"> {person.name} with another name</span>
                      </button>
                    )}
                    {toInvite.length > 0 && (
                      <button type="button" className={quietButton} onClick={() => { setSaid(''); setInviting({ person, stubIds: toInvite }); }}>
                        {toInvite.length === 1 ? 'Invite' : person.linked + person.invited > 0 ? `Invite to the other ${toInvite.length}` : `Invite to all ${toInvite.length}`}
                        <span className="sr-only"> {person.name}{toInvite.length === 1 ? ' to your show together' : ' shows'}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {merging && (
        <MergeDialog
          key={merging.name}
          person={merging}
          people={people}
          stubs={stubs}
          onClose={(message) => { setMerging(null); if (message) setSaid(message); }}
        />
      )}
      {inviting && (
        <InviteAllDialog
          key={inviting.person.name}
          person={inviting.person}
          stubIds={inviting.stubIds}
          onClose={(shows) => {
            const name = inviting.person.name;
            setInviting(null);
            // The Invite button the dialog came from may have gone; the message takes focus.
            if (shows > 0) setSaid(`${name} is invited to ${plural(shows, 'show')}, with one link. Send it yourself if you have not yet.`);
          }}
        />
      )}
    </div>
  );
}
