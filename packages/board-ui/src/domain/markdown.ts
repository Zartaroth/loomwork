function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:')
  ) {
    return trimmed;
  }
  return null;
}

function renderInline(raw: string): string {
  const codeSpans: string[] = [];
  const urls: string[] = [];
  let html = escapeHtml(raw.replaceAll('\uE000', ''));

  html = html.replace(/`([^`]+)`/g, (_m, code: string) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\uE000C${idx}\uE000`;
  });

  html = html.replace(
    /\[([^\]]+)\]\(((?:[^()\s]+|\([^)]*\))+)\)/g,
    (_m, label: string, url: string) => {
      const safeUrl = sanitizeHref(url);
      if (!safeUrl) {
        return label;
      }
      const idx = urls.length;
      urls.push(escapeHtml(safeUrl));
      return `<a href="\uE000U${idx}\uE000" data-external-href="\uE000U${idx}\uE000">${label}</a>`;
    },
  );

  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(
    /(^|[^\p{L}\p{N}_])__([^_\s](?:[^_]*?[^_\s])?)__(?=$|[^\p{L}\p{N}_])/gu,
    '$1<strong>$2</strong>',
  );
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  html = html.replace(
    /(^|[^\p{L}\p{N}_])_([^_\s](?:[^_]*?[^_\s])?)_(?=$|[^\p{L}\p{N}_])/gu,
    '$1<em>$2</em>',
  );

  html = html.replace(/\uE000U(\d+)\uE000/g, (_m, idx: string) => urls[Number(idx)] ?? '');
  html = html.replace(/\uE000C(\d+)\uE000/g, (_m, idx: string) => codeSpans[Number(idx)] ?? '');
  return html;
}

/**
 * Renders safe Markdown to HTML for the ticket spec and makes the `- [ ]` / `- [x]` checklists interactive.
 */
export function renderMarkdownToHtml(
  markdown: string,
  options: { interactiveChecklist?: boolean } = {},
): string {
  const interactive = options.interactiveChecklist ?? true;
  const lines = markdown.split(/\r?\n/);
  const out: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let checklistIndex = 0;

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      closeList();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        out.push(`<pre class="md-code"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inCodeBlock = false;
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (trimmed.length === 0) {
      closeList();
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      closeList();
      out.push('<hr />');
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      closeList();
      const level = headingMatch[1]?.length ?? 2;
      const content = headingMatch[2] ?? '';
      out.push(`<h${level}>${renderInline(content)}</h${level}>`);
      continue;
    }

    const quoteMatch = /^>\s?(.*)$/.exec(trimmed);
    if (quoteMatch) {
      closeList();
      out.push(`<blockquote>${renderInline(quoteMatch[1] ?? '')}</blockquote>`);
      continue;
    }

    const checkMatch = /^[-*]\s+\[([ xX])\]\s+(.+)$/.exec(trimmed);
    if (checkMatch) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        out.push('<ul class="md-list">');
      }
      const checked = checkMatch[1]?.toLowerCase() === 'x';
      const idx = checklistIndex;
      checklistIndex += 1;
      const disabledAttr = interactive ? '' : ' disabled';
      const checkedAttr = checked ? ' checked' : '';
      const doneClass = checked ? ' is-checked' : '';
      out.push(
        `<li class="md-check-item${doneClass}"><label><input type="checkbox" data-checklist-index="${idx}"${checkedAttr}${disabledAttr} /><span>${renderInline(checkMatch[2] ?? '')}</span></label></li>`,
      );
      continue;
    }

    const ulMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (ulMatch) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        out.push('<ul class="md-list">');
      }
      out.push(`<li>${renderInline(ulMatch[1] ?? '')}</li>`);
      continue;
    }

    const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (olMatch) {
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        out.push('<ol class="md-list">');
      }
      out.push(`<li>${renderInline(olMatch[1] ?? '')}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${renderInline(trimmed)}</p>`);
  }

  if (inCodeBlock) {
    out.push(`<pre class="md-code"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  closeList();

  return out.join('\n');
}
