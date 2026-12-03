import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StubRecord } from '@/types';
import { stubShowDate } from '@/features/journal/lib/dates';
import { formatDay, plural } from '@/features/journal/lib/format';
import { DESCRIPTION_MAX, NAME_MAX, formatDuration, moveTrack } from './build';
import { libraryUrl } from './apple';
import type { PlaylistDraft, PlaylistTrack } from './types';

const fieldLabel = 'mb-1 block font-mono text-xs uppercase tracking-wider text-stub-muted';
const control = 'w-full rounded-lg border bg-stub-surface px-3 text-base text-stub-text';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim aria-disabled:cursor-not-allowed aria-disabled:bg-stub-surface-hover aria-disabled:text-stub-muted';
const quiet = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover aria-disabled:cursor-not-allowed aria-disabled:text-stub-muted';
const square = 'inline-flex h-11 min-w-11 items-center justify-center rounded-lg border border-stub-border-light px-2 text-base text-stub-text hover:bg-stub-surface-hover aria-disabled:cursor-not-allowed aria-disabled:border-stub-border aria-disabled:text-stub-muted aria-pressed:bg-stub-amber aria-pressed:text-stub-bg';
const textLink = 'text-stub-amber underline underline-offset-4';

type Act = 'up' | 'down' | 'remove';

interface DraftPanelProps {
  draft: PlaylistDraft;
  onChange: (draft: PlaylistDraft) => void;
  showOf: (id: string) => StubRecord | undefined;
  /** True while something is being looked up, created or saved. */
  busy: boolean;
  status: string;
  /** Say something in the status line. */
  say: (message: string) => void;
  onFind: () => void;
  onCreate: () => void;
  onSave: () => void;
  onCopy: () => void;
  onDownload: () => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  libraryLinkRef: React.RefObject<HTMLAnchorElement | null>;
}

