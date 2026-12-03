import { randomUUID } from 'node:crypto';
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

interface LockPayload {
  token: string;
  pid: number;
  owner: string;
  acquiredAt: string;
  expiresAt: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_STALE_MS = 30_000;
const DEFAULT_RETRY_DELAY_MS = 25;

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
      acquired = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST') {
        throw new BacklogError(
          'LOCK_TIMEOUT',
          `No se pudo crear el bloqueo "${lockPath}": ${String(error)}`,
        );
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
  }

  try {
    return await fn();
  } finally {
    await releaseOwnedLock(lockPath, token);
  }
}
