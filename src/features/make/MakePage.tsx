import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { SectionTabs } from '@/features/journal/components/SectionTabs';

const MAKERS = [
  {
    to: '/make/playlists',
    title: 'Playlists',
    description: 'From your setlists: a year, an artist, a venue, or shows and songs you pick. Send them to Apple Music.',
  },
  {
    to: '/make/wrapped',
    title: 'Wrapped',
    description: 'A year of your shows as story slides, ready to post: the count, the venues, the miles, the songs.',
  },
];

/** The things that can be made from the archive. */
export function MakePage(): React.JSX.Element {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-28 pt-4">
      <Helmet><title>Make — Showbook — The Stub Live</title></Helmet>
      <header className="mb-3">
        <h1 className="sb-display sb-print text-6xl text-stub-text">Make</h1>
        <p className="mt-2 text-sm text-stub-muted">Things to make from the shows you have been to.</p>
      </header>
      <SectionTabs />
      <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
        {MAKERS.map((maker) => (
          <li key={maker.to}>
            <Link to={maker.to} className="block h-full rounded-lg border-2 border-stub-text bg-stub-surface p-4 hover:bg-stub-surface-hover">
              <span className="block font-display text-3xl font-extrabold uppercase text-stub-text">{maker.title}</span>
              <span className="mt-1 block text-sm text-stub-muted">{maker.description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
