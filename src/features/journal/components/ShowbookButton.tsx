import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, CalendarPlus, PenLine } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useMyStubs } from '../useMyStubs';
import { isIsoDay, toIsoDay } from '../lib/dates';
import { formatDay } from '../lib/format';
import { buttonStateFor, wasThereUrl, type ButtonState, type ShowPrefill } from '../lib/showbookLink';
import { addGoing, removeGoing } from '../showbookActions';

interface ShowbookButtonProps {
  show: ShowPrefill;
  /** Smaller, for dense lists such as the home feed's cards. */
  compact?: boolean;
}

const pillBase = 'inline-flex items-center rounded-md border-2 border-current font-semibold transition-colors';

/**
 * The one way into your Showbook from any show in the app, in three states:
 *   "I'm going"        a show today or later: one tap adds it, no form, with Undo.
 *   "I was there"      a show that has happened: opens the form with what this screen knows.
 *   "In your Showbook" the show is already there: links to it.
 * Clicks stop here, so a card around it does not also open.
 */
export function ShowbookButton({ show, compact = false }: ShowbookButtonProps): React.JSX.Element | null {
  const { user } = useAuth();
  const { stubs, loading } = useMyStubs();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const pill = `${pillBase} ${compact ? 'min-h-8 gap-1 px-2 text-xs' : 'min-h-9 gap-1.5 px-3 text-sm'}`;
  // After an add or an undo the control changes element (button ↔ link). Focus follows it
  // there once it has that state, so a keyboard user is not dropped back at the top.
  const [focusWhen, setFocusWhen] = useState<ButtonState['kind'] | null>(null);
  const control = useRef<HTMLElement | null>(null);
  // Set at once on a click, unlike state, so a quick second tap cannot add the show twice.
  const working = useRef(false);

  // The rest of the label, for screen readers: which show this button is about.
  const about = `${show.artistName} at ${show.venueName}, ${formatDay(show.showDate, 'short')}`;
  const stop = (e: React.MouseEvent): void => e.stopPropagation();

  const ready = isIsoDay(show.showDate) && !(user && loading);
  const state = buttonStateFor(user ? stubs : [], show, toIsoDay(new Date()));

  useEffect(() => {
    if (ready && focusWhen && state.kind === focusWhen && control.current) {
      control.current.focus();
      setFocusWhen(null);
    }
  }, [ready, focusWhen, state.kind]);

  // Without a real day there is no telling "going" from "was there", so offer nothing.
  if (!ready) return null;
  const setControl = (el: HTMLElement | null): void => { control.current = el; };

  async function goTo(): Promise<void> {
    if (working.current) return;
    if (!user) {
      navigate('/login');
      return;
    }
    working.current = true;
    setBusy(true);
    try {
      const id = await addGoing(user.uid, show);
      setAdded(id);
      setMessage(`Added ${show.artistName} to your Showbook.`);
      setFocusWhen('in-showbook');
    } catch {
      setMessage('Could not add it. Check your connection and try again.');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function undo(): Promise<void> {
    if (working.current || !added) return;
    working.current = true;
    setBusy(true);
    try {
      await removeGoing(added);
      setAdded(null);
      setMessage(`Took ${show.artistName} back out of your Showbook.`);
      setFocusWhen('going');
    } catch {
      setMessage('Could not undo. Open the show to delete it.');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  let element: React.JSX.Element;
  if (state.kind === 'in-showbook') {
    element = (
      <Link ref={setControl} to={`/stub/${state.stub.id}`} onClick={stop} className={`${pill} text-stub-green hover:bg-stub-green/10`}>
        <Check className="h-4 w-4" aria-hidden="true" />
        {state.stub.status === 'going' ? "You're going" : 'In your Showbook'}
        <span className="sr-only">: {about}</span>
      </Link>
    );
  } else if (state.kind === 'going') {
    element = (
      <button ref={setControl} type="button" onClick={(e) => { stop(e); void goTo(); }} aria-disabled={busy} className={`${pill} text-stub-violet hover:bg-stub-violet/10`}>
        <CalendarPlus className="h-4 w-4" aria-hidden="true" />
        {busy ? 'Adding…' : "I'm going"}
        <span className="sr-only">: {about}</span>
      </button>
    );
  } else {
    element = (
      <Link ref={setControl} to={wasThereUrl(show)} state={show.setlist ? { setlist: show.setlist } : undefined} onClick={stop} className={`${pill} text-stub-violet hover:bg-stub-violet/10`}>
        <PenLine className="h-4 w-4" aria-hidden="true" />
        I was there
        <span className="sr-only">: {about}</span>
      </Link>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2" onClick={stop}>
      {element}
      <span role="status" className="text-sm text-stub-text">
        {message}
        {added && (
          <>
            {' '}
            <button type="button" onClick={(e) => { stop(e); void undo(); }} aria-disabled={busy} className="inline-flex min-h-6 items-center text-stub-amber underline underline-offset-4">
              Undo<span className="sr-only">: take {show.artistName} back out</span>
            </button>
          </>
        )}
      </span>
    </span>
  );
}
