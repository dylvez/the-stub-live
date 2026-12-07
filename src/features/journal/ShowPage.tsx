import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { collection, deleteDoc, doc, getDocs, query, where } from 'firebase/firestore';
import { Helmet } from 'react-helmet-async';
import { CommentSection } from '@/components/stub/CommentSection';
import { ReactionBar } from '@/components/stub/ReactionBar';
import { useAuth } from '@/contexts/AuthContext';
import { useStub } from '@/hooks/useStub';
import { db } from '@/services/firebase/config';
import { deleteStubPhoto } from '@/services/firebase/storage';
import type { StubRecord } from '@/types';
import { Disclosure } from './components/Disclosure';
import { ModalDialog } from './components/ModalDialog';
import { PhotoGallery } from './components/PhotoGallery';
import { SetlistView } from './components/SetlistView';
import { ShowArt } from './components/ShowCard';
import { VideoList } from './components/VideoList';
import { PeopleOnShow } from './components/PeopleOnShow';
import { WhoCame } from './components/WhoCame';
import { stubShowDate } from './lib/dates';
import { festivalOf } from './lib/festival';
import { cityLine, formatShowDate, plural, whereLine } from './lib/format';
import { leadArt, leadPhoto, photoAlt, photosMissingAlt, posterKind, safeLink } from './lib/photos';
import { ordinal, relationsFor } from './lib/relations';
import { songCount } from './lib/setlist';
import { useMyStubs } from './useMyStubs';

const VIBES = [
  { key: 'energy', label: 'Energy' },
  { key: 'crowd', label: 'Crowd' },
  { key: 'sound', label: 'Sound' },
  { key: 'intimacy', label: 'Intimacy' },
] as const;

const VISIBILITY_WORDS = {
  public: 'Public: anyone signed in can see this',
  // No longer offered. It never did anything: such a show has always behaved as Private.
  friends: 'Private',
  private: 'Private: only you can see this',
} as const;

const SHARE_SITES: Record<string, { label: string; url: (text: string, link: string) => string }> = {
  x: { label: 'X', url: (text, link) => `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}` },
  facebook: { label: 'Facebook', url: (_text, link) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}` },
  threads: { label: 'Threads', url: (text, link) => `https://threads.net/intent/post?text=${encodeURIComponent(`${text}\n${link}`)}` },
};

const quietButton = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover';
const textLink = 'text-stub-amber underline underline-offset-4';
const smallHeading = 'font-mono text-xs font-semibold uppercase tracking-wider text-stub-muted';

/** A list of other shows, each a link. Used for "other times", "also at this venue" and so on. */
function ShowLinks({ title, shows, current, limit = 8 }: { title: string; shows: StubRecord[]; current?: string; limit?: number }): React.JSX.Element | null {
  const [all, setAll] = useState(false);
  if (shows.length === 0) return null;
  const visible = all ? shows : shows.slice(0, limit);
  return (
    <section className="mt-6">
      <h2 className={smallHeading}>{title}</h2>
      <ul className="mt-1 divide-y divide-stub-border">
        {visible.map((s) => (
          <li key={s.id}>
            {s.id === current ? (
              <span aria-current="page" className="flex min-h-11 flex-col justify-center py-1">
                <span className="font-semibold text-stub-text">{s.artistName}</span>
                <span className="text-sm text-stub-muted">This show</span>
              </span>
            ) : (
              <Link to={`/stub/${encodeURIComponent(s.id)}`} className="flex min-h-11 flex-col justify-center py-1 hover:bg-stub-surface">
                <span className="font-semibold text-stub-text">{s.artistName}</span>
                <span className="text-sm text-stub-muted">{formatShowDate(s, 'short')} · {s.venueName}</span>
              </Link>
            )}
          </li>
        ))}
      </ul>
      {shows.length > limit && !all && (
        <button type="button" onClick={() => setAll(true)} className={`mt-1 inline-flex min-h-11 items-center ${textLink}`}>
          Show all {shows.length}
        </button>
      )}
    </section>
  );
}

