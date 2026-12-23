import { WEB_BOARD_HTML } from '../page/index.ts';
import { buildCsp } from '../server/headers.ts';

export const READ_ONLY_META = '<meta name="loomwork-board-mode" content="read-only" />';

export interface ServePage {
  html: string;
  /** Content-Security-Policy that allows exactly the page's own inline script. */
  csp: string;
}

/** The board page with the read-only flag in its head, and the CSP that matches it. */
export function buildServePage(): ServePage {
  const marker = '<title>Loomwork Board</title>';
  if (!WEB_BOARD_HTML.includes(marker)) {
    throw new Error('The board page changed: cannot place the read-only flag.');
  }
  const html = WEB_BOARD_HTML.replace(marker, `${marker}\n    ${READ_ONLY_META}`);
  const csp = buildCsp(html);
  return { html, csp };
}
