import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';

/** Shown when a screen's code could not be loaded: offline, or a release changed mid-visit. */
export function PageUnavailable(): React.JSX.Element {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return (
    <div className="px-4 py-10 max-w-md mx-auto text-stub-text">
      <Helmet><title>Page not available — The Stub Live</title></Helmet>
      <h1 className="font-display text-3xl font-bold mb-3">This page couldn't open</h1>
      <p className="text-stub-muted mb-4">
        {offline
          ? "You're offline, and this page hasn't been saved on this device yet. Pages you've opened before still work."
          : 'The app may have just been updated. Reloading usually fixes it.'}
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex min-h-11 items-center rounded-full bg-stub-amber px-5 font-semibold text-stub-bg"
        >
          Reload
        </button>
        <Link to="/" className="inline-flex min-h-11 items-center rounded-full border border-stub-border-light px-5 font-semibold">
          Go home
        </Link>
      </div>
    </div>
  );
}