/** One show: the page for a single stub. */
export function ShowPage(): React.JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, userData } = useAuth();
  const { stub, isLoading, error } = useStub(id);
  const { stubs: myStubs } = useMyStubs();

  const [justPublished, setJustPublished] = useState(() => !!(location.state as { justPublished?: boolean } | null)?.justPublished);
  // Set when this show has just been added or linked from an invitation: who invited them.
  const [justLinked, setJustLinked] = useState(() => (location.state as { justLinked?: string } | null)?.justLinked ?? '');
  const [shareOpen, setShareOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [others, setOthers] = useState<{ id: string; displayName?: string; rating?: number }[]>([]);

  const isOwner = !!user && !!stub && stub.userId === user.uid;
  const eventId = stub?.eventId;
  const uid = user?.uid;

  // Other people's public stubs for the same event.
  useEffect(() => {
    if (!eventId || !uid) return;
    let cancelled = false;
    getDocs(query(collection(db, 'stubs'), where('eventId', '==', eventId), where('visibility', '==', 'public')))
      .then((snapshot) => {
        if (cancelled) return;
        setOthers(snapshot.docs
          .map((d) => ({ id: d.id, userId: d.data().userId as string, displayName: d.data().displayName as string | undefined, rating: d.data().rating as number | undefined }))
          .filter((s) => s.userId !== uid && s.id !== id));
      })
      .catch(() => { /* this list is a nicety; the page works without it */ });
    return () => { cancelled = true; };
  }, [eventId, uid, id]);

  // The "published" note shows once, then goes; clear it from history so Back does not repeat it.
  useEffect(() => {
    if (!justPublished) return;
    window.history.replaceState({}, '');
    const timer = setTimeout(() => setJustPublished(false), 6000);
    return () => clearTimeout(timer);
  }, [justPublished]);

  // The same for "linked with …", which stays until dismissed: it carries a next step.
  useEffect(() => {
    if (justLinked) window.history.replaceState({}, '');
  }, [justLinked]);

  const relations = useMemo(
    () => (stub && isOwner ? relationsFor(stub, myStubs) : null),
    [stub, isOwner, myStubs],
  );
  const festival = useMemo(
    () => (stub && isOwner ? festivalOf(stub, myStubs) : null),
    [stub, isOwner, myStubs],
  );

  if (isLoading) {
    return <p role="status" className="py-16 text-center text-stub-muted">Loading this show…</p>;
  }

  if (!stub) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="font-display text-3xl font-extrabold uppercase text-stub-text">Show not found</h1>
        <p className="mt-2 text-stub-muted">{error ?? 'There is no show at this address.'}</p>
        <Link to="/stubs" className={`mt-4 inline-flex min-h-11 items-center ${textLink}`}>Back to all shows</Link>
      </div>
    );
  }

  const rating = stub.rating ?? 0;
  const vibe = stub.vibeRating;
  const highlights = stub.highlights ?? [];
  const story = stub.narrative?.body?.trim() ?? '';
  const songs = songCount(stub.setlist);
  const videos = stub.videos ?? [];
  // Visitors only see photos that have a description; the owner sees them all.
  const photos = (stub.photos ?? []).filter((p) => isOwner || !!p.alt?.trim());
  const links = isOwner ? stub.links ?? [] : [];
  const hero = leadPhoto({ photos });
  // Somebody else's pictures of the show: its poster, and photos from reviews. Shown with credit.
  const poster = stub.poster?.url ? stub.poster : null;
  const coverage = stub.coveragePhotos ?? [];
  const art = leadArt({ photos, poster: poster ?? undefined });
  const undescribed = photosMissingAlt(photos).length;
  const city = cityLine(stub);
  const hasDay = !!stubShowDate(stub);
  const pageLink = window.location.href;
  const shareText = `Just saw ${stub.artistName} at ${stub.venueName}`;
  const linkedSites = Object.keys(SHARE_SITES).filter((key) => !!userData?.socialLinks?.[key as keyof NonNullable<typeof userData.socialLinks>]);
  const canShareNatively = typeof navigator.share === 'function';

  const editParams = new URLSearchParams({ editId: stub.id, artist: stub.artistName, venue: stub.venueName });
  if (stub.eventId) editParams.set('eventId', stub.eventId);
  const editLink = `/create?${editParams.toString()}`;

  async function copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(pageLink);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function removeStub(): Promise<void> {
    if (!stub) return;
    setDeleting(true);
    setDeleteError('');
    try {
      // Stored photos go too, so nothing of this show is left behind.
      const stored = [...(stub.photos ?? []), ...(stub.coveragePhotos ?? []), ...(stub.poster ? [stub.poster] : [])];
      await Promise.all(stored.flatMap((p) => [p.storageRef, p.thumbRef]).filter((ref): ref is string => !!ref).map(deleteStubPhoto));
      await deleteDoc(doc(db, 'stubs', stub.id));
      navigate('/stubs', { replace: true });
    } catch {
      setDeleting(false);
      setDeleteError('This show could not be deleted. Check your connection and try again.');
    }
  }

  const facts: { term: string; value: React.ReactNode }[] = [];
  if (stub.genre) facts.push({ term: 'Genre', value: stub.genre });
  if (relations?.timesSeen) {
    facts.push({ term: 'Times seen', value: `Your ${ordinal(relations.timesSeen.nth)} time seeing ${relations.timesSeen.artist}, of ${relations.timesSeen.total}` });
  }
  if (relations && relations.daysSinceLast !== null && relations.daysSinceLast > 0) {
    facts.push({ term: 'Since the show before', value: plural(relations.daysSinceLast, 'day') });
  }
  if (stub.standoutSong) facts.push({ term: 'Standout song', value: stub.standoutSong });

  return (
    <article className="mx-auto w-full max-w-4xl px-4 pb-28 pt-2">
      <Helmet>
        <title>{`${stub.artistName} at ${stub.venueName} — The Stub Live`}</title>
        {stub.visibility === 'public' && <meta property="og:title" content={`${stub.artistName} at ${stub.venueName}`} />}
        {stub.visibility === 'public' && <meta property="og:description" content={[formatShowDate(stub, 'long'), story.slice(0, 140)].filter(Boolean).join(' · ')} />}
        {stub.visibility === 'public' && <meta property="og:type" content="article" />}
        {stub.visibility === 'public' && <meta property="og:url" content={pageLink} />}
        {stub.visibility === 'public' && hero && <meta property="og:image" content={hero.url} />}
        {stub.visibility === 'public' && <meta name="twitter:card" content={hero ? 'summary_large_image' : 'summary'} />}
      </Helmet>

      <nav aria-label="Breadcrumb">
        <Link to={isOwner ? '/stubs' : '/'} className={`inline-flex min-h-11 items-center text-sm font-semibold ${textLink}`}>
          <span aria-hidden="true">←&nbsp;</span>{isOwner ? 'All shows' : 'Home'}
        </Link>
      </nav>

      <div aria-live="polite">
        {justPublished && (
          <p className="mb-3 rounded-lg border border-stub-amber bg-stub-surface p-3 text-center font-semibold text-stub-amber">
            Saved. This show is in your Showbook.
          </p>
        )}
        {justLinked && isOwner && (
          <div className="mb-3 rounded-lg border border-stub-amber bg-stub-surface p-3">
            <p className="font-semibold text-stub-amber">This show is in your Showbook, linked with {justLinked}.</p>
            <p className="mt-1 text-sm text-stub-text">
              It has the facts only. Your rating, photos and write-up are yours to add, and only you see them
              unless you switch on sharing below. What {justLinked} shared of the night is under “People on this show”.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link to={editLink} className={quietButton}>Add yours</Link>
              <button type="button" onClick={() => setJustLinked('')} className={quietButton}>Dismiss</button>
            </div>
          </div>
        )}
      </div>

      <header className="grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-60 sm:mx-0">
          <figure>
            <ShowArt stub={{ ...stub, photos }} festival={festival} big alt={art?.from === 'poster' ? art.alt || `${posterKind(poster ?? {})} for ${stub.artistName}` : hero ? photoAlt(hero, stub) : ''} />
            {poster && art?.from === 'poster' && (
              <figcaption className="mt-2 break-words text-xs text-stub-muted">
                {posterKind(poster)}
                {safeLink(poster.sourceUrl) && (
                  <> · <a href={safeLink(poster.sourceUrl)!} target="_blank" rel="noreferrer" className={`inline-flex min-h-6 items-center ${textLink}`}>
                    {poster.sourceName?.trim() || 'Source'}<span className="sr-only"> (opens in a new tab)</span>
                  </a></>
                )}
                {poster.note?.trim() && ` · ${poster.note.trim()}`}
              </figcaption>
            )}
          </figure>
        </div>
        <div className="min-w-0">
          {festival && <p className="font-mono text-sm uppercase tracking-wider text-stub-amber">{festival.name} {festival.year}</p>}
          <h1 className="sb-display sb-print break-words text-5xl text-stub-text sm:text-6xl">{stub.artistName}</h1>
          <p className="mt-3 text-lg text-stub-text">
            {stub.venueName}
            {city && <span className="text-stub-muted"> · {city}</span>}
          </p>
          <p className="font-mono text-sm text-stub-muted">
            {hasDay ? <time dateTime={stubShowDate(stub)}>{formatShowDate(stub, 'long')}</time> : 'Date unknown'}
          </p>
          <p className="mt-2 flex flex-wrap gap-2 text-sm">
            {stub.status === 'going' && <span className="rounded-full border border-stub-cyan px-3 py-0.5 font-medium text-stub-cyan">Going</span>}
            {isOwner && <span className="rounded-full border border-stub-border-light px-3 py-0.5 text-stub-muted">{VISIBILITY_WORDS[stub.visibility]}</span>}
            {isOwner && stub.import && stub.import.confidence !== 'exact' && (
              <span className="rounded-full border border-stub-amber px-3 py-0.5 text-stub-amber">Imported: please check the details</span>
            )}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {stub.visibility === 'public' && (
              <button type="button" onClick={() => { setCopied(false); setShareOpen(true); }} className={quietButton}>Share</button>
            )}
            {isOwner && <Link to={editLink} className={quietButton}>Edit</Link>}
          </div>
        </div>
      </header>

      <div className="sb-perf my-5" aria-hidden="true" />

      {(rating > 0 || vibe) && (
        <section aria-labelledby="rating-heading">
          <h2 id="rating-heading" className={smallHeading}>How it was</h2>
          {rating > 0 && (
            <p className="mt-1 text-2xl text-stub-amber">
              <span aria-hidden="true">{'★'.repeat(rating)}{'☆'.repeat(Math.max(0, 5 - rating))}</span>
              <span className="sr-only">Rated {rating} out of 5</span>
            </p>
          )}
          {vibe && (
            <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
              {VIBES.map(({ key, label }) => (
                <div key={key}>
                  <dt className="text-sm text-stub-muted">{label}</dt>
                  <dd className="font-mono text-sm text-stub-text">
                    {vibe[key]} out of 5
                    <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded-full bg-stub-surface-hover">
                      <span className="block h-full rounded-full bg-stub-amber" style={{ width: `${(Math.min(5, Math.max(0, vibe[key])) / 5) * 100}%` }} />
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      {facts.length > 0 && (
        <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 md:grid-cols-3">
          {facts.map(({ term, value }) => (
            <div key={term}>
              <dt className={smallHeading}>{term}</dt>
              <dd className="mt-0.5 font-semibold text-stub-text">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Other people's names are the owner's to see. A visitor to a public show is not shown them. */}
      {isOwner && <WhoCame stub={stub} editLink={editLink} />}
      {/* What the people linked on this show chose to share of the night, on my own copy of it. */}
      {isOwner && user && <PeopleOnShow stub={stub} me={user.uid} editLink={editLink} />}

      {highlights.length > 0 && (
        <section className="mt-5" aria-labelledby="highlights-heading">
          <h2 id="highlights-heading" className={smallHeading}>Highlights</h2>
          <ul className="mt-1 flex flex-wrap gap-2">
            {highlights.map((h) => (
              <li key={h} className="rounded-full border border-stub-amber px-3 py-0.5 text-sm text-stub-amber">{h}</li>
            ))}
          </ul>
        </section>
      )}

      {story && (
        <Disclosure title="The story">
          <p className="max-w-prose whitespace-pre-wrap text-base leading-relaxed text-stub-text">{story}</p>
        </Disclosure>
      )}

      {stub.setlist && songs > 0 && (
        <Disclosure title="Setlist" detail={plural(songs, 'song')}>
          <SetlistView setlist={stub.setlist} />
          {isOwner && (
            <Link to={`/make/playlists?show=${encodeURIComponent(stub.id)}`} className={`mt-2 inline-flex min-h-11 items-center ${textLink}`}>
              Make a playlist from this setlist
            </Link>
          )}
        </Disclosure>
      )}

      {videos.length > 0 && (
        <Disclosure title="Videos" detail={plural(videos.length, 'video')}>
          <VideoList videos={videos} />
        </Disclosure>
      )}

      {photos.length > 0 && (
        <Disclosure title="Photos" detail={plural(photos.length, 'photo')}>
          <PhotoGallery photos={photos} stub={stub} />
          {isOwner && undescribed > 0 && (
            <p className="mt-3 text-sm text-stub-text">
              {undescribed === 1 ? '1 photo has' : `${undescribed} photos have`} no description yet. People using a screen reader
              hear only “photo”, and the show cannot be made public until each has one.{' '}
              <Link to={editLink} className={`inline-flex min-h-6 items-center ${textLink}`}>Add descriptions</Link>
            </p>
          )}
        </Disclosure>
      )}

      {coverage.length > 0 && (
        <Disclosure title="From reviews" detail={plural(coverage.length, 'photo')}>
          <p className="mb-3 text-sm text-stub-muted">Pictures other people took of this show. Each is credited, with a link to where it was found.</p>
          <PhotoGallery photos={coverage} stub={stub} />
        </Disclosure>
      )}

      {links.length > 0 && (
        <section className="mt-6" aria-labelledby="links-heading">
          <h2 id="links-heading" className={smallHeading}>Links</h2>
          <ul className="mt-1">
            {links.map((link) => (
              <li key={link.url}>
                <a href={link.url} target="_blank" rel="noreferrer" className={`inline-flex min-h-11 items-center ${textLink}`}>
                  {link.label}<span className="sr-only"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isOwner && stub.privateNotes && (
        <section className="mt-6 rounded-lg border border-dashed border-stub-border-light p-3" aria-labelledby="notes-heading">
          <h2 id="notes-heading" className={smallHeading}>Your private notes</h2>
          <p className="mt-1 whitespace-pre-wrap text-stub-text">{stub.privateNotes}</p>
          <p className="mt-1 text-sm text-stub-muted">Only you see these, even if this show is public.</p>
        </section>
      )}

      {isOwner && relations && (
        <>
          {festival ? (
            <ShowLinks title={`Your ${festival.name} ${festival.year} sets`} shows={festival.sets} current={stub.id} limit={40} />
          ) : (
            <ShowLinks title="Also that day" shows={relations.sameDay} />
          )}
          <ShowLinks title="Other times you saw them" shows={relations.otherTimes} />
          {festival ? (
            // The festival's own sets are listed above; here, only other years.
            <ShowLinks
              title={`Other years at ${stub.venueName}`}
              shows={relations.alsoAtVenue.filter((s) => !festival.sets.some((set) => set.id === s.id))}
              limit={5}
            />
          ) : (
            <ShowLinks title={`Also at ${stub.venueName}`} shows={relations.alsoAtVenue} limit={5} />
          )}
        </>
      )}

      {others.length > 0 && (
        <section className="mt-6" aria-labelledby="others-heading">
          <h2 id="others-heading" className={smallHeading}>Others at this show</h2>
          <ul className="mt-1 flex flex-wrap gap-2">
            {others.map((other) => (
              <li key={other.id}>
                <Link to={`/stub/${encodeURIComponent(other.id)}`} className={quietButton}>
                  {other.displayName ?? 'Someone'}
                  {!!other.rating && <span className="ml-2 text-stub-muted">rated it {other.rating} out of 5</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {stub.visibility === 'public' && (
        <>
          <section className="mt-8" aria-labelledby="reactions-heading">
            <h2 id="reactions-heading" className={`${smallHeading} mb-2`}>Reactions</h2>
            <ReactionBar stubId={stub.id} reactions={stub.reactions ?? []} currentUserId={user?.uid ?? null} />
          </section>
          <CommentSection stubId={stub.id} comments={stub.comments ?? []} currentUserId={user?.uid ?? null} />
        </>
      )}

      {isOwner && relations && (relations.previous || relations.next) && (
        <nav aria-label="Previous and next show" className="mt-10 grid grid-cols-2 gap-3 border-t border-stub-border pt-4">
          {relations.previous ? (
            <Link to={`/stub/${encodeURIComponent(relations.previous.id)}`} rel="prev" className="flex min-h-11 flex-col rounded-lg p-2 hover:bg-stub-surface">
              <span className="font-mono text-xs uppercase tracking-wider text-stub-muted"><span aria-hidden="true">← </span>Show before</span>
              <span className="font-semibold text-stub-text">{relations.previous.artistName}</span>
              <span className="text-sm text-stub-muted">{formatShowDate(relations.previous, 'short')}</span>
            </Link>
          ) : <span />}
          {relations.next ? (
            <Link to={`/stub/${encodeURIComponent(relations.next.id)}`} rel="next" className="flex min-h-11 flex-col items-end rounded-lg p-2 text-right hover:bg-stub-surface">
              <span className="font-mono text-xs uppercase tracking-wider text-stub-muted">Show after<span aria-hidden="true"> →</span></span>
              <span className="font-semibold text-stub-text">{relations.next.artistName}</span>
              <span className="text-sm text-stub-muted">{formatShowDate(relations.next, 'short')}</span>
            </Link>
          ) : <span />}
        </nav>
      )}

      {/* Changing or removing this show, kept away from the top so Delete is never the first
          thing a thumb finds. */}
      {isOwner && (
        <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-stub-border pt-4">
          <Link to={editLink} className={quietButton}>Edit this show</Link>
          <button type="button" onClick={() => { setDeleteError(''); setDeleteOpen(true); }} className={`${quietButton} border-stub-coral text-stub-coral`}>
            Delete this show
          </button>
        </div>
      )}

      <ModalDialog open={shareOpen} title="Share this show" onClose={() => setShareOpen(false)}>
        <p className="mt-1 text-stub-muted">{whereLine(stub)}</p>
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" onClick={copyLink} className={quietButton}>Copy link</button>
          <p role="status" className="min-h-5 text-sm text-stub-amber">{copied ? 'Link copied.' : ''}</p>
          {canShareNatively && (
            <button
              type="button"
              className={quietButton}
              onClick={() => { navigator.share({ title: 'The Stub Live', text: shareText, url: pageLink }).catch(() => {}); setShareOpen(false); }}
            >
              Share with another app
            </button>
          )}
          {linkedSites.map((key) => (
            <a key={key} href={SHARE_SITES[key].url(shareText, pageLink)} target="_blank" rel="noreferrer" className={quietButton}>
              Share on {SHARE_SITES[key].label}<span className="sr-only"> (opens in a new tab)</span>
            </a>
          ))}
          <button type="button" onClick={() => setShareOpen(false)} className={`${quietButton} border-transparent`}>Close</button>
        </div>
      </ModalDialog>

      <ModalDialog open={deleteOpen} title="Delete this show?" onClose={() => { if (!deleting) setDeleteOpen(false); }}>
        <p className="mt-2 text-stub-text">
          {stub.artistName} at {stub.venueName} will be removed for good, with its photos, story and comments. This cannot be undone.
        </p>
        <p role="alert" className="mt-2 min-h-5 text-sm text-stub-coral">{deleteError}</p>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => setDeleteOpen(false)} disabled={deleting} className={quietButton}>Keep it</button>
          <button
            type="button"
            onClick={removeStub}
            disabled={deleting}
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-coral px-4 text-sm font-semibold text-stub-bg disabled:opacity-60"
          >
            {deleting ? 'Deleting…' : 'Delete for good'}
          </button>
        </div>
      </ModalDialog>
    </article>
  );
}
