import { describe, expect, it } from 'vitest';
import { renderMarkdownToHtml } from '../markdown.ts';

describe('renderMarkdownToHtml', () => {
  it('renders headings, lists, checklists and code blocks escaping HTML', () => {
    const md = [
      '## Objetivo',
      'Construir **tablero** con `<script>alert(1)</script>` y [enlace](https://example.com).',
      '',
      '## Hecho cuando',
      '- [ ] Primer paso',
      '- [x] Segundo paso',
      '',
      '```ts',
      'const x = 1 < 2;',
      '```',
    ].join('\n');

    const html = renderMarkdownToHtml(md);
    expect(html).toContain('<h2>Objetivo</h2>');
    expect(html).toContain('<strong>tablero</strong>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('data-checklist-index="0"');
    expect(html).toContain('data-checklist-index="1" checked');
    expect(html).toContain('<pre class="md-code"><code>const x = 1 &lt; 2;</code></pre>');
  });

  it('blocks potentially dangerous javascript: links', () => {
    const html = renderMarkdownToHtml('[click](javascript:alert(1))');
    expect(html).not.toContain('href=');
    expect(html).toContain('<p>click</p>');
  });

  it('renders _italics around `code`_ and _italics_ while preserving underscores in code and identifiers', () => {
    const html = renderMarkdownToHtml(
      'See _italics around `code`_ and _emphasis_ and __strong__ plus `snake_case_var` and plain_identifier and [link](https://example.com/a_b_c).',
    );
    expect(html).toContain('<em>italics around <code>code</code></em>');
    expect(html).toContain('<em>emphasis</em>');
    expect(html).toContain('<strong>strong</strong>');
    expect(html).toContain('<code>snake_case_var</code>');
    expect(html).toContain('plain_identifier');
    expect(html).toContain('href="https://example.com/a_b_c"');
  });
});
