import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cancelInvitation, createInvitation, invitationError, invitationLink } from '@/services/firebase/invitations';
import { getProfile } from '@/services/firebase/profiles';
import type { StubRecord } from '@/types';
import { formatShowDate } from '../lib/format';
import { peopleOf, type Person } from '../lib/people';
import { ModalDialog } from './ModalDialog';

const quietButton = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover disabled:opacity-60';
const primaryButton = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim disabled:opacity-60';
const textLink = 'text-stub-amber underline underline-offset-4';
const smallHeading = 'font-mono text-xs font-semibold uppercase tracking-wider text-stub-muted';

interface WhoCameProps {
  /** The owner's own show. This section is never shown to anyone else. */
  stub: StubRecord;
  editLink: string;
}

/**
 * The people on a show, for its owner: each typed name, whether it has been invited or linked,
 * and the way to invite them. Other people's names are the owner's alone to see.
 */
export function WhoCame({ stub, editLink }: WhoCameProps): React.JSX.Element {
  const headingId = useId();
  const people = useMemo(() => peopleOf(stub), [stub]);
  const going = stub.status === 'going';

  const [inviting, setInviting] = useState<Person | null>(null);
  const [cancelling, setCancelling] = useState<Person | null>(null);
  const [said, setSaid] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  const listRef = useRef<HTMLUListElement>(null);

  /**
   * A dialog hands focus back to the button that opened it, but inviting or cancelling swaps
   * that button for another. When focus has been dropped, put it on that person's row again.
   */
  function refocus(name: string): void {
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const rows = Array.from(listRef.current?.querySelectorAll<HTMLLIElement>('li[data-person]') ?? []);
      rows.find((row) => row.dataset.person === name)?.querySelector<HTMLElement>('button, a')?.focus();
    });
  }

  // The names linked people go by, for "linked as …".
  const linkedIds = people.map((p) => p.uid).filter((id): id is string => !!id).join(',');
  useEffect(() => {
    if (!linkedIds) return;
    let cancelled = false;
    Promise.all(linkedIds.split(',').map(async (uid) => [uid, (await getProfile(uid).catch(() => null))?.displayName ?? ''] as const))
      .then((pairs) => { if (!cancelled) setNames(Object.fromEntries(pairs)); });
    return () => { cancelled = true; };
  }, [linkedIds]);

  return (
    <section className="mt-5" aria-labelledby={headingId}>
      <h2 id={headingId} className={smallHeading}>{going ? 'Who is going' : 'Who came'}</h2>

      {people.length === 0 ? (
        <p className="mt-1 text-stub-muted">
          Nobody listed yet.{' '}
          <Link to={editLink} className={`inline-flex min-h-6 items-center ${textLink}`}>Add who {going ? 'is going' : 'came'}</Link>
          , then invite them to add this show to their own.
        </p>
      ) : (
        <ul ref={listRef} className="mt-1 divide-y divide-stub-border">
          {people.map((person) => (
            <li key={person.name} data-person={person.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <p className="min-w-0 break-words">
                <span className="font-semibold text-stub-text">{person.name}</span>
                {person.state === 'invited' && <span className="text-stub-muted"> · Invited</span>}
                {person.state === 'linked' && (
                  <span className="text-stub-muted">
                    {' · Linked'}
                    {person.uid && names[person.uid] && names[person.uid] !== person.name && <> as {names[person.uid]}</>}
                  </span>
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                {person.state === 'typed' && (
                  <button type="button" className={quietButton} onClick={() => { setSaid(''); setInviting(person); }}>
                    Invite<span className="sr-only"> {person.name} to this show</span>
                  </button>
                )}
                {person.state === 'invited' && (
                  <>
                    <button type="button" className={quietButton} onClick={() => { setSaid(''); setInviting(person); }}>
                      Show link<span className="sr-only"> for {person.name}</span>
                    </button>
                    <button type="button" className={quietButton} onClick={() => { setSaid(''); setCancelling(person); }}>
                      Cancel invitation<span className="sr-only"> for {person.name}</span>
                    </button>
                  </>
                )}
                {person.state === 'linked' && person.uid && (
                  <Link to={`/user/${encodeURIComponent(person.uid)}`} className={quietButton}>
                    Profile<span className="sr-only"> of {names[person.uid] || person.name}</span>
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <p role="status" className="min-h-5 text-sm text-stub-amber">{said}</p>

      {inviting && (
        <InviteDialog
          key={`invite:${inviting.name}`}
          stub={stub}
          person={inviting}
          onClose={() => { refocus(inviting.name); setInviting(null); }}
        />
      )}
      {cancelling && (
        <CancelDialog
          key={`cancel:${cancelling.name}`}
          person={cancelling}
          onClose={(done) => {
            if (done) setSaid(`The invitation for ${cancelling.name} is cancelled. Its link no longer works.`);
            refocus(cancelling.name);
            setCancelling(null);
          }}
        />
      )}
    </section>
  );
}

/** Make an invitation link for one name, and send it: the app itself contacts nobody. */
function InviteDialog({ stub, person, onClose }: { stub: StubRecord; person: Person; onClose: () => void }): React.JSX.Element {
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  // Closing goes through the dialog itself, so it hands focus back before this is removed.
  const [open, setOpen] = useState(true);
  const [inviteId, setInviteId] = useState(person.inviteId ?? '');
  // D2: sharing is on for the person inviting, said here, and theirs to switch off. Once they
  // have chosen on the show itself, that choice stands and this dialog only reports it.
  const chosen = typeof stub.shareWithGroup === 'boolean';
  const [share, setShare] = useState(stub.shareWithGroup ?? true);
  const sharing = chosen ? stub.shareWithGroup === true : share;
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const [said, setSaid] = useState('');

  const going = stub.status === 'going';
  const link = inviteId ? invitationLink(inviteId) : '';
  const canShare = typeof navigator.share === 'function';
  const day = formatShowDate(stub, 'long');
  const shareText = going
    ? `I'm going to ${stub.artistName} at ${stub.venueName}. Are you in? Add it to your shows:`
    : `Were you at ${stub.artistName} at ${stub.venueName}? Add it to your shows:`;

  async function makeLink(): Promise<void> {
    setWorking(true);
    setProblem('');
    try {
      setInviteId(await createInvitation(stub.id, person.name, share));
      setSaid('The link is ready.');
      // The button just pressed is replaced by the link; put focus on the link.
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
    <ModalDialog open={open} title={`Invite ${person.name}`} onClose={onClose}>
      <p className="mt-2 text-stub-text">
        You get a link to send to {person.name} yourself, by message or however you like. The app does not
        contact them, and never learns their number or address.
      </p>
      {/* With a link already made, the link comes first: it is what they came back for. */}
      {link && (
        <div className="mt-4">
          <label htmlFor={fieldId} className="block text-sm font-semibold text-stub-text">Invitation link</label>
          <input
            id={fieldId}
            ref={field}
            readOnly
            value={link}
            onFocus={(e) => e.currentTarget.select()}
            className="mt-1 block min-h-11 w-full rounded-lg border border-stub-border-light bg-stub-bg px-3 font-mono text-sm text-stub-text"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={primaryButton} onClick={copy}>Copy link</button>
            {canShare && (
              <button
                type="button"
                className={quietButton}
                onClick={() => { navigator.share({ title: 'The Stub Live', text: shareText, url: link }).catch(() => {}); }}
              >
                Send with another app
              </button>
            )}
          </div>
        </div>
      )}

      <h3 className="mt-4 text-sm font-semibold text-stub-text">What {person.name} will see</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-stub-text">
        <li>
          Before they sign in, they see your name and the show: {stub.artistName} at {stub.venueName}
          {day ? `, ${day}` : ''}. Nothing else.
        </li>
        <li>When they accept, the show is added to their own shows with its setlist and poster.</li>
        <li>
          {sharing
            ? 'They also see your rating, scores, highlights, standout song, write-up and described photos of this show, because sharing is on.'
            : 'They see nothing else of yours, because sharing is off.'}
          {' '}They never see your private notes, your links, or the other names you typed.
        </li>
        <li>What they add to their own copy stays theirs unless they choose to share it with you.</li>
        <li>The link works once and lasts 30 days. You can cancel it before it is used.</li>
      </ul>

      {!link && !chosen && (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3">
          <input type="checkbox" className="h-6 w-6 shrink-0" checked={share} onChange={(e) => setShare(e.target.checked)} />
          <span className="text-stub-text">Share my rating, write-up and described photos of this show with the people linked on it</span>
        </label>
      )}
      {(link || chosen) && (
        <p className="mt-3 text-sm text-stub-muted">
          Sharing with the people on this show is {sharing ? 'on' : 'off'}. You can change it on the show’s page, under “People on this show”, once someone has accepted.
        </p>
      )}

      {!link && (
        <div className="mt-4">
          <button type="button" className={primaryButton} onClick={makeLink} disabled={working}>
            {working ? 'Making the link…' : 'Make the link'}
          </button>
        </div>
      )}

      <p role="status" className="mt-2 min-h-5 text-sm text-stub-amber">{said}</p>
      <p role="alert" className="min-h-5 text-sm text-stub-coral">{problem}</p>
      <div className="mt-1 flex justify-end">
        <button type="button" className={quietButton} onClick={() => setOpen(false)}>{link ? 'Done' : 'Not now'}</button>
      </div>
    </ModalDialog>
  );
}

/** Confirm before a link someone may already have been sent stops working. */
function CancelDialog({ person, onClose }: { person: Person; onClose: (done: boolean) => void }): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const done = useRef(false);

  async function cancel(): Promise<void> {
    if (!person.inviteId) return;
    setWorking(true);
    setProblem('');
    try {
      await cancelInvitation(person.inviteId);
      done.current = true;
      setOpen(false);
    } catch (err) {
      setWorking(false);
      setProblem(invitationError(err, 'The invitation could not be cancelled. Check your connection and try again.'));
    }
  }

  return (
    <ModalDialog open={open} title="Cancel this invitation?" onClose={() => onClose(done.current)}>
      <p className="mt-2 text-stub-text">
        The link you made for {person.name} will stop working. You can invite them again later with a new link.
      </p>
      <p role="alert" className="mt-2 min-h-5 text-sm text-stub-coral">{problem}</p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" className={quietButton} onClick={() => setOpen(false)} disabled={working}>Keep it</button>
        <button type="button" className={primaryButton} onClick={cancel} disabled={working}>
          {working ? 'Cancelling…' : 'Cancel the invitation'}
        </button>
      </div>
    </ModalDialog>
  );
}
