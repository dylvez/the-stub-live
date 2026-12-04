import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareLink, shareMessage } from './share';

const original = { share: navigator.share, clipboard: navigator.clipboard };
function setNavigator(share: unknown, writeText?: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
  Object.defineProperty(navigator, 'clipboard', { value: writeText ? { writeText } : undefined, configurable: true });
}
afterEach(() => setNavigator(original.share, original.clipboard?.writeText));

describe('shareLink', () => {
  it('uses the share sheet when there is one', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setNavigator(share);
    expect(await shareLink('https://x.test/a', 'A', 'see A')).toBe('shared');
    expect(share).toHaveBeenCalledWith({ title: 'A', text: 'see A', url: 'https://x.test/a' });
  });

  it('treats closing the share sheet as a choice, not a failure', async () => {
    setNavigator(vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError')));
    expect(await shareLink('https://x.test/a', 'A')).toBe('cancelled');
  });

  it('copies the link where there is no share sheet, and says when that fails', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator(undefined, writeText);
    expect(await shareLink('https://x.test/a', 'A')).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('https://x.test/a');
    setNavigator(undefined, vi.fn().mockRejectedValue(new Error('denied')));
    expect(await shareLink('https://x.test/a', 'A')).toBe('failed');
  });
});

describe('shareMessage', () => {
  it('speaks only when there is something to say', () => {
    expect(shareMessage('copied')).toBe('Link copied.');
    expect(shareMessage('failed')).toMatch(/Could not/);
    expect(shareMessage('shared')).toBe('');
    expect(shareMessage('cancelled')).toBe('');
  });
});
