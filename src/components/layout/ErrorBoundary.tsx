import { Component, createRef, type ReactNode } from 'react';
import { CONTACT_EMAIL } from '@/features/legal/legal';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** When this changes the page is tried again: the address, so going elsewhere clears the error. */
  resetKey?: string;
  /** Outside the app shell: fill the screen and be the page's main landmark. */
  fullPage?: boolean;
}

interface ErrorBoundaryState {
  error: Error | null;
  resetKey: string | undefined;
}

/**
 * Catches an error thrown while a page draws and says so in its place. Without it React takes
 * down the whole app and leaves a blank screen. React logs the error to the console itself.
 *
 * A class, against this project's hooks-only rule: React has no other way to catch these errors.
 * The fallback uses a plain link, not the router's, so it also works outside the router.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private heading = createRef<HTMLHeadingElement>();

  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: ErrorBoundaryProps, state: ErrorBoundaryState): Partial<ErrorBoundaryState> | null {
    if (props.resetKey === state.resetKey) return null;
    return { error: null, resetKey: props.resetKey };
  }

  componentDidMount(): void {
    if (this.state.error) this.announce();
  }

  componentDidUpdate(_props: ErrorBoundaryProps, previous: ErrorBoundaryState): void {
    if (this.state.error && !previous.error) this.announce();
  }

  /** The page's title says what happened, and focus moves to the message, which screen readers read out. */
  private announce(): void {
    document.title = 'Something went wrong — The Stub Live';
    this.heading.current?.focus();
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    const message = (
      <div className="px-4 py-10 max-w-md mx-auto text-stub-text">
        <h1 ref={this.heading} tabIndex={-1} className="font-display text-3xl font-bold mb-3">
          Something went wrong
        </h1>
        <p className="text-stub-muted mb-4">This page hit an error and stopped. Reloading usually fixes it.</p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-11 items-center rounded-md bg-stub-amber px-5 font-semibold text-stub-bg"
          >
            Reload
          </button>
          <a href="/" className="inline-flex min-h-11 items-center rounded-md border border-stub-border-light px-5 font-semibold">
            Go home
          </a>
        </div>
        {CONTACT_EMAIL && (
          <p className="text-stub-muted mt-6 text-sm">
            If it keeps happening, email{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-stub-text underline underline-offset-4">{CONTACT_EMAIL}</a>
            {' '}and say which page it was.
          </p>
        )}
        <details className="mt-4 text-sm text-stub-muted">
          <summary className="cursor-pointer py-1">Error details</summary>
          <p className="mt-2 font-mono break-words">{error.message || 'No message given.'}</p>
        </details>
      </div>
    );

    return this.props.fullPage ? <div className="min-h-screen bg-stub-bg"><main>{message}</main></div> : message;
  }
}
