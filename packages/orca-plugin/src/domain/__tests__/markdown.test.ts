import { describe, expect, it } from 'vitest';
import { renderMarkdownToHtml } from '../markdown.ts';

describe('renderMarkdownToHtml', () => {
  it('renderiza encabezados, listas, checklists y bloques de código escapando HTML', () => {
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

  it('bloquea enlaces javascript: potencialmente peligrosos', () => {
    const html = renderMarkdownToHtml('[click](javascript:alert(1))');
    expect(html).not.toContain('href=');
    expect(html).toContain('<p>click</p>');
  });
});
