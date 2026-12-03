import { Link, useLocation } from 'react-router-dom';

const navItems = [
  { to: '/', label: 'Home', emoji: '🏠' },
  { to: '/search', label: 'Search', emoji: '🔍' },
  { to: '/create', label: 'Stub It', emoji: '🎫' },
  { to: '/stubs', label: 'Showbook', emoji: '🎟️' },
  { to: '/ask', label: 'The Roadie', emoji: '✨' },
];

/** Which nav item a page belongs to. The Make pages are part of Showbook. */
function isCurrent(to: string, pathname: string): boolean {
  if (to === '/') return pathname === '/';
  if (to === '/stubs') return pathname.startsWith('/stubs') || pathname.startsWith('/make');
  return pathname.startsWith(to);
}

export function BottomNav(): React.JSX.Element {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Main" className="fixed bottom-0 left-0 right-0 z-30 bg-stub-bg/95 backdrop-blur-md border-t border-stub-border">
      <ul className="flex items-center justify-around max-w-lg mx-auto px-1 py-1">
        {navItems.map(({ to, label, emoji }) => {
          const current = isCurrent(to, pathname);
          return (
            <li key={to} className="min-w-0 flex-1">
              <Link
                to={to}
                aria-current={current ? 'page' : undefined}
                className={`flex min-h-11 flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-lg transition-colors
                  ${current ? 'text-stub-amber font-semibold' : 'text-stub-muted hover:text-stub-text'}`}
              >
                <span aria-hidden="true" className={`text-xl ${current ? '' : 'opacity-60 grayscale'}`}>{emoji}</span>
                <span className="text-xs">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
