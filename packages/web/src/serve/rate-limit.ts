import type { IncomingMessage } from 'node:http';

export interface LoginRateLimit {
  /** Failed attempts allowed per window. Default 10. */
  maxAttempts?: number;
  /** Window length in milliseconds. Default 10 minutes. */
  windowMs?: number;
}

export interface LoginLimiter {
  /** Seconds to wait before `key` may try again; 0 when it is not blocked. */
  retryAfterSeconds(key: string): number;
  recordFailure(key: string): void;
}

const DEFAULT_MAX_ATTEMPTS = 10;
const DEFAULT_WINDOW_MS = 10 * 60 * 1000;
const MAX_TRACKED_KEYS = 10_000;

/** In-memory sliding window of failed logins per key (the client address). */
export function createLoginLimiter(
  options: LoginRateLimit = {},
  now: () => number = Date.now,
): LoginLimiter {
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const failures = new Map<string, number[]>();

  const recent = (key: string): number[] => {
    const cutoff = now() - windowMs;
    const kept = (failures.get(key) ?? []).filter((at) => at > cutoff);
    if (kept.length === 0) {
      failures.delete(key);
    } else {
      failures.set(key, kept);
    }
    return kept;
  };

  return {
    retryAfterSeconds(key) {
      const kept = recent(key);
      if (kept.length < maxAttempts) {
        return 0;
      }
      const oldest = kept[kept.length - maxAttempts] ?? now();
      return Math.max(1, Math.ceil((oldest + windowMs - now()) / 1000));
    },
    recordFailure(key) {
      const kept = recent(key);
      kept.push(now());
      failures.set(key, kept);
      if (failures.size > MAX_TRACKED_KEYS) {
        // Forget the oldest key rather than grow without bound under a flood of addresses.
        const first = failures.keys().next().value;
        if (first !== undefined) {
          failures.delete(first);
        }
      }
    },
  };
}

/**
 * The address a login is counted against: the socket's, or the last `X-Forwarded-For` entry
 * (the one the trusted proxy appended) when `trustProxy` is on.
 */
export function clientAddress(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const header = req.headers['x-forwarded-for'];
    const raw = Array.isArray(header) ? header.join(',') : header;
    const last = raw?.split(',').at(-1)?.trim();
    if (last) {
      return last;
    }
  }
  return req.socket.remoteAddress ?? 'unknown';
}
