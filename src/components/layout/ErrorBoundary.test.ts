import { describe, expect, it } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

describe('the error boundary', () => {
  it('keeps what was thrown', () => {
    const error = new Error('event.date.toDate is not a function');
    expect(ErrorBoundary.getDerivedStateFromError(error)).toEqual({ error });
  });

  it('turns a thrown non-error into one', () => {
    const state = ErrorBoundary.getDerivedStateFromError('a string');
    expect(state.error).toBeInstanceOf(Error);
    expect(state.error?.message).toBe('a string');
  });

  it('keeps the message on the same page', () => {
    const shown = { error: new Error('x'), resetKey: '/event/a' };
    expect(ErrorBoundary.getDerivedStateFromProps({ children: null, resetKey: '/event/a' }, shown)).toBeNull();
  });

  it('tries again on another page', () => {
    const shown = { error: new Error('x'), resetKey: '/event/a' };
    expect(ErrorBoundary.getDerivedStateFromProps({ children: null, resetKey: '/' }, shown)).toEqual({ error: null, resetKey: '/' });
  });
});
