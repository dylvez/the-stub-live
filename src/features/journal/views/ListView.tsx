import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { StubRecord } from '@/types';
import { sortStubs, type SortDirection, type SortKey } from '../lib/filters';
import { cityLine, formatShowDate } from '../lib/format';

interface ListViewProps {
  stubs: StubRecord[];
  linkFor: (stub: StubRecord) => { to: string; note?: string };
}

const COLUMNS: { key: SortKey; label: string; firstDirection: SortDirection }[] = [
  { key: 'date', label: 'Date', firstDirection: 'descending' },
  { key: 'artist', label: 'Artist', firstDirection: 'ascending' },
  { key: 'venue', label: 'Venue', firstDirection: 'ascending' },
  { key: 'city', label: 'City', firstDirection: 'ascending' },
  { key: 'genre', label: 'Genre', firstDirection: 'ascending' },
  { key: 'rating', label: 'Rating', firstDirection: 'descending' },
];

/** Every show as a table. Press a column heading to sort by it; press again to reverse. */
export function ListView({ stubs, linkFor }: ListViewProps): React.JSX.Element {
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({ key: 'date', direction: 'descending' });
  const rows = useMemo(() => sortStubs(stubs, sort.key, sort.direction), [stubs, sort]);

  function sortBy(column: (typeof COLUMNS)[number]): void {
    setSort((current) => (current.key === column.key
      ? { key: column.key, direction: current.direction === 'ascending' ? 'descending' : 'ascending' }
      : { key: column.key, direction: column.firstDirection }));
  }

  return (
    // A wide table may scroll sideways on a narrow screen; the region is focusable so that
    // keyboard users can scroll it too. It is positioned so the visually hidden text
    // inside the table is clipped with it and cannot widen the page.
    <div role="region" aria-label="Shows, as a table" tabIndex={0} className="relative mt-2 max-w-full overflow-x-auto rounded-lg border border-stub-border">
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
        <caption className="sr-only">
          Your shows. Column headings are buttons that sort the table.
        </caption>
        <thead>
          <tr className="border-b-2 border-stub-text">
            {COLUMNS.map((column) => {
              const active = sort.key === column.key;
              return (
                <th key={column.key} scope="col" aria-sort={active ? sort.direction : undefined} className="p-0 font-mono text-xs uppercase tracking-wider">
                  <button
                    type="button"
                    onClick={() => sortBy(column)}
                    className={`flex min-h-11 w-full items-center gap-1 px-3 text-left uppercase tracking-wider hover:bg-stub-surface-hover ${active ? 'text-stub-amber' : 'text-stub-muted'}`}
                  >
                    {column.label}
                    <span aria-hidden="true" className="inline-block w-3">{active ? (sort.direction === 'ascending' ? '▲' : '▼') : ''}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((stub) => {
            const link = linkFor(stub);
            const rating = stub.rating ?? 0;
            return (
              <tr key={stub.id} className="border-b border-stub-border last:border-b-0 hover:bg-stub-surface">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-stub-muted">{formatShowDate(stub, 'short')}</td>
                <th scope="row" className="px-3 py-2 font-semibold">
                  <Link to={link.to} className="inline-flex min-h-6 items-center text-stub-text underline decoration-stub-border-light underline-offset-4 hover:text-stub-amber">
                    {stub.artistName}
                  </Link>
                  {stub.status === 'going' && <span className="ml-2 text-xs font-medium text-stub-cyan">Going</span>}
                </th>
                <td className="px-3 py-2 text-stub-muted">{stub.venueName}</td>
                <td className="whitespace-nowrap px-3 py-2 text-stub-muted">{cityLine(stub)}</td>
                <td className="px-3 py-2 text-stub-muted">{stub.genre ?? ''}</td>
                <td className="whitespace-nowrap px-3 py-2 text-stub-muted">
                  {rating > 0 ? (
                    <>
                      <span aria-hidden="true">★ {rating}</span>
                      <span className="sr-only">{rating} out of 5</span>
                    </>
                  ) : (
                    <span className="sr-only">Not rated</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
