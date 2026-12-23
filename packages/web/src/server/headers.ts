import { createHash } from 'node:crypto';

/** Hash source (`'sha256-…'`) of the page's single inline script. */
function inlineScriptHash(html: string): string {
  const match = /<script>([\s\S]*?)<\/script>/.exec(html);
  if (!match?.[1]) {
    throw new Error('The board page has no inline script to hash.');
  }
  return `'sha256-${createHash('sha256').update(match[1], 'utf8').digest('base64')}'`;
}

/** Content-Security-Policy that allows exactly the page's own inline script and its styles. */
export function buildCsp(html: string): string {
  return [
    "default-src 'none'",
    `script-src ${inlineScriptHash(html)}`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** Security headers shared by the local board and the serve mode. */
export function baseHeaders(csp: string): Record<string, string> {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': csp,
  };
}
