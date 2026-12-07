import { NavLink } from 'react-router-dom';

const TABS = [
  { to: '/stubs', label: 'Shows', end: true },
  { to: '/stubs/stats', label: 'Stats', end: false },
  { to: '/stubs/people', label: 'People', end: false },
  { to: '/make', label: 'Make', end: false },
  { to: '/stubs/import', label: 'Import', end: false },
];

/** The links across the top of the Showbook section. */
export function SectionTabs(): React.JSX.Element {
  return (
    <nav aria-label="Showbook sections" className="border-b border-stub-border">
      <ul className="flex flex-wrap gap-x-1">
        {TABS.map((tab) => (
          <li key={tab.to}>
            <NavLink
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `-mb-px inline-flex min-h-11 items-center border-b-2 px-2.5 font-mono sm:px-4 text-sm uppercase tracking-wider
                ${isActive ? 'border-stub-amber text-stub-amber' : 'border-transparent text-stub-muted hover:text-stub-text'}`
              }
            >
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
