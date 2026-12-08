import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';

/**
 * Generates a cryptographically random URL-safe token for local server sessions.
 */
export function generateAuthToken(): string {
  return randomBytes(24).toString('base64url');
}

/**
 * Compares a candidate token against the expected session token in constant time.
 */
export function isValidToken(candidate: string | null | undefined, expected: string): boolean {
  if (!candidate || candidate.length === 0 || expected.length === 0) {
    return false;
  }
  const actualBuf = Buffer.from(candidate, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Guards against DNS rebinding by accepting only `127.0.0.1:<port>` or `localhost:<port>`.
 */
export function isAllowedHostHeader(hostHeader: string | undefined, port: number): boolean {
  if (!hostHeader) {
    return false;
  }
  const normalized = hostHeader.trim().toLowerCase();
  return normalized === `127.0.0.1:${port}` || normalized === `localhost:${port}`;
}

/**
 * Extracts the session token from the `?token=` URL query parameter.
 */
export function extractQueryToken(url: URL): string | null {
  const raw = url.searchParams.get('token');
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Extracts the session token from `Authorization: Bearer <token>` or `X-Loomwork-Token`.
 */
export function extractHeaderToken(headers: IncomingHttpHeaders): string | null {
  const custom = headers['x-loomwork-token'];
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return custom.trim();
  }
  const auth = headers.authorization;
  if (typeof auth === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return null;
}
