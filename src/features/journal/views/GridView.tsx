import type { StubRecord } from '@/types';
import { ShowCard } from '../components/ShowCard';
import { festivalKey, type Festival } from '../lib/festival';
import { groupByYear } from '../lib/filters';
import { plural } from '../lib/format';

interface GridViewProps {
  stubs: StubRecord[];
  festivals: Map<string, Festival<StubRecord>>;
  linkFor: (stub: StubRecord) => { to: string; note?: string };
}

/** Cards grouped by year, newest first. */
export function GridView({ stubs, festivals, linkFor }: GridViewProps): React.JSX.Element {
  return (
    <div>
      {groupByYear(stubs).map(({ year, stubs: inYear }) => (
        <section key={year} aria-labelledby={`year-${year}`} className="mt-8 first:mt-2">
          <div className="mb-4 flex items-baseline gap-4 border-b-2 border-stub-text pb-1">
            <h2 id={`year-${year}`} className="sb-display text-5xl text-stub-text">{year}</h2>
            <p className="font-mono text-sm text-stub-muted">{plural(inYear.length, 'show')}</p>
          </div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {inYear.map((stub) => {
              const key = festivalKey(stub);
              const link = linkFor(stub);
              return (
                <ShowCard
                  key={stub.id}
                  stub={stub}
                  festival={key ? festivals.get(key) ?? null : null}
                  to={link.to}
                  note={link.note}
                />
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
