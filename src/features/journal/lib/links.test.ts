import { describe, expect, it } from 'vitest';
import { MAX_LINKS, formatLinks, parseLinks } from './links';

describe('parseLinks', () => {
  it('reads "Label | address" and bare addresses', () => {
    expect(parseLinks('Review | https://example.test/review\nhttps://www.jambase.com/show/1\n').links).toEqual([
      { label: 'Review', url: 'https://example.test/review' },
      { label: 'jambase.com', url: 'https://www.jambase.com/show/1' },
    ]);
  });

  it('keeps a bar that is part of the label', () => {
    expect(parseLinks('Night one | early set | https://example.test/a').links).toEqual([
      { label: 'Night one | early set', url: 'https://example.test/a' },
    ]);
  });

  it('rejects anything that is not an http or https address', () => {
    const { links, rejected } = parseLinks('javascript:alert(1)\nnot a link\nmailto:a@example.test\nBad | ftp://example.test\nhttps://example.test/ok\nhttps://exa mple.test');
    expect(links).toEqual([{ label: 'example.test', url: 'https://example.test/ok' }]);
    expect(rejected).toEqual(['javascript:alert(1)', 'not a link', 'mailto:a@example.test', 'Bad | ftp://example.test', 'https://exa mple.test']);
  });

  it('skips blank lines and repeats', () => {
    expect(parseLinks('\n\nhttps://example.test/a\n  \nAgain | https://example.test/a\n').links).toHaveLength(1);
  });

  it('keeps at most the allowed number', () => {
    const many = Array.from({ length: MAX_LINKS + 5 }, (_, i) => `https://example.test/${i}`).join('\n');
    expect(parseLinks(many).links).toHaveLength(MAX_LINKS);
  });
});

describe('formatLinks', () => {
  it('round-trips through parseLinks', () => {
    const links = [{ label: 'Review', url: 'https://example.test/review' }, { label: 'setlist.fm', url: 'https://www.setlist.fm/x' }];
    expect(parseLinks(formatLinks(links)).links).toEqual(links);
    expect(formatLinks(undefined)).toBe('');
  });
});
