import { useId, useState } from 'react';
import type { StubVisibility } from '@/types';
import { NO_FILTERS, activeFilterCount, type Facets, type ShowFilters as Filters } from '../lib/filters';

interface ShowFiltersProps {
  filters: Filters;
  facets: Facets;
  onChange: (filters: Filters) => void;
  /** "23 of 129 shows", announced when it changes. */
  resultLine: string;
}

const control = 'min-h-11 w-full rounded-lg border bg-stub-surface px-3 text-base text-stub-text';
const fieldLabel = 'mb-1 block font-mono text-xs uppercase tracking-wider text-stub-muted';

/** Search box, a Filters panel that opens and closes, and a live count of matching shows. */
export function ShowFilters({ filters, facets, onChange, resultLine }: ShowFiltersProps): React.JSX.Element {
  const id = useId();
  const [open, setOpen] = useState(false);
  const active = activeFilterCount(filters);
  const set = <K extends keyof Filters>(key: K, value: Filters[K]): void => onChange({ ...filters, [key]: value });

  const select = (
    key: 'year' | 'genre' | 'venue' | 'person',
    label: string,
    allLabel: string,
    options: string[],
  ): React.JSX.Element => (
    <div>
      <label htmlFor={`${id}-${key}`} className={fieldLabel}>{label}</label>
      <select id={`${id}-${key}`} value={filters[key]} onChange={(e) => set(key, e.target.value)} className={control}>
        <option value="all">{allLabel}</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </div>
  );

  const checkbox = (key: 'hasSetlist' | 'hasPhotos' | 'needsChecking', label: string): React.JSX.Element => (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stub-text">
      <input
        type="checkbox"
        checked={filters[key]}
        onChange={(e) => set(key, e.target.checked)}
        className="h-5 w-5 accent-[var(--color-stub-amber)]"
      />
      {label}
    </label>
  );

  return (
    <search className="block">
      <div className="flex flex-wrap gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <label htmlFor={`${id}-query`} className="sr-only">Search your shows by artist, venue, city or song</label>
          <input
            id={`${id}-query`}
            type="search"
            value={filters.query}
            onChange={(e) => set('query', e.target.value)}
            placeholder="Search artist, venue, city or song"
            autoComplete="off"
            className={`${control} placeholder:text-stub-muted`}
          />
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => setOpen((v) => !v)}
          className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-medium
            ${open || active > 0 ? 'border-stub-amber text-stub-amber' : 'border-stub-border-light text-stub-text'} hover:bg-stub-surface-hover`}
        >
          Filters
          {active > 0 && (
            <span className="rounded-full bg-stub-amber px-2 text-xs font-bold text-stub-bg">
              {active}<span className="sr-only"> in use</span>
            </span>
          )}
        </button>
      </div>

      <div id={`${id}-panel`} hidden={!open} className="mt-3 rounded-lg border border-stub-border bg-stub-surface p-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {select('year', 'Year', 'All years', facets.years)}
          {select('genre', 'Genre', 'All genres', facets.genres)}
          {select('venue', 'Venue', 'All venues', facets.venues)}
          {select('person', 'Who came', 'Anyone', facets.people)}
          <div>
            <label htmlFor={`${id}-rating`} className={fieldLabel}>Rating</label>
            <select id={`${id}-rating`} value={filters.minRating} onChange={(e) => set('minRating', Number(e.target.value))} className={control}>
              <option value={0}>Any rating</option>
              {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n === 5 ? '5 stars' : `${n} stars or more`}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-visibility`} className={fieldLabel}>Who can see it</label>
            <select
              id={`${id}-visibility`}
              value={filters.visibility}
              onChange={(e) => set('visibility', e.target.value as StubVisibility | 'all')}
              className={control}
            >
              <option value="all">Any</option>
              <option value="public">Public</option>
              <option value="friends">Friends</option>
              <option value="private">Private</option>
            </select>
          </div>
        </div>
        <fieldset className="mt-3">
          <legend className={fieldLabel}>Only shows that</legend>
          <div className="flex flex-wrap gap-x-6">
            {checkbox('hasSetlist', 'Have a setlist')}
            {checkbox('hasPhotos', 'Have photos')}
            {checkbox('needsChecking', 'Need checking after import')}
          </div>
        </fieldset>
        <button
          type="button"
          onClick={() => onChange({ ...NO_FILTERS, query: filters.query })}
          disabled={active === 0}
          className="mt-2 inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-stub-amber underline underline-offset-4 disabled:text-stub-muted disabled:no-underline"
        >
          Clear filters
        </button>
      </div>

      <p role="status" className="mt-3 font-mono text-sm text-stub-muted">{resultLine}</p>
    </search>
  );
}
