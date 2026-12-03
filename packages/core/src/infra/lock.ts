import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { BacklogError } from '../domain/errors.ts';

export interface LockOptions {
  /** Tiempo máximo de espera intentando adquirir el bloqueo (ms). */
  timeoutMs?: number;
  /** Caducidad de un bloqueo huérfano si no se liberó (ms). */
  staleMs?: number;
  /** Pausa base entre reintentos (ms). */
  retryDelayMs?: number;
  /** Identificador del propietario que adquiere el bloqueo (para diagnóstico). */
  owner?: string;
}

export interface SyncLockOptions {
  /** Caducidad de un bloqueo huérfano de sincronización (ms). */
  staleMs?: number;
  /** Máximo de pasadas extra por peticiones coalescidas para evitar bucles infinitos. */
  maxExtraPasses?: number;
  /** Identificador del propietario (para diagnóstico). */
  owner?: string;
}

export interface SyncLockResult<T> {
  coalesced: boolean;
  extraPasses: number;
  result?: T;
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
    // Si el fichero está vacío, corrupto o a medio escribir, comprobar mtime abajo.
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
    // Si ya no existe o fue reemplazado tras caducar, no hacemos nada.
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
        `No se pudo crear el bloqueo "${lockPath}": ${String(error)}`,
      );
    }
    return false;
  }
}

/**
 * Serializa escrituras sobre `.backlog/` creando `.backlog/.lock` con `O_EXCL` (`wx`),
 * caducidad para bloqueos huérfanos y espera acotada con reintentos.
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
        `Tiempo de espera agotado (${timeoutMs} ms) esperando el bloqueo de escritura en "${lockPath}".`,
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
 * Serializa sincronizaciones contra GitHub mediante `.backlog/.sync.lock` (`O_EXCL` + caducidad).
 * Si el bloqueo está tomado, registra `.backlog/.sync-requested` para coalescencia y sale sin hacer nada.
 * Quien posee el bloqueo comprueba `.sync-requested` antes de soltarlo y ejecuta una pasada extra
 * acotada por `maxExtraPasses` (evitando bucles infinitos).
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
    // Reintento único tras marcar `.sync-requested` para cerrar la ventana justo cuando el titular suelta el lock.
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
