import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../../src/ui/lib/markdown';

describe('renderMarkdown', () => {
  it('renders headings, paragraphs, lists and inline styles', () => {
    expect(renderMarkdown('# Scene\nRain on the **roof**.\nShe *waits*.\n\n- one\n- two\n\n1. a\n2. b')).toBe(
      '<h3>Scene</h3><p>Rain on the <strong>roof</strong>.<br>She <em>waits</em>.</p>' +
        '<ul><li>one</li><li>two</li></ul><ol><li>a</li><li>b</li></ol>',
    );
  });

  it('escapes HTML so notes cannot inject markup', () => {
    const html = renderMarkdown('<img src=x onerror=alert(1)> & "quotes"');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&amp;');
  });

  it('renders quotes and code', () => {
    expect(renderMarkdown('> Panel 1: `wide shot`')).toBe(
      '<blockquote>Panel 1: <code>wide shot</code></blockquote>',
    );
  });
});
