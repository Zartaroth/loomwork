import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { BacklogConfig } from '../../vendor/backlog-core.d.mts';
import type { PrBadgeState, PrStatusInfo } from '../protocol.ts';
import type { JsonValue, StorageApi } from '../types/orca-api.ts';

const execFileAsync = promisify(execFile);

const PR_CACHE_STORAGE_KEY = 'pr-status-cache-v1';
const PR_CACHE_TTL_MS = 5 * 60 * 1000;

interface GhPrViewResponse {
  state?: string;
  url?: string;
  isDraft?: boolean;
  reviewDecision?: string | null;
}

function mapGhToBadge(raw: GhPrViewResponse): { state: PrBadgeState; label: string } {
  const upper = raw.state?.toUpperCase() ?? 'OPEN';
  if (upper === 'MERGED') {
    return { state: 'merged', label: 'Fusionado' };
  }
  if (upper === 'CLOSED') {
    return { state: 'closed', label: 'Cerrado' };
  }
  if (raw.isDraft) {
    return { state: 'draft', label: 'Borrador' };
  }
  const review = raw.reviewDecision?.toUpperCase() ?? '';
  if (review === 'CHANGES_REQUESTED') {
    return { state: 'changes_requested', label: 'Cambios' };
  }
  if (review === 'APPROVED') {
    return { state: 'approved', label: 'Aprobado' };
  }
  if (review === 'REVIEW_REQUIRED') {
    return { state: 'review', label: 'In review' };
  }
  return { state: 'open', label: 'Abierto' };
}

/**
 * Resuelve la URL HTTPS del repositorio GitHub a partir de `backlog.yaml` o `git remote get-url origin`.
 */
export async function resolveGithubRepoUrl(
  config: BacklogConfig | null,
  repoDir: string | null,
): Promise<string | null> {
  if (config?.github.owner && config.github.repo) {
    return `https://github.com/${config.github.owner}/${config.github.repo}`;
  }
  if (!repoDir) {
    return null;
  }
  try {
    const { stdout } = await execFileAsync('git', ['remote', 'get-url', 'origin'], {
      cwd: repoDir,
      encoding: 'utf8',
      timeout: 3000,
    });
    const remote = stdout.trim();
    const sshMatch = /^git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/.exec(remote);
    if (sshMatch) {
      return `https://github.com/${sshMatch[1]}/${sshMatch[2]}`;
    }
    const httpsMatch = /^https?:\/\/github\.com\/([^/]+)\/(.+?)(?:\.git)?$/.exec(remote);
    if (httpsMatch) {
      return `https://github.com/${httpsMatch[1]}/${httpsMatch[2]}`;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Caché asíncrona y no bloqueante del estado de los PR consultado con `gh pr view`.
 */
export class PrStatusCache {
  private readonly cache = new Map<number, PrStatusInfo>();
  private readonly inFlight = new Set<number>();
  private loadedFromStorage = false;

  async hydrate(storage: StorageApi): Promise<void> {
    if (this.loadedFromStorage) {
      return;
    }
    this.loadedFromStorage = true;
    try {
      const stored = await storage.get(PR_CACHE_STORAGE_KEY);
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        for (const [key, value] of Object.entries(stored)) {
          const num = Number(key);
          if (
            !Number.isInteger(num) ||
            !value ||
            typeof value !== 'object' ||
            Array.isArray(value)
          ) {
            continue;
          }
          const rec = value as Record<string, JsonValue>;
          if (
            typeof rec.pr === 'number' &&
            typeof rec.state === 'string' &&
            typeof rec.label === 'string' &&
            typeof rec.checkedAt === 'number'
          ) {
            this.cache.set(num, {
              pr: rec.pr,
              state: rec.state as PrBadgeState,
              label: rec.label,
              url: typeof rec.url === 'string' ? rec.url : null,
              checkedAt: rec.checkedAt,
            });
          }
        }
      }
    } catch {
      // Ignorar fallo de lectura de storage
    }
  }

  getCached(prNumber: number): PrStatusInfo | null {
    return this.cache.get(prNumber) ?? null;
  }

  snapshotAll(): Record<number, PrStatusInfo> {
    const out: Record<number, PrStatusInfo> = {};
    for (const [pr, info] of this.cache.entries()) {
      out[pr] = info;
    }
    return out;
  }

  /**
   * Programa la actualización en segundo plano sin bloquear el snapshot del panel.
   */
  scheduleRefresh(
    prNumbers: readonly number[],
    repoDir: string | null,
    storage: StorageApi,
    onUpdated: (updates: Record<number, PrStatusInfo>) => void,
  ): void {
    if (!repoDir) {
      return;
    }
    const now = Date.now();
    const stale = [...new Set(prNumbers)].filter((pr) => {
      if (pr <= 0 || this.inFlight.has(pr)) {
        return false;
      }
      const existing = this.cache.get(pr);
      return !existing || now - existing.checkedAt > PR_CACHE_TTL_MS;
    });

    if (stale.length === 0) {
      return;
    }

    for (const pr of stale) {
      this.inFlight.add(pr);
    }

    void this.fetchBatch(stale, repoDir, storage, onUpdated);
  }

  private async fetchBatch(
    prNumbers: readonly number[],
    repoDir: string,
    storage: StorageApi,
    onUpdated: (updates: Record<number, PrStatusInfo>) => void,
  ): Promise<void> {
    const updates: Record<number, PrStatusInfo> = {};

    await Promise.all(
      prNumbers.map(async (pr) => {
        try {
          const { stdout } = await execFileAsync(
            'gh',
            ['pr', 'view', String(pr), '--json', 'state,url,isDraft,reviewDecision'],
            { cwd: repoDir, encoding: 'utf8', timeout: 5000 },
          );
          const parsed = JSON.parse(stdout) as GhPrViewResponse;
          const mapped = mapGhToBadge(parsed);
          const info: PrStatusInfo = {
            pr,
            state: mapped.state,
            label: mapped.label,
            url: typeof parsed.url === 'string' ? parsed.url : null,
            checkedAt: Date.now(),
          };
          this.cache.set(pr, info);
          updates[pr] = info;
        } catch {
          // Si `gh` no está autenticado, no hay red o el PR es de otro repo, conservamos caché o null.
        } finally {
          this.inFlight.delete(pr);
        }
      }),
    );

    if (Object.keys(updates).length > 0) {
      try {
        const serialized: Record<string, JsonValue> = {};
        for (const [key, val] of this.cache.entries()) {
          serialized[String(key)] = {
            pr: val.pr,
            state: val.state,
            label: val.label,
            url: val.url,
            checkedAt: val.checkedAt,
          };
        }
        await storage.set(PR_CACHE_STORAGE_KEY, serialized);
      } catch {
        // Ignorar fallo de persistencia en caché
      }
      onUpdated(updates);
    }
  }
}
