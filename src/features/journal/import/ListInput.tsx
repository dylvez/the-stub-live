import { useId, useMemo, useState } from 'react';
import { formatDay, plural } from '../lib/format';
import {
  FIELDS, MAX_ROWS, guessColumns, looksLikeHeader, parsePasted, parseTable, rowsFromTable,
  type ColumnMap, type Field, type ParseResult, type ParsedRow,
} from './parse';
import type { ImportSource } from './types';

interface ListInputProps {
  /** Called when the person is happy with what was read and wants it looked up. */
  onReady: (rows: ParsedRow[], source: ImportSource) => void;
  busy: boolean;
}

const FIELD_NAMES: Record<Field, string> = {
  artist: 'Artist',
  date: 'Date',
  venue: 'Venue',
  city: 'City',
  state: 'State',
  genre: 'Genre',
  companions: 'Who came',
};

const control = 'min-h-11 w-full rounded-lg border bg-stub-surface px-3 text-base text-stub-text';
const fieldLabel = 'mb-1 block text-sm font-medium text-stub-text';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-stub-amber px-4 text-sm font-semibold text-stub-bg hover:bg-stub-amber-dim disabled:cursor-not-allowed disabled:bg-stub-surface-hover disabled:text-stub-muted';
const quiet = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-stub-border-light px-4 text-sm font-medium text-stub-text hover:bg-stub-surface-hover';

