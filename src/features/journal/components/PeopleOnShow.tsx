import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { invitationError } from '@/services/firebase/invitations';
import { getProfile } from '@/services/firebase/profiles';
import { getGroup, leaveGroup, removeFromGroup, setSharing, watchPages } from '@/services/firebase/sharing';
import type { SharedPage, ShowGroup, StubRecord } from '@/types';
import { mySharing, namesList, peopleOnShow, sharedPhotos, type PersonOnShow } from '../lib/sharing';
import { ModalDialog } from './ModalDialog';
import { PhotoGallery } from './PhotoGallery';

const quietButton = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover disabled:opacity-60';
const dangerButton = 'inline-flex min-h-11 items-center justify-center rounded-lg border-2 border-stub-coral px-4 text-sm font-semibold text-stub-coral hover:bg-stub-surface-hover disabled:opacity-60';
const textLink = 'text-stub-amber underline underline-offset-4';
const smallHeading = 'font-mono text-xs font-semibold uppercase tracking-wider text-stub-muted';

const VIBES: { key: 'energy' | 'crowd' | 'sound' | 'intimacy'; label: string }[] = [
  { key: 'energy', label: 'Energy' },
  { key: 'crowd', label: 'Crowd' },
  { key: 'sound', label: 'Sound' },
  { key: 'intimacy', label: 'Intimacy' },
];

/** A note about photos that is true of every photo in the app, said wherever sharing stops. */
const PHOTO_LIMIT = 'A photo that someone has already opened can still be reached by its web address.';

interface PeopleOnShowProps {
  /** The signed-in person's own show. This section is never shown on anyone else's. */
  stub: StubRecord;
  me: string;
  editLink: string;
}

/** What one person shared of the night: their rating, scores, highlights, song, write-up and photos. */
function SharedNight({ person, page, stub }: { person: PersonOnShow; page: SharedPage; stub: StubRecord }): React.JSX.Element {
  const rating = Math.round(page.rating ?? 0);
  const vibes = VIBES.filter(({ key }) => typeof page.vibeRating?.[key] === 'number');
  const photos = sharedPhotos(page, person.name);
  return (
    <div className="mt-2 space-y-3">
      {rating > 0 && (
        <p className="text-xl text-stub-amber">
          <span aria-hidden="true">{'★'.repeat(Math.min(5, rating))}{'☆'.repeat(Math.max(0, 5 - rating))}</span>
          <span className="sr-only">{person.name} rated it {rating} out of 5</span>
        </p>
      )}
      {vibes.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
          {vibes.map(({ key, label }) => (
            <div key={key}>
              <dt className="text-sm text-stub-muted">{label}</dt>
              <dd className="font-mono text-sm text-stub-text">{page.vibeRating?.[key]} out of 5</dd>
            </div>
          ))}
        </dl>
      )}
      {(page.highlights?.length ?? 0) > 0 && (
        <div>
          <p className="text-sm text-stub-muted">Highlights</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {page.highlights!.map((highlight) => (
              <li key={highlight} className="rounded-full border border-stub-border-light px-3 py-0.5 text-sm text-stub-text">{highlight}</li>
            ))}
          </ul>
        </div>
      )}
      {page.standoutSong && (
        <p className="text-stub-text"><span className="text-sm text-stub-muted">Standout song: </span>{page.standoutSong}</p>
      )}
      {page.writeUp && <p className="whitespace-pre-line break-words text-stub-text">{page.writeUp}</p>}
      {photos.length > 0 && <PhotoGallery photos={photos} stub={stub} />}
    </div>
  );
}

/**
 * The people linked on a show, for the person whose show it is: what each of the others has
 * chosen to share of the night, the switch for sharing your own, and the way to leave.
 *
 * Built for the usual case, where one person has shared and the rest have not: someone who
 * has shared nothing is listed by name and nothing more.
 */
