// The Roadie's replies are short markdown from a language model: paragraphs, "- " lists, **bold**
// and [links](url), sometimes nested ("**[Act](/search?q=Act) with Guest**"). This turns a reply
// into a small tree the page draws. Pure, so it can be tested.
//
// Links are trusted only as far as they are safe: an app page ("/search?q=…", never "//…") or
// an http(s) address. Anything else (javascript:, data:, mailto:) is shown as plain text.
// Footnote markers such as [5] or [1][4] are dropped: their sources are not shown.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; children: Inline[] }
  | { kind: 'link'; href: string; internal: boolean; children: Inline[] };

export type Block =
  | { kind: 'paragraph'; children: Inline[] }
  | { kind: 'list'; items: Inline[][] };

/** A link the page may follow: an app path, or an http(s) address. Null for anything else. */
export function safeHref(raw: string): { href: string; internal: boolean } | null {
  const href = raw.trim();
  if (href.startsWith('/') && !href.startsWith('//') && !href.includes('\\')) return { href, internal: true };
  try {
    const url = new URL(href);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
      return { href: url.toString(), internal: false };
    }
  } catch {
    // not a full address
  }
  return null;
}

/** Drop footnote markers like " [5]" or "[1][4]" that point at sources the page does not show. */
export function stripFootnotes(text: string): string {
  return text.replace(/\s*(?:\[\d{1,2}(?:,\s*\d{1,2})*\])+/g, '');
}

// An address may hold one level of brackets, as Wikipedia's do: (https://x/Band_(group)).
const LINK = /\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/;
const BOLD = /\*\*(.+?)\*\*/;

/** Inline markdown: links and bold, nested either way. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let rest = text;
  while (rest.length > 0) {
    const link = LINK.exec(rest);
    const bold = BOLD.exec(rest);
    const at = Math.min(link?.index ?? Infinity, bold?.index ?? Infinity);
    if (at === Infinity) {
      out.push({ kind: 'text', text: rest });
      break;
    }
    if (at > 0) out.push({ kind: 'text', text: rest.slice(0, at) });
    if (bold && bold.index === at) {
      out.push({ kind: 'bold', children: parseInline(bold[1]) });
      rest = rest.slice(at + bold[0].length);
    } else if (link) {
      const safe = safeHref(link[2]);
      out.push(safe
        ? { kind: 'link', href: safe.href, internal: safe.internal, children: parseInline(link[1]) }
        : { kind: 'text', text: link[1] });
      rest = rest.slice(at + link[0].length);
    }
  }
  return merge(out);
}

/** Join neighbouring text pieces, so the tree stays small. */
function merge(parts: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if (p.kind === 'text' && last?.kind === 'text') last.text += p.text;
    else if (p.kind !== 'text' || p.text) out.push(p);
  }
  return out;
}

/** A whole reply: blank lines start paragraphs; runs of "- ", "* " or "1. " lines make lists. */
export function parseReply(reply: string): Block[] {
  const blocks: Block[] = [];
  const isItem = (l: string): boolean => /^([-*•]|\d+[.)])\s+/.test(l);
  for (const chunk of stripFootnotes(reply).replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    let prose: string[] = [];
    let items: string[] = [];
    const flushProse = (): void => {
      if (prose.length === 0) return;
      // Headings come through as "### Title": keep the words, in bold.
      const text = prose.map((l) => l.replace(/^#{1,6}\s+(.*)$/, '**$1**')).join(' ');
      blocks.push({ kind: 'paragraph', children: parseInline(text) });
      prose = [];
    };
    const flushItems = (): void => {
      if (items.length === 0) return;
      blocks.push({ kind: 'list', items: items.map((l) => parseInline(l.replace(/^([-*•]|\d+[.)])\s+/, ''))) });
      items = [];
    };
    for (const line of lines) {
      if (isItem(line)) { flushProse(); items.push(line); } else { flushItems(); prose.push(line); }
    }
    flushProse();
    flushItems();
  }
  return blocks;
}
