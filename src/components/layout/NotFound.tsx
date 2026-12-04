import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';

/** Any address the app does not know. */
export function NotFound(): React.JSX.Element {
  return (
    <div className="px-4 py-10 max-w-md mx-auto text-stub-text">
      <Helmet><title>Page not found — The Stub Live</title></Helmet>
      <h1 className="font-display text-3xl font-bold mb-3">Page not found</h1>
      <p className="text-stub-muted mb-4">There's nothing at this address. The link may be old or mistyped.</p>
      <Link to="/" className="inline-flex min-h-11 items-center rounded-full bg-stub-amber px-5 font-semibold text-stub-bg">
        Go home
      </Link>
    </div>
  );
}
