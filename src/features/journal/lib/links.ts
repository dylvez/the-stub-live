import type { StubLink } from '@/types';

export const MAX_LINKS = 20;

export interface ParsedLinks {
  links: StubLink[];
  /** Lines that are not web addresses, as typed. They are left out. */
  rejected: string[];
}

function labelFor(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Link';
  }
}

/**
 * Read links typed one per line, as "Label | https://address" or just the address. Only
 * http and https addresses are kept; an address listed twice is kept once.
 */
export function parseLinks(text: string): ParsedLinks {
  const links: StubLink[] = [];
  const rejected: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const bar = line.lastIndexOf('|');
    const url = (bar >= 0 ? line.slice(bar + 1) : line).trim();
    const label = bar >= 0 ? line.slice(0, bar).trim() : '';
    let valid = false;
    try {
      const parsed = new URL(url);
      valid = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      valid = false;
    }
    if (!valid || /\s/.test(url)) {
      rejected.push(line);
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    links.push({ label: label || labelFor(url), url });
  }
  return { links: links.slice(0, MAX_LINKS), rejected };
}

/** Links back into the one-per-line form, for editing. */
export function formatLinks(links: readonly StubLink[] | undefined): string {
  return (links ?? []).map((link) => `${link.label} | ${link.url}`).join('\n');
}
