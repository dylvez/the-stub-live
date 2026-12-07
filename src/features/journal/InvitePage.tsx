import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth } from '@/contexts/AuthContext';
import { acceptInvitation, getInvitation, invitationError } from '@/services/firebase/invitations';
import type { Invitation } from '@/types';
import { parseIsoDay, isIsoDay } from './lib/dates';
import { invitationProblem, myShowFor, type InvitationProblem } from './lib/people';
import { useMyStubs } from './useMyStubs';

const quietButton = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover disabled:opacity-60';
const primaryButton = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim disabled:opacity-60';
const textLink = 'text-stub-amber underline underline-offset-4';

type Loaded =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'failed' }
  | { status: 'ready'; invitation: Invitation };

const PROBLEMS: Record<Exclude<InvitationProblem, 'own'>, (from: string) => string> = {
  cancelled: (from) => `This invitation was cancelled. Ask ${from} for a new link.`,
  used: (from) => `This invitation has already been used. Each link works once, so ask ${from} for a new one.`,
  lapsed: (from) => `This invitation has lapsed. Ask ${from} for a new link.`,
};

function longDay(iso: string): string {
  if (!isIsoDay(iso)) return '';
  return parseIsoDay(iso).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

/**
 * Where an invitation link lands. Signed out, it shows who is asking and which show, and
 * nothing more. Signed in, it adds the show to the person's own shows, or links the one they
 * already have. Saying "this isn't me" stores nothing.
 */
export function InvitePage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading, signInWithGoogle } = useAuth();
  const { stubs, loading: stubsLoading } = useMyStubs();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState('');
  const [now] = useState(() => Date.now());

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    getInvitation(id)
      .then((invitation) => { if (!cancelled) setLoaded(invitation ? { status: 'ready', invitation } : { status: 'missing' }); })
      .catch(() => { if (!cancelled) setLoaded({ status: 'failed' }); });
    return () => { cancelled = true; };
  }, [id]);

  const frame = (title: string, body: React.ReactNode): React.JSX.Element => (
    <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-6">
      <Helmet>
        <title>{`${title} — The Stub Live`}</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      {body}
    </div>
  );

  if (!id || loaded.status === 'missing') {
    return frame('Invitation not found', (
      <>
        <h1 className="font-display text-3xl font-extrabold uppercase text-stub-text">Invitation not found</h1>
        <p className="mt-2 text-stub-text">There is no invitation at this address. Check that the whole link was copied.</p>
        <Link to="/" className={`mt-4 inline-flex min-h-11 items-center ${textLink}`}>Go to the home page</Link>
      </>
    ));
  }
  if (loaded.status === 'loading' || authLoading) {
    return frame('Invitation', <p role="status" className="py-16 text-center text-stub-muted">Loading the invitation…</p>);
  }
  if (loaded.status === 'failed') {
    return frame('Invitation', (
      <>
        <h1 className="font-display text-3xl font-extrabold uppercase text-stub-text">The invitation did not load</h1>
        <p className="mt-2 text-stub-text">Check your connection and open the link again.</p>
      </>
    ));
  }

  const { invitation } = loaded;
  const show = invitation.shows[0];
  const from = invitation.fromName || 'Someone';
  const day = longDay(show?.showDate ?? '');
  const stopped = invitationProblem(invitation, user?.uid ?? null, now);
  const alreadyMine = !!user && invitation.acceptedBy === user.uid;
  const mine = user && show && !alreadyMine ? myShowFor(show, stubs) : null;

  async function accept(existingStubId?: string): Promise<void> {
    setWorking(true);
    setProblem('');
    try {
      const result = await acceptInvitation(invitation.id, existingStubId);
      navigate(`/stub/${encodeURIComponent(result.stubId)}`, { replace: true, state: alreadyMine ? {} : { justLinked: from } });
    } catch (err) {
      setWorking(false);
      setProblem(invitationError(err, 'That did not work. Check your connection and try again.'));
    }
  }

  async function signIn(): Promise<void> {
    setProblem('');
    try {
      await signInWithGoogle();
    } catch {
      setProblem('Signing in did not finish. Try again.');
    }
  }

  if (!show) {
    return frame('Invitation', <p className="py-16 text-center text-stub-text">This invitation is empty. Ask {from} for a new link.</p>);
  }

  return frame(`${from} invited you`, (
    <>
      <h1 className="font-display text-3xl font-extrabold uppercase text-stub-text">{from} invited you</h1>
      <p className="mt-3 text-stub-text">{show.going ? `${from} is going to` : `${from} went to`}</p>

      <div className="mt-2 rounded-lg border-2 border-stub-border-light bg-stub-surface p-4">
        <p className="sb-display break-words text-4xl text-stub-text">{show.artistName}</p>
        <p className="mt-2 text-lg text-stub-text">{show.venueName}</p>
        <p className="font-mono text-sm text-stub-muted">
          {day ? <time dateTime={show.showDate}>{day}</time> : 'Date unknown'}
        </p>
      </div>

      <p className="mt-2 text-stub-text">{show.going ? 'and asks if you are in.' : 'and says you were there too.'}</p>

      {stopped === 'own' && (
        <div className="mt-5">
          <p className="text-stub-text">This is your own invitation. Send this page’s link to the person you {show.going ? 'are going' : 'went'} with.</p>
          <Link to={`/stub/${encodeURIComponent(invitation.stubIds[0] ?? '')}`} className={`mt-2 inline-flex min-h-11 items-center ${textLink}`}>Back to the show</Link>
        </div>
      )}

      {stopped && stopped !== 'own' && (
        <div className="mt-5">
          <p className="rounded-lg border border-stub-coral p-3 text-stub-text">{PROBLEMS[stopped](from)}</p>
          <Link to="/" className={`mt-2 inline-flex min-h-11 items-center ${textLink}`}>Go to the home page</Link>
        </div>
      )}

      {!stopped && !user && (
        <div className="mt-5">
          <p className="text-stub-text">
            The Stub Live keeps a record of the shows you have been to. Sign in and this one is added to your own
            shows, with its setlist and poster.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={primaryButton} onClick={signIn}>Sign in with Google to add it</button>
            <Link to="/" className={quietButton}>This isn’t me</Link>
          </div>
          <p className="mt-3 text-sm text-stub-muted">
            By signing in, you agree to the{' '}
            <Link to="/terms" className={`inline-flex min-h-6 items-center ${textLink}`}>Terms</Link>.{' '}
            <Link to="/privacy" className={`inline-flex min-h-6 items-center ${textLink}`}>Privacy</Link>{' '}
            explains what the app keeps and who sees it. “This isn’t me” stores nothing about you.
          </p>
        </div>
      )}

      {!stopped && user && stubsLoading && (
        <p role="status" className="mt-5 text-stub-muted">Checking your shows…</p>
      )}

      {!stopped && user && !stubsLoading && (
        <div className="mt-5">
          {alreadyMine ? (
            <>
              <p className="text-stub-text">You have already added this show.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={primaryButton} onClick={() => accept()} disabled={working}>
                  {working ? 'Opening…' : 'Open my show'}
                </button>
              </div>
            </>
          ) : mine ? (
            <>
              <p className="text-stub-text">
                You already have this show: {mine.artistName} at {mine.venueName}. Linking it changes nothing you
                have written, rated or added. It records that you and {from} were both there, and lets you see
                what {from} chose to share of the night. They see nothing of yours unless you switch on sharing.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={primaryButton} onClick={() => accept(mine.id)} disabled={working}>
                  {working ? 'Linking…' : `Link my show with ${from}’s`}
                </button>
                <button type="button" className={quietButton} onClick={() => accept()} disabled={working}>
                  It’s a different show: add it as new
                </button>
                <Link to="/" className={quietButton}>This isn’t me</Link>
              </div>
            </>
          ) : (
            <>
              <p className="text-stub-text">
                It is added to your own shows with its setlist and poster, and starts as private. {from} is told
                that you accepted. You can then see what {from} chose to share of the night. They see nothing
                you add to your copy unless you switch on sharing for it.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={primaryButton} onClick={() => accept()} disabled={working}>
                  {working ? 'Adding…' : 'Add it to my shows'}
                </button>
                <Link to="/" className={quietButton}>This isn’t me</Link>
              </div>
            </>
          )}
        </div>
      )}

      <p role="alert" className="mt-3 min-h-5 text-sm text-stub-coral">{problem}</p>
    </>
  ));
}
