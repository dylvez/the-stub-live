import { Link, useLocation } from 'react-router-dom';
import { Home, Search, Sparkles, Ticket, type LucideIcon } from 'lucide-react';

const navItems: { to: string; label: string; Icon: LucideIcon }[] = [
  { to: '/', label: 'Home', Icon: Home },
  { to: '/search', label: 'Search', Icon: Search },
  { to: '/stubs', label: 'Showbook', Icon: Ticket },
  { to: '/ask', label: 'The Roadie', Icon: Sparkles },
];

/** Which nav item a page belongs to. Make and adding a show are part of Showbook. */
function isCurrent(to: string, pathname: string): boolean {
  if (to === '/') return pathname === '/';
  if (to === '/stubs') return ['/stubs', '/make', '/create'].some((start) => pathname.startsWith(start));
  return pathname.startsWith(to);
}

export function BottomNav(): React.JSX.Element {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Main" className="fixed bottom-0 left-0 right-0 z-30 bg-stub-bg border-t border-stub-border-light pb-[env(safe-area-inset-bottom)]">
      <ul className="flex items-stretch justify-around max-w-lg mx-auto px-1">
        {navItems.map(({ to, label, Icon }) => {
          const current = isCurrent(to, pathname);
          return (
            <li key={to} className="min-w-0 flex-1">
              <Link
                to={to}
                aria-current={current ? 'page' : undefined}
                // The current tab: amber, bolder, and a bar along its top edge, so it never rests on
                // colour alone.
                className={`flex min-h-14 flex-col items-center justify-center gap-1 px-1 pt-2 pb-1.5 border-t-[3px] -mt-px transition-colors
                  ${current ? 'border-stub-amber text-stub-amber font-semibold' : 'border-transparent text-stub-muted hover:text-stub-text'}`}
              >
                <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={current ? 2.5 : 2} />
                <span className="font-mono text-xs uppercase tracking-wide whitespace-nowrap">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
