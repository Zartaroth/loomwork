import type { IncomingMessage, ServerResponse } from 'node:http';

const MAX_FORM_BYTES = 8 * 1024;

export function baseHeaders(csp: string): Record<string, string> {
  return {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': csp,
  };
}

export function sendHtml(
  res: ServerResponse,
  status: number,
  html: string,
  headers: Record<string, string>,
  extra: Record<string, string> = {},
): void {
  res.writeHead(status, { ...headers, ...extra, 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

export function redirect(
  res: ServerResponse,
  status: 302 | 303,
  location: string,
  headers: Record<string, string>,
  extra: Record<string, string> = {},
): void {
  res.writeHead(status, { ...headers, ...extra, Location: location });
  res.end();
}

/** Reads the `token` of a login form (urlencoded) or JSON body; null when it is absent or too big. */
export async function readLoginToken(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.length;
    if (total > MAX_FORM_BYTES) {
      return null;
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  const type = req.headers['content-type'] ?? '';
  if (type.includes('application/json')) {
    try {
      const parsed = JSON.parse(raw) as { token?: unknown };
      return typeof parsed.token === 'string' ? parsed.token.trim() || null : null;
    } catch {
      return null;
    }
  }
  const token = new URLSearchParams(raw).get('token');
  return token ? token.trim() || null : null;
}
