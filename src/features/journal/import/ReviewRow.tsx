import { Link } from 'react-router-dom';
import type { StubRecord } from '@/types';
import { formatDay, plural } from '../lib/format';
import { canSave, duplicateOf, isIncluded, resolveRow } from './build';
import type { Candidate } from './match';
import type { ImportRow } from './types';

interface ReviewRowProps {
  row: ImportRow;
  existing: readonly StubRecord[];
  /** True once this row's stub has been created. */
  saved: boolean;
  onChange: (row: ImportRow) => void;
  onEdit: (row: ImportRow) => void;
  onRetry: (row: ImportRow) => void;
}

const quiet = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-3 text-sm font-medium text-stub-text hover:bg-stub-surface-hover';

function candidateLine(c: Candidate): string {
  const place = [c.venue, [c.city, c.state ?? (c.country && c.country !== 'US' ? c.country : '')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  const songs = c.songCount > 0 ? plural(c.songCount, 'song') : 'no setlist yet';
  return `${formatDay(c.date)} · ${place} · ${songs}`;
}

/** What a row's state means, in a word or two, and whether it needs the person. */
function stateOf(row: ImportRow, duplicate: boolean, saved: boolean): { text: string; tone: 'good' | 'ask' | 'plain' } {
  if (saved) return { text: 'Added', tone: 'good' };
  if (duplicate) return { text: 'Already in your Showbook', tone: 'ask' };
  if (!canSave(row)) return { text: row.candidates.length > 0 ? 'Pick a match or add a date' : 'Needs a date', tone: 'ask' };
  if (row.status === 'exact') return { text: 'Exact match', tone: 'good' };
  if (row.status === 'likely') return { text: row.choice >= 0 ? 'Match chosen' : 'Possible matches', tone: row.choice >= 0 ? 'good' : 'ask' };
  if (row.status === 'error') return { text: 'Could not look this up', tone: 'ask' };
  return { text: 'No match found', tone: 'plain' };
}

/** One show in the review list: what was typed, what will be saved, and the choices to make. */
export function ReviewRow({ row, existing, saved, onChange, onEdit, onRetry }: ReviewRowProps): React.JSX.Element {
  const resolved = resolveRow(row);
  const duplicate = duplicateOf(row, existing);
  const included = isIncluded(row, existing);
  const savable = canSave(row);
  const state = stateOf(row, !!duplicate, saved);
  const tone = { good: 'border-stub-green text-stub-green', ask: 'border-stub-amber text-stub-amber', plain: 'border-stub-border-light text-stub-muted' }[state.tone];
  const name = `row-${row.key}`;

  return (
    <li className="rounded-lg border border-stub-border bg-stub-surface p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <label className={`flex min-h-11 min-w-0 flex-1 items-center gap-3 ${savable && !saved ? 'cursor-pointer' : ''}`}>
          <input
            type="checkbox"
            checked={saved || included}
            disabled={!savable || saved}
            onChange={(e) => onChange({ ...row, include: e.target.checked })}
            className="h-5 w-5 shrink-0 accent-[var(--color-stub-amber)]"
          />
          <span className="min-w-0">
            <span className="sr-only">Add </span>
            <span className="block break-words text-lg font-bold text-stub-text">{resolved.artistName}</span>
          </span>
        </label>
        <span className={`rounded-full border px-3 py-0.5 text-sm font-medium ${tone}`}>{state.text}</span>
      </div>

      <p className="mt-1 break-words font-mono text-sm text-stub-muted"><span className="sr-only">You typed: </span>{row.raw}</p>

      <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-stub-muted">Date</dt>
          <dd className="text-stub-text">{resolved.showDate ? formatDay(resolved.showDate) : 'Not known yet'}</dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-stub-muted">Venue</dt>
          <dd className="break-words text-stub-text">{resolved.venueName}</dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-stub-muted">City</dt>
          <dd className="text-stub-text">{[resolved.city, resolved.state].filter(Boolean).join(', ') || 'Not known'}</dd>
        </div>
      </dl>
      {resolved.setlist && (
        <p className="mt-1 text-sm text-stub-muted">Comes with a setlist of {plural(resolved.chosen?.songCount ?? 0, 'song')}.</p>
      )}

      {duplicate && !saved && (
        <p className="mt-2 text-sm text-stub-text">
          You already have{' '}
          <Link to={`/stub/${encodeURIComponent(duplicate.id)}`} className="text-stub-amber underline underline-offset-4">
            {duplicate.artistName} on {formatDay(duplicate.showDate ?? '', 'short')}
          </Link>
          . Tick the box only if this is a different show.
        </p>
      )}
      {row.status === 'error' && <p className="mt-2 text-sm text-stub-coral">{row.error ?? 'The lookup failed.'} It can still be added as you typed it.</p>}

      {row.candidates.length > 0 && !saved && (
        <fieldset className="mt-3">
          <legend className="text-sm font-semibold text-stub-text">Which show was it?</legend>
          {row.candidates.map((c, i) => (
            <label key={c.setlistfmId} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-stub-text">
              <input type="radio" name={name} checked={row.choice === i} onChange={() => onChange({ ...row, choice: i })} className="h-5 w-5 shrink-0 accent-[var(--color-stub-amber)]" />
              <span className="min-w-0 break-words">{candidateLine(c)}</span>
            </label>
          ))}
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-stub-text">
            <input type="radio" name={name} checked={row.choice === -1} onChange={() => onChange({ ...row, choice: -1 })} className="h-5 w-5 shrink-0 accent-[var(--color-stub-amber)]" />
            None of these
          </label>
        </fieldset>
      )}

      {!saved && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => onEdit(row)} className={quiet}>
            Edit<span className="sr-only"> {resolved.artistName}, line {row.key}</span>
          </button>
          {(row.status === 'error' || row.status === 'unmatched') && (
            <button type="button" onClick={() => onRetry(row)} className={quiet}>
              Look up again<span className="sr-only">: {resolved.artistName}, line {row.key}</span>
            </button>
          )}
        </div>
      )}
    </li>
  );
}