export function PeopleOnShow({ stub, me, editLink }: PeopleOnShowProps): React.JSX.Element | null {
  const headingId = useId();
  const sharingHelpId = useId();
  const groupId = stub.groupId ?? '';
  // Who is in the group, with their names and pictures. Kept with the group it is about.
  const [loaded, setLoaded] = useState<{ groupId: string; group: ShowGroup | null; profiles: Record<string, { displayName?: string; avatar?: string } | null> } | null>(null);
  // What each of them shares, followed as it changes.
  const [pages, setPages] = useState<{ groupId: string; pages: SharedPage[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState('');
  const [leftNote, setLeftNote] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [removing, setRemoving] = useState<PersonOnShow | null>(null);
  const leftRef = useRef<HTMLParagraphElement>(null);
  const saidRef = useRef<HTMLParagraphElement>(null);
  // Set when the control that had focus is about to go, so the message that replaces it takes focus.
  const focusSaid = useRef(false);

  // Reloaded when the people linked on my show change (someone joined, left or was removed).
  const linked = (stub.companionLinks ?? []).map((l) => l.uid ?? '').filter(Boolean).join(',');
  const load = useCallback(async (): Promise<void> => {
    if (!groupId) return;
    try {
      const group = await getGroup(groupId);
      const others = group ? group.members.filter((uid) => uid !== me) : [];
      const profiles = await Promise.all(others.map(async (uid) => [uid, await getProfile(uid).catch(() => null)] as const));
      setLoaded({ groupId, group, profiles: Object.fromEntries(profiles) });
      setFailed(false);
    } catch {
      setFailed(true);
    }
    // `linked` is not read here: it is what says the people on the show have changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, me, linked]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!groupId) return;
    // The pages are followed, not fetched once: a person's page is written a moment after they
    // switch sharing on, and should appear without reloading.
    return watchPages(groupId, (found) => setPages({ groupId, pages: found }), () => setPages({ groupId, pages: [] }));
  }, [groupId, linked]);

  const known = loaded && loaded.groupId === groupId ? loaded : null;
  const knownPages = pages && pages.groupId === groupId ? pages.pages : null;
  const people = useMemo(
    () => (known && knownPages ? (known.group ? peopleOnShow(me, stub, known.group, knownPages, known.profiles) : []) : null),
    // `linked` stands for the part of `stub` that matters here: who is linked on it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [known, knownPages, me, linked],
  );
  useEffect(() => { if (leftNote && !groupId) leftRef.current?.focus(); }, [leftNote, groupId]);
  useEffect(() => {
    if (!said || !focusSaid.current) return;
    focusSaid.current = false;
    saidRef.current?.focus();
  }, [said]);

  // After leaving, or removing the only other person, the group is gone from my show. Say so
  // where the section was.
  if (!groupId) {
    return leftNote ? <p ref={leftRef} tabIndex={-1} role="status" className="mt-5 text-stub-text">{leftNote}</p> : null;
  }

  // The show names a group I am not in (it has closed, or the record is stale): nothing to show.
  if (known && !known.group) return null;

  const sharing = stub.shareWithGroup === true;
  const mine = mySharing(stub);
  const names = namesList((people ?? []).map((p) => p.name));

  async function toggle(on: boolean): Promise<void> {
    setProblem('');
    try {
      await setSharing(stub.id, on);
      setSaid(on
        ? 'Sharing is on. The others will see your part of this show in a few seconds.'
        : `Sharing is off. The others can no longer see your part of this show. ${PHOTO_LIMIT}`);
    } catch {
      setProblem('That could not be saved. Check your connection and try again.');
    }
  }

  return (
    <section className="mt-6" aria-labelledby={headingId}>
      <h2 id={headingId} className={smallHeading}>People on this show</h2>

      {failed ? (
        <p role="alert" className="mt-1 text-stub-coral">The people on this show could not be loaded. Check your connection and reload the page.</p>
      ) : people === null ? (
        <p role="status" className="mt-1 text-stub-muted">Loading the people on this show…</p>
      ) : (
        <>
          <ul className="mt-1 divide-y divide-stub-border">
            {people.map((person) => (
              <li key={person.uid} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <h3 className="flex min-w-0 items-center gap-2 break-words text-lg font-semibold text-stub-text">
                    {person.avatar && <img src={person.avatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" />}
                    {person.name}
                  </h3>
                  {/* Their profile is linked from "Who came", just above, beside the name I typed for them. */}
                  {person.invitedByMe && (
                    <button type="button" className={quietButton} onClick={() => { setSaid(''); setRemoving(person); }}>
                      Remove<span className="sr-only"> {person.name} from this show</span>
                    </button>
                  )}
                </div>
                {person.page && <SharedNight person={person} page={person.page} stub={stub} />}
              </li>
            ))}
          </ul>

          <div className="mt-3 rounded-lg border border-stub-border-light p-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="h-6 w-6 shrink-0"
                checked={sharing}
                aria-describedby={sharingHelpId}
                onChange={(e) => { void toggle(e.target.checked); }}
              />
              <span className="font-semibold text-stub-text">Share mine with the people on this show</span>
            </label>
            <p id={sharingHelpId} className="mt-1 text-sm text-stub-muted">
              {sharing
                ? `${names || 'The people on this show'} can see your rating, scores, highlights, standout song, write-up and described photos of this show. Never your private notes, your links, or the names you typed.`
                : `Off: nothing of yours is shared with ${names || 'the people on this show'}, beyond that you were there. This is separate from Private and Public.`}
            </p>
            {sharing && !mine.anything && (
              <p className="mt-1 text-sm text-stub-text">
                There is nothing of yours to share yet.{' '}
                <Link to={editLink} className={`inline-flex min-h-6 items-center ${textLink}`}>Add your rating, photos or write-up</Link>
              </p>
            )}
            {sharing && mine.photosHeldBack > 0 && (
              <p className="mt-1 text-sm text-stub-text">
                {mine.photosHeldBack === 1 ? '1 photo is' : `${mine.photosHeldBack} photos are`} not shared yet, because {mine.photosHeldBack === 1 ? 'it has' : 'they have'} no description.{' '}
                <Link to={editLink} className={`inline-flex min-h-6 items-center ${textLink}`}>
                  Describe {mine.photosHeldBack === 1 ? 'it' : 'them'}
                </Link>
              </p>
            )}
          </div>

          <p ref={saidRef} tabIndex={-1} role="status" className="mt-2 min-h-5 text-sm text-stub-amber">{said}</p>
          <p role="alert" className="min-h-5 text-sm text-stub-coral">{problem}</p>

          <button type="button" className={quietButton} onClick={() => { setSaid(''); setLeaving(true); }}>
            Leave the people on this show
          </button>
        </>
      )}

      {/*
        What follows a leave or a removal is done as soon as the server answers, not when the
        dialog closes: my show changes at the same moment, and this section (with the dialog in
        it) may already have gone.
      */}
      {leaving && (
        <ConfirmDialog
          title="Leave the people on this show?"
          body={`Your show stays in your Showbook, with everything you added to it. You stop seeing what ${names || 'the others'} shared, and they stop seeing yours. The names you typed stay. ${PHOTO_LIMIT}`}
          confirm="Leave"
          working="Leaving…"
          keep="Stay"
          failure="You could not be taken off this show. Check your connection and try again."
          run={async () => {
            await leaveGroup(groupId);
            setLeftNote('You have left the people on this show. It is still in your Showbook.');
          }}
          onClose={() => setLeaving(false)}
        />
      )}
      {removing && (
        <ConfirmDialog
          key={removing.uid}
          title={`Remove ${removing.name}?`}
          body={`${removing.name} keeps their own copy of the show. They stop seeing what you and the others shared, and you stop seeing theirs. The name you typed for them stays on your show. ${PHOTO_LIMIT}`}
          confirm={`Remove ${removing.name}`}
          working="Removing…"
          keep="Keep them"
          failure="They could not be removed. Check your connection and try again."
          run={async () => {
            const { name, uid } = removing;
            await removeFromGroup(groupId, uid);
            // The button that opened the dialog goes with the person; the message takes focus.
            focusSaid.current = true;
            setSaid(`${name} is no longer linked on this show.`);
            // If they were the only other person, this whole section goes: say it there too.
            setLeftNote(`${name} is no longer linked on this show. Nobody else is linked on it now.`);
            void load();
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  );
}

interface ConfirmDialogProps {
  title: string;
  body: string;
  confirm: string;
  working: string;
  keep: string;
  failure: string;
  run: () => Promise<void>;
  onClose: () => void;
}

/** Ask before leaving or removing: both take something away from someone. */
function ConfirmDialog({ title, body, confirm, working, keep, failure, run, onClose }: ConfirmDialogProps): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function go(): Promise<void> {
    setBusy(true);
    setProblem('');
    try {
      await run();
      setOpen(false);
    } catch (err) {
      setBusy(false);
      setProblem(invitationError(err, failure));
    }
  }

  return (
    <ModalDialog open={open} title={title} onClose={onClose}>
      <p className="mt-2 text-stub-text">{body}</p>
      <p role="alert" className="mt-2 min-h-5 text-sm text-stub-coral">{problem}</p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" className={quietButton} onClick={() => setOpen(false)} disabled={busy}>{keep}</button>
        <button type="button" className={dangerButton} onClick={() => { void go(); }} disabled={busy}>{busy ? working : confirm}</button>
      </div>
    </ModalDialog>
  );
}
