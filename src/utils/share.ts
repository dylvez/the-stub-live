// Sharing a page: the device's share sheet where there is one, otherwise copy the link.
// Returns what happened, so the screen can say so. Closing the share sheet is not an error.

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

export async function shareLink(url: string, title: string, text?: string): Promise<ShareOutcome> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      return err instanceof DOMException && err.name === 'AbortError' ? 'cancelled' : 'failed';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** What to tell the person after sharing, or "" when there is nothing to say. */
export function shareMessage(outcome: ShareOutcome): string {
  if (outcome === 'copied') return 'Link copied.';
  if (outcome === 'failed') return 'Could not share or copy the link. You can copy it from the address bar.';
  return '';
}
