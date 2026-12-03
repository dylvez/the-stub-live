import type { StubSetlist } from '@/types';
import { normalizeSetlist, setLabel } from '../lib/setlist';

/** A setlist, grouped by set and encore, numbered straight through the night. */
export function SetlistView({ setlist }: { setlist: StubSetlist }): React.JSX.Element {
  const sets = normalizeSetlist(setlist);
  // The number each set starts on, so songs count straight through the night.
  const starts = sets.map((_, index) => sets.slice(0, index).reduce((n, earlier) => n + earlier.songs.length, 0) + 1);
  return (
    <div>
      {sets.map((set, index) => {
        const start = starts[index];
        return (
          <div key={index} className="mt-3 first:mt-0">
            {sets.length > 1 && (
              <h3 className="mb-1 font-mono text-xs font-semibold uppercase tracking-wider text-stub-muted">
                {setLabel(set, index, sets)}
              </h3>
            )}
            <ol start={start} className="list-decimal space-y-1 pl-8 marker:font-mono marker:text-sm marker:text-stub-muted">
              {set.songs.map((song, i) => (
                <li key={i} className="pl-1 text-stub-text">
                  {song.geniusUrl ? (
                    <a href={song.geniusUrl} target="_blank" rel="noreferrer" className="underline decoration-stub-border-light underline-offset-4 hover:text-stub-amber">
                      {song.title}<span className="sr-only"> (about this song on Genius, opens in a new tab)</span>
                    </a>
                  ) : song.title}
                  {song.isCover && song.originalArtist && <span className="text-stub-muted"> ({song.originalArtist} cover)</span>}
                  {song.isCover && !song.originalArtist && <span className="text-stub-muted"> (cover)</span>}
                  {song.tape && <span className="text-stub-muted"> (played from tape)</span>}
                  {song.notes && <span className="block text-sm text-stub-muted">{song.notes}</span>}
                </li>
              ))}
            </ol>
          </div>
        );
      })}
      {setlist.url && (
        <p className="mt-3 text-sm">
          <a href={setlist.url} target="_blank" rel="noreferrer" className="inline-flex min-h-6 items-center text-stub-amber underline underline-offset-4">
            This setlist on setlist.fm<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      )}
    </div>
  );
}
