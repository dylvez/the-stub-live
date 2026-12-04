import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { CONTACT_EMAIL, LAST_UPDATED } from './legal';

interface LegalLayoutProps {
  title: string;
  /** One sentence for search results and link previews. */
  description: string;
  children: React.ReactNode;
}

/** A plain reading page: one column at a comfortable line length, headings and lists. */
export function LegalLayout({ title, description, children }: LegalLayoutProps): React.JSX.Element {
  return (
    <article className="legal mx-auto w-full max-w-2xl px-4 pb-28 pt-4 text-base leading-relaxed text-stub-text">
      <Helmet>
        <title>{`${title} — The Stub Live`}</title>
        <meta name="description" content={description} />
      </Helmet>
      <h1 className="sb-display sb-print text-6xl text-stub-text">{title}</h1>
      <p className="mt-2 font-mono text-sm uppercase tracking-wide text-stub-muted">Last updated {LAST_UPDATED}</p>
      {children}
      <p className="mt-10 border-t border-stub-border pt-4 text-sm text-stub-muted">
        See also <Link to="/terms" className="text-stub-text underline underline-offset-4">Terms</Link>
        {' and '}
        <Link to="/privacy" className="text-stub-text underline underline-offset-4">Privacy</Link>.
      </p>
    </article>
  );
}

/** A section with a heading, for the reading pages. */
export function LegalSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="font-display text-2xl font-extrabold uppercase leading-tight text-stub-text">{title}</h2>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}

/** How to reach the person who runs the app, or, until there is an address, what to do meanwhile. */
export function ContactLine(): React.JSX.Element {
  if (CONTACT_EMAIL) {
    return (
      <p>
        Write to{' '}
        <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">{CONTACT_EMAIL}</a>.
        You'll get an answer within 30 days, usually much sooner.
      </p>
    );
  }
  return (
    <p>
      A contact address is being set up and will appear here. Meanwhile, your{' '}
      <Link to="/profile" className="underline underline-offset-4">Profile</Link> page lets you download
      everything you've put in the app or delete your account.
    </p>
  );
}
