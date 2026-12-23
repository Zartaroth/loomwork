import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'lw_session';
export const MIN_SECRET_BYTES = 32;

export interface SessionManagerOptions {
  secret: string;
  ttlMs: number;
  now?: () => number;
}

export interface SessionManager {
  /** `Set-Cookie` value that opens a session for `viewerName`. */
  issue(viewerName: string): string;
  /** `Set-Cookie` value that clears the session. */
  clear(): string;
  /** The viewer name of a valid, unexpired session in the `Cookie` header, or null. */
  verify(cookieHeader: string | undefined): string | null;
}

const COOKIE_ATTRIBUTES = 'HttpOnly; Secure; SameSite=Strict; Path=/';

export function assertSecret(secret: string | undefined): string {
  if (!secret || Buffer.byteLength(secret, 'utf8') < MIN_SECRET_BYTES) {
    throw new Error(
      `LOOMWORK_BOARD_SECRET is required and must be at least ${MIN_SECRET_BYTES} bytes.`,
    );
  }
  return secret;
}

function readCookie(header: string | undefined, name: string): string | null {
  if (!header) {
    return null;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator !== -1 && part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}

/**
 * Stateless sessions: the cookie holds `base64url(json {v: viewer, exp})` and an HMAC-SHA256
 * signature of it. A restart with the same secret keeps sessions; changing the secret ends them.
 */
export function createSessionManager(options: SessionManagerOptions): SessionManager {
  const secret = assertSecret(options.secret);
  const now = options.now ?? Date.now;
  const maxAgeSeconds = Math.max(1, Math.floor(options.ttlMs / 1000));

  const sign = (payload: string): string =>
    createHmac('sha256', secret).update(payload).digest('base64url');

  return {
    issue(viewerName) {
      const payload = Buffer.from(
        JSON.stringify({ v: viewerName, exp: now() + options.ttlMs }),
      ).toString('base64url');
      return `${SESSION_COOKIE}=${payload}.${sign(payload)}; ${COOKIE_ATTRIBUTES}; Max-Age=${maxAgeSeconds}`;
    },
    clear() {
      return `${SESSION_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0`;
    },
    verify(cookieHeader) {
      const value = readCookie(cookieHeader, SESSION_COOKIE);
      if (!value) {
        return null;
      }
      const dot = value.indexOf('.');
      if (dot <= 0) {
        return null;
      }
      const payload = value.slice(0, dot);
      const given = Buffer.from(value.slice(dot + 1), 'utf8');
      const expected = Buffer.from(sign(payload), 'utf8');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return null;
      }
      try {
        const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
          v?: unknown;
          exp?: unknown;
        };
        if (typeof parsed.v !== 'string' || typeof parsed.exp !== 'number' || parsed.exp <= now()) {
          return null;
        }
        return parsed.v;
      } catch {
        return null;
      }
    },
  };
}
