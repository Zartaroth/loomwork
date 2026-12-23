import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BacklogError } from '../../domain/index.ts';

export interface LockOptions {
  /** Maximum time spent trying to acquire the lock (ms). */
  timeoutMs?: number;
  /** Expiry of an orphaned lock if it was not released (ms). */
  staleMs?: number;
  /** Base pause between retries (ms). */
  retryDelayMs?: number;
  /** Identifier of the owner acquiring the lock (for diagnostics). */
  owner?: string;
}

export interface SyncLockOptions {
  /** Expiry of an orphaned sync lock (ms). */
  staleMs?: number;
  /** Maximum extra passes for coalesced requests, to avoid infinite loops. */
  maxExtraPasses?: number;
  /** Owner identifier (for diagnostics). */
  owner?: string;
}

export interface SyncLockResult<T> {
  coalesced: boolean;
  extraPasses: number;
  result?: T;
}

export interface ExclusiveSyncLockOptions {
  /** Maximum time to wait for the lock before failing with `SyncLockTimeoutError` (ms). */
  timeoutMs?: number;
  /** Expiry of an orphaned sync lock (ms). */
  staleMs?: number;
  /** Base pause between polls (ms). */
  retryDelayMs?: number;
  /** Owner identifier (for diagnostics). */
  owner?: string;
}

/** Handed to the holder of an exclusive sync lock. */
export interface ExclusiveSyncLockContext {
  /** Deletes `.sync-requested` if present; resolves `true` when a coalesced request was pending. */
  takeSyncRequest(): Promise<boolean>;
}

/** Thrown when the sync lock was not released before the wait timeout. */
export class SyncLockTimeoutError extends BacklogError {
  constructor(lockPath: string, timeoutMs: number) {
    super(
      'LOCK_TIMEOUT',
      `A sync is running (${SYNC_LOCK_FILE}); timed out after ${timeoutMs} ms waiting for "${lockPath}". Retry the command once it finishes.`,
      { lockPath, timeoutMs },
    );
    this.name = 'SyncLockTimeoutError';
  }
}

interface LockPayload {
  token: string;
  pid: number;
  owner: string;
  acquiredAt: string;
  expiresAt: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_STALE_MS = 30_000;
const DEFAULT_SYNC_STALE_MS = 120_000;
const DEFAULT_RETRY_DELAY_MS = 25;
const DEFAULT_EXCLUSIVE_TIMEOUT_MS = 60_000;
const EXCLUSIVE_RETRY_DELAY_MS = 100;
const DEFAULT_MAX_EXTRA_PASSES = 5;

const SYNC_LOCK_FILE = '.sync.lock';
const SYNC_REQUESTED_FILE = '.sync-requested';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isLockStale(lockPath: string, staleMs: number): Promise<boolean> {
  try {
    const raw = await fs.readFile(lockPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LockPayload>;
    if (typeof parsed.expiresAt === 'number' && Date.now() > parsed.expiresAt) {
      return true;
    }
  } catch {
    // If the file is empty, corrupt or half-written, check the mtime below.
  }

  try {
    const stat = await fs.stat(lockPath);
    return Date.now() - stat.mtimeMs > staleMs;
  } catch {
    return false;
  }
}

async function releaseOwnedLock(lockPath: string, token: string): Promise<void> {
  try {
    const raw = await fs.readFile(lockPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LockPayload>;
    if (parsed.token === token) {
      await fs.rm(lockPath, { force: true });
    }
  } catch {
    // If it no longer exists or was replaced after expiring, do nothing.
  }
}

async function tryWriteLockExclusive(
  lockPath: string,
  token: string,
  owner: string,
  staleMs: number,
): Promise<boolean> {
  const now = Date.now();
  const payload: LockPayload = {
    token,
    pid: process.pid,
    owner,
    acquiredAt: new Date(now).toISOString(),
    expiresAt: now + staleMs,
  };

  try {
    const handle = await fs.open(lockPath, 'wx');
    try {
      await handle.writeFile(JSON.stringify(payload), 'utf8');
    } finally {
      await handle.close();
    }
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EEXIST') {
      throw new BacklogError(
        'LOCK_TIMEOUT',
        `Could not create the lock "${lockPath}": ${String(error)}`,
      );
    }
    return false;
  }
}

/**
 * Serializes writes over `.backlog/` by creating `.backlog/.lock` with `O_EXCL` (`wx`),
 * expiry for orphaned locks and bounded waiting with retries.
 */
export async function withBacklogLock<T>(
  backlogDir: string,
  fn: () => Promise<T>,
  options: LockOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const staleMs = options.staleMs ?? DEFAULT_STALE_MS;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const owner = options.owner ?? 'backlog';

  await fs.mkdir(backlogDir, { recursive: true });
  const lockPath = path.join(backlogDir, '.lock');
  const token = randomUUID();
  const deadline = Date.now() + timeoutMs;

  let acquired = false;
  while (!acquired) {
    acquired = await tryWriteLockExclusive(lockPath, token, owner, staleMs);
    if (acquired) {
      break;
    }

    if (await isLockStale(lockPath, staleMs)) {
      await fs.rm(lockPath, { force: true });
      continue;
    }

    if (Date.now() >= deadline) {
      throw new BacklogError(
        'LOCK_TIMEOUT',
        `Timed out (${timeoutMs} ms) waiting for the write lock on "${lockPath}".`,
      );
    }

    const jitter = Math.floor(Math.random() * 15);
    await sleep(retryDelayMs + jitter);
  }

  try {
    return await fn();
  } finally {
    await releaseOwnedLock(lockPath, token);
  }
}

/**
 * Serializes syncs against GitHub through `.backlog/.sync.lock` (`O_EXCL` + expiry).
 * If the lock is taken, records `.backlog/.sync-requested` for coalescing and exits without doing anything.
 * The lock holder checks `.sync-requested` before releasing it and runs an extra pass
 * bounded by `maxExtraPasses` (avoiding infinite loops).
 */
export async function withSyncLockOrCoalesce<T>(
  backlogDir: string,
  fn: (passIndex: number) => Promise<T>,
  options: SyncLockOptions = {},
): Promise<SyncLockResult<T>> {
  const staleMs = options.staleMs ?? DEFAULT_SYNC_STALE_MS;
  const maxExtraPasses = options.maxExtraPasses ?? DEFAULT_MAX_EXTRA_PASSES;
  const owner = options.owner ?? 'sync';

  await fs.mkdir(backlogDir, { recursive: true });
  const lockPath = path.join(backlogDir, SYNC_LOCK_FILE);
  const requestedPath = path.join(backlogDir, SYNC_REQUESTED_FILE);
  const token = randomUUID();

  const tryAcquire = async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (await tryWriteLockExclusive(lockPath, token, owner, staleMs)) {
        return true;
      }
      if (await isLockStale(lockPath, staleMs)) {
        await fs.rm(lockPath, { force: true });
        continue;
      }
      return false;
    }
    return false;
  };

