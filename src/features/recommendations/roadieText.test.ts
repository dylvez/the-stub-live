import { describe, expect, it } from 'vitest';
import { parseInline, parseReply, safeHref, stripFootnotes } from './roadieText';

describe('parseInline', () => {
  it('reads a link inside bold, as the model writes it', () => {
    expect(parseInline('Your pick is **[State Band](/search?q=State+Band) with Guest** at the Hall.')).toEqual([
      { kind: 'text', text: 'Your pick is ' },
      { kind: 'bold', children: [
        { kind: 'link', href: '/search?q=State+Band', internal: true, children: [{ kind: 'text', text: 'State Band' }] },
        { kind: 'text', text: ' with Guest' },
      ] },
      { kind: 'text', text: ' at the Hall.' },
    ]);
  });

  it('reads bold inside a link, and plain links', () => {
    expect(parseInline('[**Turnover**](/search?q=Turnover) and [site](https://example.test/a)')).toEqual([
      { kind: 'link', href: '/search?q=Turnover', internal: true, children: [{ kind: 'bold', children: [{ kind: 'text', text: 'Turnover' }] }] },
      { kind: 'text', text: ' and ' },
      { kind: 'link', href: 'https://example.test/a', internal: false, children: [{ kind: 'text', text: 'site' }] },
    ]);
  });

  it('shows an unsafe link as its words only', () => {
    expect(parseInline('[click](javascript:alert(1)) or [x](//evil.test)')).toEqual([
      { kind: 'text', text: 'click or x' },
    ]);
  });
});

describe('safeHref', () => {
  it('allows app paths and http(s), nothing else', () => {
    expect(safeHref('/venue/1')).toEqual({ href: '/venue/1', internal: true });
    expect(safeHref('https://example.test/')).toEqual({ href: 'https://example.test/', internal: false });
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.test', 'mailto:a@b.test', '/\\evil.test', 'https://u:p@example.test/']) {
      expect(safeHref(bad), bad).toBeNull();
    }
  });
});

describe('stripFootnotes', () => {
  it('drops source markers, keeps other brackets', () => {
    expect(stripFootnotes('every word. [5] Next [1][4]. Also [1, 2].')).toBe('every word. Next. Also.');
    expect(stripFootnotes('A [live] set')).toBe('A [live] set');
  });
});

describe('parseReply', () => {
  it('makes paragraphs and lists, and turns headings into bold', () => {
    const blocks = parseReply('### Top pick\nGo see it. [2]\n\n- One\n- **Two**\n\nLast line.');
    expect(blocks).toEqual([
      { kind: 'paragraph', children: [{ kind: 'bold', children: [{ kind: 'text', text: 'Top pick' }] }, { kind: 'text', text: ' Go see it.' }] },
      { kind: 'list', items: [[{ kind: 'text', text: 'One' }], [{ kind: 'bold', children: [{ kind: 'text', text: 'Two' }] }]] },
      { kind: 'paragraph', children: [{ kind: 'text', text: 'Last line.' }] },
    ]);
  });

  it('starts a list right after a sentence, without a blank line between', () => {
    expect(parseReply('If that is sold out:\n- One\n- Two\nThanks.')).toEqual([
      { kind: 'paragraph', children: [{ kind: 'text', text: 'If that is sold out:' }] },
      { kind: 'list', items: [[{ kind: 'text', text: 'One' }], [{ kind: 'text', text: 'Two' }]] },
      { kind: 'paragraph', children: [{ kind: 'text', text: 'Thanks.' }] },
    ]);
  });
});
