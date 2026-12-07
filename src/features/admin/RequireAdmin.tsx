import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { NotFound } from '@/components/layout/NotFound';
import { useAdmin } from './useAdmin';

/**
 * Lets admins through. Someone signed out is sent to sign in; someone signed in who is not an
 * admin sees the ordinary "Page not found", so the admin's existence is not advertised.
 */
export function RequireAdmin({ children }: { children: React.JSX.Element }): React.JSX.Element {
  const { user, loading: authLoading } = useAuth();
  const { admin, loading } = useAdmin();
  const location = useLocation();

  if (authLoading || (user && loading)) {
    return (
      <div className="flex h-64 items-center justify-center" role="status">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-stub-amber border-t-transparent" aria-hidden="true" />
        <span className="sr-only">Checking your access…</span>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (!admin) return <NotFound />;
  return children;
}