/** The playlist being worked on: its name, its songs, and what can be done with it. */
export function DraftPanel({ draft, onChange, showOf, busy, status, say, onFind, onCreate, onSave, onCopy, onDownload, headingRef, libraryLinkRef }: DraftPanelProps): React.JSX.Element {
  const id = useId();
  const list = useRef<HTMLOListElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const focusNext = useRef<{ index: number; act: Act } | null>(null);
  const [playing, setPlaying] = useState(-1);

  const tracks = draft.tracks;
  const found = tracks.filter((t) => t.appleId);
  const looked = tracks.some((t) => t.apple !== undefined || t.appleId);
  const ms = tracks.reduce((sum, t) => sum + (t.apple?.ms ?? 0), 0);

  // After a song moves or is removed, keep the keyboard on the same song (or the next one).
  useEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    const row = list.current?.querySelector<HTMLElement>(`[data-track="${want.index}"]`);
    const button = row?.querySelector<HTMLElement>(`[data-act="${want.act}"]`) ?? row?.querySelector<HTMLElement>('[data-act="remove"]');
    (button ?? headingRef.current)?.focus();
  }, [tracks, headingRef]);

  const stopPreview = (): void => {
    audio.current?.pause();
    setPlaying(-1);
  };
  // Leaving the page stops the sample.
  useEffect(() => () => { audio.current?.pause(); }, []);

  function togglePreview(index: number, track: PlaylistTrack): void {
    if (playing === index) { stopPreview(); return; }
    const url = track.apple?.preview;
    if (!url) return;
    audio.current ??= new Audio();
    const player = audio.current;
    player.onended = () => setPlaying(-1);
    player.src = url;
    player.play().then(() => setPlaying(index)).catch(() => { setPlaying(-1); say('The sample could not be played.'); });
  }

  function move(index: number, by: -1 | 1): void {
    const to = index + by;
    if (to < 0 || to >= tracks.length) return;
    stopPreview();
    focusNext.current = { index: to, act: by === -1 ? 'up' : 'down' };
    onChange({ ...draft, tracks: moveTrack(tracks, index, by) });
    say(`${tracks[index].title} moved to ${to + 1} of ${tracks.length}.`);
  }

  function remove(index: number): void {
    stopPreview();
    focusNext.current = { index: Math.min(index, tracks.length - 2), act: 'remove' };
    onChange({ ...draft, tracks: tracks.filter((_, i) => i !== index) });
    say(`Removed ${tracks[index].title}. ${plural(tracks.length - 1, 'song')} left.`);
  }

  return (
    <section aria-labelledby={`${id}-h`} className="mt-4 rounded-lg border-2 border-stub-text bg-stub-surface p-4">
      <h2 id={`${id}-h`} ref={headingRef} tabIndex={-1} className="font-display text-3xl font-extrabold uppercase text-stub-text">Your playlist</h2>

      <div className="mt-3 grid grid-cols-1 gap-3">
        <div>
          <label htmlFor={`${id}-name`} className={fieldLabel}>Name</label>
          <input id={`${id}-name`} type="text" maxLength={NAME_MAX} value={draft.name} onChange={(e) => onChange({ ...draft, name: e.target.value })} className={`${control} min-h-11`} />
        </div>
        <div>
          <label htmlFor={`${id}-desc`} className={fieldLabel}>Description</label>
          <textarea id={`${id}-desc`} rows={2} maxLength={DESCRIPTION_MAX} value={draft.description} onChange={(e) => onChange({ ...draft, description: e.target.value })} className={`${control} py-2`} />
        </div>
      </div>

      <p className="mt-3 font-mono text-sm text-stub-text">
        {plural(tracks.length, 'song')}
        {looked && ` · ${found.length} found on Apple Music`}
        {ms > 0 && ` · ${formatDuration(ms)}`}
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onFind} aria-disabled={busy} className={quiet}>Find on Apple Music</button>
        <button type="button" onClick={onCreate} aria-disabled={busy} className={primary}>{draft.appleLibraryId ? 'Create again in Apple Music' : 'Create in Apple Music'}</button>
        <button type="button" onClick={onSave} aria-disabled={busy} className={quiet}>{draft.id ? 'Save changes' : 'Save'}</button>
        <button type="button" onClick={onCopy} className={quiet}>Copy as text</button>
        <button type="button" onClick={onDownload} className={quiet}>Download spreadsheet (CSV)</button>
      </div>

      {draft.appleLibraryId && (
        <p className="mt-3 text-sm text-stub-text">
          In your Apple Music library:{' '}
          <a ref={libraryLinkRef} href={libraryUrl(draft.appleLibraryId)} target="_blank" rel="noreferrer" className={textLink}>
            open “{draft.name}”<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      )}

      <p role="status" className="mt-2 min-h-5 break-words text-sm text-stub-text">{status}</p>

      {tracks.length === 0 && <p className="mt-3 text-stub-muted">No songs. Try another choice, or turn covers back on.</p>}

      {tracks.length > 0 && (
        <ol ref={list} className="mt-3 divide-y divide-stub-border border-t border-stub-border">
          {tracks.map((track, i) => {
            const show = showOf(track.showId);
            const song = track.apple;
            return (
              <li key={`${track.showId}:${track.title}:${i}`} data-track={i} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <span aria-hidden="true" className="w-7 shrink-0 text-right font-mono text-sm text-stub-muted">{i + 1}</span>
                {song?.art
                  ? <img src={song.art} alt="" width={44} height={44} loading="lazy" className="h-11 w-11 shrink-0 rounded" />
                  : <span aria-hidden="true" className="h-11 w-11 shrink-0 rounded border border-stub-border bg-stub-surface-hover" />}
                <div className="min-w-0 flex-1 basis-32">
                  <p className="break-words font-semibold text-stub-text">{track.title}</p>
                  <p className="break-words text-sm text-stub-muted">
                    {track.artist}
                    {track.cover && ` · ${track.cover} cover`}
                    {show && <> · <Link to={`/stub/${show.id}`} className={textLink}>{formatDay(stubShowDate(show), 'short')}</Link></>}
                    {(track.times ?? 1) > 1 && ` · played ${track.times} times`}
                  </p>
                  {song && <p className="break-words text-sm text-stub-muted">Apple Music: {song.name} — {song.artist}{song.album ? `, ${song.album}` : ''}</p>}
                  {song === null && <p className="text-sm text-stub-text">Not found on Apple Music</p>}
                  {song === undefined && track.appleId && <p className="text-sm text-stub-muted">On Apple Music</p>}
                </div>
                <div className="flex shrink-0 gap-1">
                  {song?.preview && (
                    <button type="button" onClick={() => togglePreview(i, track)} aria-pressed={playing === i} aria-label={`Play a sample: ${track.title}`} className={square}>
                      <span aria-hidden="true">{playing === i ? '■' : '▶'}</span>
                    </button>
                  )}
                  <button type="button" data-act="up" onClick={() => move(i, -1)} aria-disabled={i === 0} aria-label={`Move up: ${track.title}`} className={square}>
                    <span aria-hidden="true">↑</span>
                  </button>
                  <button type="button" data-act="down" onClick={() => move(i, 1)} aria-disabled={i === tracks.length - 1} aria-label={`Move down: ${track.title}`} className={square}>
                    <span aria-hidden="true">↓</span>
                  </button>
                  <button type="button" data-act="remove" onClick={() => remove(i)} aria-label={`Remove: ${track.title}`} className={square}>
                    <span aria-hidden="true">✕</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
