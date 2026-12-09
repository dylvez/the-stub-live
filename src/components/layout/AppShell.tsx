import { Outlet, useLocation } from 'react-router-dom';
import { TopBar } from './TopBar';
import { BottomNav } from './BottomNav';
import { ErrorBoundary } from './ErrorBoundary';

export function AppShell(): React.JSX.Element {
  // A page that breaks shows a message in its place, with the top bar and nav still there.
  const { pathname } = useLocation();
  return (
    <div className="min-h-screen bg-stub-bg">
      <a
        href="#main"
        className="sr-only-focusable fixed left-2 top-2 z-50 rounded-lg bg-stub-amber px-4 py-2 font-semibold text-stub-bg"
      >
        Skip to content
      </a>
      <TopBar />
      <main id="main" tabIndex={-1} className="max-w-5xl mx-auto pb-20">
        <ErrorBoundary resetKey={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
      <BottomNav />
    </div>
  );
}
