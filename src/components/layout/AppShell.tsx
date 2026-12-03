import { Outlet } from 'react-router-dom';
import { TopBar } from './TopBar';
import { BottomNav } from './BottomNav';

export function AppShell(): React.JSX.Element {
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
        <Outlet />
      </main>
      <BottomNav />
    </div>
  );
}
