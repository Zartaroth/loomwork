import { createHash } from 'node:crypto';
import { WEB_BOARD_HTML } from '../page/index.ts';

export const READ_ONLY_META = '<meta name="loomwork-board-mode" content="read-only" />';

export interface ServePage {
  html: string;
  /** Content-Security-Policy that allows exactly the page's own inline script. */
  csp: string;
}

function inlineScriptHash(html: string): string {
  const match = /<script>([\s\S]*?)<\/script>/.exec(html);
  if (!match?.[1]) {
    throw new Error('The board page has no inline script to hash.');
  }
  return `'sha256-${createHash('sha256').update(match[1], 'utf8').digest('base64')}'`;
}

/** The board page with the read-only flag in its head, and the CSP that matches it. */
export function buildServePage(): ServePage {
  const marker = '<title>Loomwork Board</title>';
  if (!WEB_BOARD_HTML.includes(marker)) {
    throw new Error('The board page changed: cannot place the read-only flag.');
  }
  const html = WEB_BOARD_HTML.replace(marker, `${marker}\n    ${READ_ONLY_META}`);
  const csp = [
    "default-src 'none'",
    `script-src ${inlineScriptHash(html)}`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
  return { html, csp };
}
