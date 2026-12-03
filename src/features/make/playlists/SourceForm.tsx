import { useDeferredValue, useId, useMemo, useState } from 'react';
import { stubShowDate } from '@/features/journal/lib/dates';
import { fold } from '@/features/journal/lib/filters';
import { formatDay, plural } from '@/features/journal/lib/format';
import { songCount } from '@/features/journal/lib/setlist';
import { showSongs } from '@/features/journal/lib/songs';
import { firstValue, type PlaylistSources } from './build';
import type { PlaylistChoice, SongOrder, SourceKind } from './types';

const KINDS: [SourceKind, string][] = [['year', 'A year'], ['artist', 'An artist'], ['venue', 'A venue'], ['shows', 'Shows you pick'], ['songs', 'Songs you pick']];
const ORDERS: [SongOrder, string][] = [['played', 'As played, show by show'], ['once', 'Each song once'], ['most', 'Most played first']];

const fieldLabel = 'mb-1 block font-mono text-xs uppercase tracking-wider text-stub-muted';
const control = 'min-h-11 w-full rounded-lg border bg-stub-surface px-3 text-base text-stub-text';
const choiceLabel = 'flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stub-text';
const box = 'h-5 w-5 shrink-0 accent-[var(--color-stub-amber)]';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim';

interface SourceFormProps {
  sources: PlaylistSources;
  choice: PlaylistChoice;
  onChange: (choice: PlaylistChoice) => void;
  /** Called with the choice when the form is sent and has something to build from. */
  onBuild: () => void;
  /** True once a playlist has been built, so the button says "Rebuild". */
  built: boolean;
}

/** What to make the playlist from, and how to order it. */
export function SourceForm({ sources, choice, onChange, onBuild, built }: SourceFormProps): React.JSX.Element {
  const id = useId();
  const [filter, setFilter] = useState('');
  const [problem, setProblem] = useState('');
  const query = fold(useDeferredValue(filter).trim());
  const picking = choice.kind === 'shows' || choice.kind === 'songs';
  const noun = choice.kind === 'shows' ? 'show' : 'song';

  const set = (change: Partial<PlaylistChoice>): void => { setProblem(''); onChange({ ...choice, ...change }); };
  const setKind = (kind: SourceKind): void => {
    setFilter('');
    set({ kind, value: firstValue(sources, kind), picks: new Set() });
  };
  const togglePick = (key: string, on: boolean): void => {
    const picks = new Set(choice.picks);
    if (on) picks.add(key); else picks.delete(key);
    set({ picks });
  };

  // Newest first. Each show is matched on its artist, venue, date and song titles.
  const listed = useMemo(() => {
    if (!picking) return [];
    return sources.shows.slice().reverse().map((show) => {
      const songs = showSongs(show);
      const about = fold(`${show.artistName} ${show.venueName} ${stubShowDate(show)}`);
      const showFits = !query || about.includes(query);
      return { show, showFits, songs, songFits: songs.filter((song) => showFits || fold(song.title).includes(query)) };
    }).filter((row) => row.showFits || row.songFits.length > 0);
  }, [picking, sources.shows, query]);

  const options = choice.kind === 'year' ? sources.years : choice.kind === 'artist' ? sources.artists : sources.venues;
  const pickerLabel = choice.kind === 'year' ? 'Year' : choice.kind === 'artist' ? 'Artist' : 'Venue';

  return (
    <form
      noValidate
      className="rounded-lg border-2 border-stub-text bg-stub-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (picking && choice.picks.size === 0) {
          setProblem(`Pick at least one ${noun} first.`);
          document.getElementById(`${id}-filter`)?.focus();
          return;
        }
        onBuild();
      }}
    >
      <fieldset>
        <legend className={fieldLabel}>Make it from</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {KINDS.map(([kind, label]) => (
            <label key={kind} className={choiceLabel}>
              <input type="radio" name={`${id}-kind`} checked={choice.kind === kind} onChange={() => setKind(kind)} className={box} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {!picking && (
        <div className="mt-3 max-w-md">
          <label htmlFor={`${id}-value`} className={fieldLabel}>{pickerLabel}</label>
          <select id={`${id}-value`} value={choice.value} onChange={(e) => set({ value: e.target.value })} className={control}>
            {options.map((option) => <option key={option.value} value={option.value}>{option.label} ({plural(option.count, 'show')})</option>)}
          </select>
        </div>
      )}

      {picking && (
        <div className="mt-3">
          <label htmlFor={`${id}-filter`} className={fieldLabel}>Find {noun}s</label>
          <input
            id={`${id}-filter`}
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Artist, venue, song…"
            autoComplete="off"
            aria-describedby={`${id}-picked`}
            className={`${control} max-w-md placeholder:text-stub-muted`}
          />
          <p id={`${id}-picked`} role="status" className="mt-1 text-sm text-stub-text">
            {plural(choice.picks.size, noun)} picked{problem ? `. ${problem}` : ''}
          </p>
          <div role="group" aria-label={choice.kind === 'shows' ? 'Shows' : 'Songs'} className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-stub-border-light p-2">
            {listed.length === 0 && <p className="p-2 text-sm text-stub-muted">Nothing matches.</p>}
            {choice.kind === 'shows' && listed.map(({ show }) => (
              <label key={show.id} className={`${choiceLabel} items-start py-2`}>
                <input type="checkbox" checked={choice.picks.has(show.id)} onChange={(e) => togglePick(show.id, e.target.checked)} className={`${box} mt-0.5`} />
                <span>
                  <strong className="font-semibold">{show.artistName}</strong>{' '}
                  <span className="text-stub-muted">{formatDay(stubShowDate(show), 'short')} · {show.venueName} · {plural(songCount(show.setlist), 'song')}</span>
                </span>
              </label>
            ))}
            {choice.kind === 'songs' && listed.map(({ show, songFits }) => (
              <fieldset key={show.id} className="mb-2 border-t border-stub-border pt-2 first:border-t-0 first:pt-0">
                <legend className="text-sm font-semibold text-stub-text">
                  {show.artistName} <span className="font-normal text-stub-muted">{formatDay(stubShowDate(show), 'short')}</span>
                </legend>
                <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                  {songFits.map((song) => (
                    <label key={song.key} className={choiceLabel}>
                      <input type="checkbox" checked={choice.picks.has(song.key)} onChange={(e) => togglePick(song.key, e.target.checked)} className={box} />
                      <span>{song.title}{song.cover && <span className="text-stub-muted"> ({song.cover})</span>}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </div>
      )}

      {choice.kind !== 'songs' && (
        <>
          <fieldset className="mt-3">
            <legend className={fieldLabel}>Song order</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {ORDERS.map(([order, label]) => (
                <label key={order} className={choiceLabel}>
                  <input type="radio" name={`${id}-order`} checked={choice.order === order} onChange={() => set({ order })} className={box} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            <label className={choiceLabel}>
              <input type="checkbox" checked={choice.covers} onChange={(e) => set({ covers: e.target.checked })} className={box} />
              Include covers
            </label>
            <label className={choiceLabel}>
              <input type="checkbox" checked={choice.tape} onChange={(e) => set({ tape: e.target.checked })} className={box} />
              Include intros played from tape
            </label>
          </div>
        </>
      )}

      <button type="submit" className={`${primary} mt-3`}>{built ? 'Rebuild playlist' : 'Build playlist'}</button>
    </form>
  );
}