  let acquired = await tryAcquire();
  if (!acquired) {
    await fs.writeFile(requestedPath, `${new Date().toISOString()}\n`, 'utf8');
    // Single retry after marking `.sync-requested`, to close the window right when the Owner releases the lock.
    acquired = await tryAcquire();
    if (!acquired) {
      return { coalesced: true, extraPasses: 0 };
    }
  }

  try {
    await fs.rm(requestedPath, { force: true });
    let extraPasses = 0;
    let lastResult = await fn(0);

    while (existsSync(requestedPath)) {
      await fs.rm(requestedPath, { force: true });
      if (extraPasses >= maxExtraPasses) {
        break;
      }
      extraPasses += 1;
      lastResult = await fn(extraPasses);
    }

    return { coalesced: false, extraPasses, result: lastResult };
  } finally {
    await releaseOwnedLock(lockPath, token);
  }
}

/**
 * Takes `.sync.lock` like `withSyncLockOrCoalesce` (same file, token and stale rules) but waits
 * for a free lock instead of coalescing. Polls until the timeout, then throws `SyncLockTimeoutError`.
 * The holder drains coalesced requests through `takeSyncRequest()` before the lock is released.
 */
export async function withSyncLockExclusive<T>(
  backlogDir: string,
  fn: (context: ExclusiveSyncLockContext) => Promise<T>,
  options: ExclusiveSyncLockOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_EXCLUSIVE_TIMEOUT_MS;
  const staleMs = options.staleMs ?? DEFAULT_SYNC_STALE_MS;
  const retryDelayMs = options.retryDelayMs ?? EXCLUSIVE_RETRY_DELAY_MS;
  const owner = options.owner ?? 'sync-init';

  await fs.mkdir(backlogDir, { recursive: true });
  const lockPath = path.join(backlogDir, SYNC_LOCK_FILE);
  const requestedPath = path.join(backlogDir, SYNC_REQUESTED_FILE);
  const token = randomUUID();
  const deadline = Date.now() + timeoutMs;

  while (!(await tryWriteLockExclusive(lockPath, token, owner, staleMs))) {
    if (await isLockStale(lockPath, staleMs)) {
      await fs.rm(lockPath, { force: true });
      continue;
    }
    if (Date.now() >= deadline) {
      throw new SyncLockTimeoutError(lockPath, timeoutMs);
    }
    await sleep(retryDelayMs);
  }

  try {
    return await fn({
      takeSyncRequest: async () => {
        if (!existsSync(requestedPath)) {
          return false;
        }
        await fs.rm(requestedPath, { force: true });
        return true;
      },
    });
  } finally {
    await releaseOwnedLock(lockPath, token);
  }
}