function whenOf(row: ParsedRow): string {
  if (row.date) return formatDay(row.date, 'short');
  if (row.year && row.month) return new Date(Number(row.year), row.month - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  return row.year ?? 'No date';
}

/** Step one of an import: paste a list or choose a file, and see what was understood. */
export function ListInput({ onReady, busy }: ListInputProps): React.JSX.Element {
  const id = useId();
  const [source, setSource] = useState<ImportSource>('paste');
  const [text, setText] = useState('');
  const [pasted, setPasted] = useState<ParseResult | null>(null);
  const [table, setTable] = useState<string[][] | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const [hasHeader, setHasHeader] = useState(true);
  const [columns, setColumns] = useState<ColumnMap | null>(null);

  const fromTable = useMemo(
    () => (table && columns && columns.artist >= 0 ? rowsFromTable(table, columns, hasHeader) : null),
    [table, columns, hasHeader],
  );
  const result = source === 'paste' ? pasted : fromTable;

  async function readFile(file: File | undefined): Promise<void> {
    setFileError('');
    setTable(null);
    setColumns(null);
    if (!file) return;
    setFileName(file.name);
    if (file.size > 2 * 1024 * 1024) {
      setFileError('That file is over 2 MB. Export just the list of shows as CSV and try again.');
      return;
    }
    const parsed = parseTable(await file.text());
    if (parsed.length === 0) {
      setFileError('That file has no rows. Export your sheet as CSV (comma-separated values) and try again.');
      return;
    }
    setTable(parsed);
    setHasHeader(looksLikeHeader(parsed[0]));
    setColumns(guessColumns(parsed[0]));
  }

  const columnNames = table ? table[0].map((cell, i) => (hasHeader && cell ? cell : `Column ${i + 1}`)) : [];

  return (
    <div>
      <fieldset>
        <legend className="font-display text-2xl font-extrabold uppercase text-stub-text">1. Bring your list</legend>
        <div className="mt-2 flex flex-wrap gap-x-6">
          {([['paste', 'Paste a list'], ['csv', 'Upload a spreadsheet file (CSV)']] as const).map(([value, label]) => (
            <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-stub-text">
              <input type="radio" name={`${id}-source`} checked={source === value} onChange={() => setSource(value)} className="h-5 w-5 accent-[var(--color-stub-amber)]" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {source === 'paste' && (
        <div className="mt-3">
          <label htmlFor={`${id}-text`} className={fieldLabel}>Your shows, one on each line</label>
          <p id={`${id}-text-help`} className="mb-2 text-sm text-stub-muted">
            Start each line with the artist. A date helps most; a venue or a year helps too. Put a comma, a dash or a tab
            between the parts. Dates like 2/21/2023 are read as month, day, year.
          </p>
          <textarea
            id={`${id}-text`}
            aria-describedby={`${id}-text-help`}
            value={text}
            onChange={(e) => { setText(e.target.value); setPasted(null); }}
            rows={8}
            spellCheck={false}
            placeholder={'Cory Wong, The National, 2/21/2023\nThundercat - The Anthem - Oct 28 2025\nKhruangbin 2024'}
            className="w-full rounded-lg border bg-stub-surface p-3 font-mono text-base text-stub-text placeholder:text-stub-muted"
          />
          <button type="button" onClick={() => setPasted(parsePasted(text))} disabled={!text.trim()} className={`${primary} mt-2`}>
            Read my list
          </button>
        </div>
      )}

      {source === 'csv' && (
        <div className="mt-3">
          <label htmlFor={`${id}-file`} className={fieldLabel}>Your file</label>
          <p id={`${id}-file-help`} className="mb-2 text-sm text-stub-muted">
            In your spreadsheet, choose Download or Export, then CSV. One show on each row. Up to 2 MB.
          </p>
          <input
            id={`${id}-file`}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
            aria-describedby={`${id}-file-help`}
            onChange={(e) => { void readFile(e.target.files?.[0]); }}
            className="block w-full max-w-md rounded-lg border bg-stub-surface p-2 text-base text-stub-text file:mr-3 file:min-h-9 file:rounded-md file:border-0 file:bg-stub-amber file:px-3 file:font-semibold file:text-stub-bg"
          />
          <p role="alert" className="mt-1 min-h-5 text-sm text-stub-coral">{fileError}</p>

          {table && columns && (
            <fieldset className="mt-2 rounded-lg border border-stub-border bg-stub-surface p-3">
              <legend className="px-1 text-sm font-semibold text-stub-text">Which column is which in {fileName}?</legend>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stub-text">
                <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} className="h-5 w-5 accent-[var(--color-stub-amber)]" />
                The first row is headings, not a show
              </label>
              <div className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
                {FIELDS.map((field) => (
                  <div key={field}>
                    <label htmlFor={`${id}-col-${field}`} className="mb-1 block font-mono text-xs uppercase tracking-wider text-stub-muted">
                      {FIELD_NAMES[field]}{field === 'artist' ? ' (needed)' : ''}
                    </label>
                    <select
                      id={`${id}-col-${field}`}
                      value={columns[field]}
                      onChange={(e) => setColumns({ ...columns, [field]: Number(e.target.value) })}
                      className={control}
                    >
                      <option value={-1}>Not in this file</option>
                      {columnNames.map((name, i) => <option key={i} value={i}>{name}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              {columns.artist < 0 && <p className="mt-2 text-sm text-stub-coral">Choose the column that holds the artist.</p>}
            </fieldset>
          )}
        </div>
      )}

      <div aria-live="polite" className="mt-4">
        {result && (
          <section aria-labelledby={`${id}-found`} className="rounded-lg border-2 border-stub-text bg-stub-surface p-4">
            <h2 id={`${id}-found`} className="text-lg font-bold text-stub-text">
              {result.rows.length === 0 ? 'I could not find any shows in that.' : `I found ${plural(result.rows.length, 'show')}.`}
            </h2>
            {result.truncated && (
              <p className="mt-1 text-sm text-stub-coral">Only the first {MAX_ROWS} are taken in one go. Import the rest afterwards.</p>
            )}
            {result.skipped.length > 0 && (
              <details className="mt-1">
                <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-stub-amber underline underline-offset-4">
                  {plural(result.skipped.length, 'line')} had no artist and {result.skipped.length === 1 ? 'was' : 'were'} left out
                </summary>
                <ul className="list-disc pl-6 text-sm text-stub-muted">
                  {result.skipped.slice(0, 20).map((line, i) => <li key={i} className="break-words">{line}</li>)}
                </ul>
              </details>
            )}
            {result.rows.length > 0 && (
              <>
                <div role="region" aria-label="The first shows found" tabIndex={0} className="relative mt-2 max-w-full overflow-x-auto">
                  <table className="w-full min-w-[26rem] border-collapse text-left text-sm">
                    <caption className="sr-only">The first {Math.min(5, result.rows.length)} shows as they were understood</caption>
                    <thead>
                      <tr className="border-b-2 border-stub-text font-mono text-xs uppercase tracking-wider text-stub-muted">
                        <th scope="col" className="py-1 pr-3">Artist</th>
                        <th scope="col" className="py-1 pr-3">When</th>
                        <th scope="col" className="py-1">Where</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.slice(0, 5).map((row) => (
                        <tr key={row.key} className="border-b border-stub-border last:border-b-0">
                          <th scope="row" className="py-1 pr-3 font-semibold text-stub-text">{row.artist}</th>
                          <td className="py-1 pr-3 text-stub-muted">{whenOf(row)}</td>
                          <td className="py-1 text-stub-muted">{[row.venue, row.city, row.state].filter(Boolean).join(', ') || 'Not given'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {result.rows.length > 5 && <p className="mt-1 text-sm text-stub-muted">And {result.rows.length - 5} more. You can fix any of them in the next step.</p>}
                <p className="mt-3 text-sm text-stub-muted">
                  Next, each show is looked up on setlist.fm to find its date, venue and setlist. That sends the artist and
                  the date or year to setlist.fm, and nothing else. It takes about a second a show
                  {result.rows.length > 60 ? `, so about ${Math.ceil(result.rows.length / 50)} minutes` : ''}. Nothing is added to your Showbook until you say so.
                </p>
                <button type="button" onClick={() => onReady(result.rows, source)} disabled={busy} className={`${primary} mt-2`}>
                  {busy ? 'Starting…' : `Look up ${plural(result.rows.length, 'show')}`}
                </button>
              </>
            )}
          </section>
        )}
      </div>
      {!result && source === 'paste' && pasted === null && text.trim() === '' && (
        <p className="mt-3 text-sm text-stub-muted">No list yet. Paste one above, or <button type="button" onClick={() => setSource('csv')} className={`${quiet} min-h-9 border-0 px-0 text-stub-amber underline underline-offset-4`}>upload a file instead</button>.</p>
      )}
    </div>
  );
}
