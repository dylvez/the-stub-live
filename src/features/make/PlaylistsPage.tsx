import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useAuth } from '@/contexts/AuthContext';
import { ModalDialog } from '@/features/journal/components/ModalDialog';
import { SectionTabs } from '@/features/journal/components/SectionTabs';
import { plural } from '@/features/journal/lib/format';
import { useMyStubs } from '@/features/journal/useMyStubs';
import { AppleError, createInApple, findOnApple, libraryUrl } from './playlists/apple';
import { buildPlaylist, draftFromSaved, fileNameFor, firstValue, playlistCsv, playlistSources, playlistText } from './playlists/build';
import { DraftPanel } from './playlists/DraftPanel';
import { SourceForm } from './playlists/SourceForm';
import { deletePlaylist, savePlaylist, watchPlaylists } from './playlists/store';
import type { PlaylistChoice, PlaylistDraft, SavedPlaylist } from './playlists/types';
import { download } from './wrapped/render';

const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim';
const quiet = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover';
const textLink = 'text-stub-amber underline underline-offset-4';

const START: PlaylistChoice = { kind: 'year', value: '', order: 'played', covers: true, tape: false, picks: new Set() };

/** Playlists made from the setlists of the shows a person saw. */
export function PlaylistsPage(): React.JSX.Element {
  const id = useId();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const { stubs, loading } = useMyStubs();
  const [params, setParams] = useSearchParams();

  const sources = useMemo(() => playlistSources(stubs), [stubs]);
  const byId = useMemo(() => new Map(stubs.map((s) => [s.id, s])), [stubs]);
  const showOf = (showId: string) => byId.get(showId);

  const [chosen, setChosen] = useState<PlaylistChoice>(START);
  const [draft, setDraft] = useState<PlaylistDraft | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedPlaylist[] | null>(null);
  const [savedError, setSavedError] = useState(false);
  const [deleting, setDeleting] = useState<SavedPlaylist | null>(null);
  const draftHeading = useRef<HTMLHeadingElement>(null);
  const savedHeading = useRef<HTMLHeadingElement>(null);
  const libraryLink = useRef<HTMLAnchorElement>(null);
  const focusDraft = useRef(false);
  const focusLibrary = useRef(false);

  // Until a year, artist or venue is picked, the first one on offer is used.
  const choice = useMemo<PlaylistChoice>(
    () => (chosen.value || chosen.kind === 'shows' || chosen.kind === 'songs' ? chosen : { ...chosen, value: firstValue(sources, chosen.kind) }),
    [chosen, sources],
  );

  useEffect(() => {
    if (!uid) return;
    return watchPlaylists(uid, (list) => { setSaved(list); setSavedError(false); }, () => setSavedError(true));
  }, [uid]);

  // "Make a playlist from this setlist" on a show page arrives as ?show=<id>.
  const fromShow = params.get('show');
  useEffect(() => {
    if (!fromShow || loading) return;
    if (sources.shows.some((s) => s.id === fromShow)) {
      const next: PlaylistChoice = { ...START, kind: 'shows', picks: new Set([fromShow]) };
      setChosen(next);
      focusDraft.current = true;
      setDraft(buildPlaylist(stubs, next));
      setStatus('');
    }
    setParams({}, { replace: true });
  }, [fromShow, loading, sources.shows, stubs, setParams]);

  // Move to the playlist when one is built or opened, and to its Apple Music link once created.
  useEffect(() => {
    if (focusDraft.current && draft) { focusDraft.current = false; draftHeading.current?.focus(); }
    if (focusLibrary.current && draft?.appleLibraryId) { focusLibrary.current = false; libraryLink.current?.focus(); }
  }, [draft]);

  function build(): void {
    const next = buildPlaylist(stubs, choice);
    focusDraft.current = true;
    setDraft(next);
    setStatus(`Built “${next.name}”: ${plural(next.tracks.length, 'song')}.`);
  }

  async function find(): Promise<void> {
    if (!draft || busy) return;
    if (draft.tracks.length === 0) { setStatus('There are no songs to look up.'); return; }
    setBusy(true);
    try {
      const tracks = await findOnApple(draft.tracks, (done, total) => setStatus(`Looking up songs on Apple Music: ${done} of ${total}…`));
      const found = tracks.filter((t) => t.appleId).length;
      // The list may have been edited while the lookup ran, so answers are matched back by song.
      const key = (t: { artist: string; title: string; cover: string }): string => `${t.artist}\n${t.title}\n${t.cover}`;
      const answers = new Map(tracks.map((t) => [key(t), t]));
      setDraft((current) => (current ? {
        ...current,
        tracks: current.tracks.map((t) => {
          const answer = answers.get(key(t));
          return answer && answer.apple !== undefined ? { ...t, apple: answer.apple, appleId: answer.appleId } : t;
        }),
      } : current));
      setStatus(`Found ${found} of ${tracks.length} songs on Apple Music.${found < tracks.length ? ' Songs not found are left out when the playlist is created.' : ''}`);
    } catch (error) {
      setStatus(error instanceof AppleError ? error.message : 'Could not reach Apple Music. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function create(): Promise<void> {
    if (!draft || busy || !uid) return;
    const ids = draft.tracks.map((t) => t.appleId ?? '').filter(Boolean);
    if (ids.length === 0) { setStatus('Find the songs on Apple Music first.'); return; }
    setBusy(true);
    try {
      const made = await createInApple(draft.name.trim() || 'Untitled playlist', draft.description, ids, setStatus);
      const next = { ...draft, appleLibraryId: made.libraryId };
      const savedId = await savePlaylist(uid, next).catch(() => next.id);
      focusLibrary.current = true;
      setDraft({ ...next, id: savedId });
      setStatus(`Created “${next.name}” in Apple Music with ${plural(made.added, 'song')}.${made.failed ? ` ${plural(made.failed, 'song')} could not be added.` : ''}`);
    } catch (error) {
      setStatus(error instanceof AppleError ? error.message : 'Apple Music sign-in was cancelled, so nothing was created.');
    } finally {
      setBusy(false);
    }
  }

  async function save(): Promise<void> {
    if (!draft || busy || !uid) return;
    setBusy(true);
    try {
      const savedId = await savePlaylist(uid, draft);
      setDraft((current) => (current ? { ...current, id: savedId } : current));
      setStatus(`Saved “${draft.name.trim() || 'Untitled playlist'}”.`);
    } catch {
      setStatus('Could not save the playlist. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  async function copy(): Promise<void> {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(playlistText(draft, showOf));
      setStatus(`Copied ${plural(draft.tracks.length, 'song')} as text.`);
    } catch {
      setStatus('Copying is blocked in this browser. Use Download spreadsheet instead.');
    }
  }

  function downloadCsv(): void {
    if (!draft) return;
    // The first character tells spreadsheet apps the file is UTF-8, so accents come through.
    const url = URL.createObjectURL(new Blob(['﻿', playlistCsv(draft, showOf)], { type: 'text/csv;charset=utf-8' }));
    const name = fileNameFor(draft.name);
    download(url, name);
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setStatus(`Downloaded ${name}.`);
  }

  function open(playlist: SavedPlaylist): void {
    focusDraft.current = true;
    setDraft(draftFromSaved(playlist));
    setStatus(`Opened “${playlist.name}”.`);
  }

  async function confirmDelete(): Promise<void> {
    if (!deleting || !uid) return;
    const gone = deleting;
    setDeleting(null);
    try {
      await deletePlaylist(uid, gone.id);
      if (draft?.id === gone.id) setDraft({ ...draft, id: null });
      setStatus(`Deleted the saved playlist “${gone.name}”.`);
    } catch {
      setStatus('Could not delete the playlist. Check your connection and try again.');
    }
    savedHeading.current?.focus();
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-4">
      <Helmet><title>Playlists — Make — The Stub Live</title></Helmet>

      <header className="mb-3">
        <p className="font-mono text-sm uppercase tracking-wider text-stub-muted">
          <Link to="/make" className="inline-flex min-h-6 items-center text-stub-amber underline underline-offset-4">Make</Link> · Playlists
        </p>
        <h1 className="sb-display sb-print mt-1 text-5xl text-stub-text sm:text-6xl">Make a playlist</h1>
        <p className="mt-2 max-w-prose text-sm text-stub-muted">
          From the setlists of the shows you saw: a year, an artist, a venue, or shows and songs you pick. Copy it, download it,
          or find the songs on Apple Music and put the playlist in your library.
        </p>
      </header>

      <SectionTabs />

      {loading && <p role="status" className="py-16 text-center text-stub-muted">Loading your shows…</p>}

      {!loading && sources.shows.length === 0 && (
        <div className="py-16 text-center">
          <h2 className="font-display text-3xl font-extrabold uppercase text-stub-text">No setlists yet</h2>
          <p className="mx-auto mt-2 max-w-sm text-stub-muted">
            Playlists are made from setlists. Add a setlist to a show you went to, or import your shows and their setlists come along.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link to="/stubs" className={primary}>Go to your shows</Link>
            <Link to="/stubs/import" className={quiet}>Import shows</Link>
          </div>
        </div>
      )}

      {!loading && sources.shows.length > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <p className="mb-2 text-sm text-stub-muted">
              {plural(sources.shows.length, 'show')} with a setlist so far, of {stubs.length}.
            </p>
            <SourceForm sources={sources} choice={choice} onChange={setChosen} onBuild={build} built={draft !== null} />
            {draft && (
              <DraftPanel
                draft={draft}
                onChange={setDraft}
                showOf={showOf}
                busy={busy}
                status={status}
                say={setStatus}
                onFind={() => { void find(); }}
                onCreate={() => { void create(); }}
                onSave={() => { void save(); }}
                onCopy={() => { void copy(); }}
                onDownload={downloadCsv}
                headingRef={draftHeading}
                libraryLinkRef={libraryLink}
              />
            )}
          </div>

          <aside aria-labelledby={`${id}-saved`} className="min-w-0">
            <h2 id={`${id}-saved`} ref={savedHeading} tabIndex={-1} className="font-display text-2xl font-extrabold uppercase text-stub-text">Saved playlists</h2>
            {!draft && <p role="status" className="mt-1 min-h-5 text-sm text-stub-text">{status}</p>}
            {savedError && <p className="mt-2 text-sm text-stub-text">Your saved playlists could not be loaded. Check your connection.</p>}
            {!savedError && saved === null && <p className="mt-2 text-sm text-stub-muted">Loading…</p>}
            {saved?.length === 0 && <p className="mt-2 text-sm text-stub-muted">Nothing saved yet. Build one, then choose Save.</p>}
            {saved && saved.length > 0 && (
              <ul className="mt-2 divide-y divide-stub-border border-y border-stub-border">
                {saved.map((playlist) => (
                  <li key={playlist.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <div className="min-w-0 flex-1 basis-40">
                      <button type="button" onClick={() => open(playlist)} className={`${textLink} min-h-6 break-words text-left font-semibold`}>
                        {playlist.name}<span className="sr-only"> (open to edit)</span>
                      </button>
                      <p className="text-sm text-stub-muted">
                        {plural(playlist.tracks.length, 'song')}
                        {playlist.appleLibraryId && (
                          <> · <a href={libraryUrl(playlist.appleLibraryId)} target="_blank" rel="noreferrer" className={`${textLink} inline-flex min-h-6 items-center`}>
                            in Apple Music<span className="sr-only">: {playlist.name} (opens in a new tab)</span>
                          </a></>
                        )}
                      </p>
                    </div>
                    <button type="button" onClick={() => setDeleting(playlist)} className="inline-flex min-h-9 items-center justify-center rounded-lg border border-stub-border-light px-3 text-sm font-medium text-stub-text hover:bg-stub-surface-hover">
                      Delete<span className="sr-only"> saved playlist: {playlist.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-sm text-stub-muted">
              To create a playlist in Apple Music you sign in to Apple Music in Apple’s own window. This app never sees your
              Apple password. It needs an Apple Music subscription.
            </p>
          </aside>
        </div>
      )}

      <ModalDialog open={deleting !== null} title="Delete this playlist?" onClose={() => setDeleting(null)}>
        <p className="mt-2 text-stub-text">
          “{deleting?.name}” will be removed from your saved playlists. A copy already in Apple Music stays there.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setDeleting(null)} className={quiet}>Keep it</button>
          <button type="button" onClick={() => { void confirmDelete(); }} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-coral px-4 text-sm font-semibold text-stub-bg">Delete</button>
        </div>
      </ModalDialog>
    </div>
  );
}
