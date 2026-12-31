import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { PrBadgeState, PrStatusInfo } from '@loomwork/board-ui';
import type { JsonValue, StorageApi } from '../types/orca-api.ts';

export { resolveGithubRepoUrl } from '@loomwork/board-ui/backend';

const execFileAsync = promisify(execFile);

const PR_CACHE_STORAGE_KEY = 'pr-status-cache-v2';
/** Unscoped entries of the old cache: PR numbers of different repositories collided. */
export const LEGACY_PR_CACHE_STORAGE_KEY = 'pr-status-cache-v1';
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
    return { state: 'merged', label: 'Merged' };
  }
  if (upper === 'CLOSED') {
    return { state: 'closed', label: 'Closed' };
  }
  if (raw.isDraft) {
    return { state: 'draft', label: 'Draft' };
  }
  const review = raw.reviewDecision?.toUpperCase() ?? '';
  if (review === 'CHANGES_REQUESTED') {
    return { state: 'changes_requested', label: 'Changes' };
  }
  if (review === 'APPROVED') {
    return { state: 'approved', label: 'Approved' };
  }
  if (review === 'REVIEW_REQUIRED') {
    return { state: 'review', label: 'In review' };
  }
  return { state: 'open', label: 'Open' };
}

function parseEntry(value: unknown): PrStatusInfo | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const rec = value as Record<string, JsonValue>;
  if (
    typeof rec.pr === 'number' &&
    typeof rec.state === 'string' &&
    typeof rec.label === 'string' &&
    typeof rec.checkedAt === 'number'
  ) {
    return {
      pr: rec.pr,
      state: rec.state as PrBadgeState,
      label: rec.label,
      url: typeof rec.url === 'string' ? rec.url : null,
      checkedAt: rec.checkedAt,
    };
  }
  return null;
}

export type PrUpdateListener = (projectKey: string, updates: Record<number, PrStatusInfo>) => void;

/**
 * Asynchronous, non-blocking cache of the PR state queried with `gh pr view`. Every entry belongs
 * to one project: PR #44 of two repositories are two entries, in memory and in storage.
 */
export class PrStatusCache {
  private readonly cache = new Map<string, Map<number, PrStatusInfo>>();
  private readonly inFlight = new Set<string>();
  private loadedFromStorage = false;

  async hydrate(storage: StorageApi): Promise<void> {
    if (this.loadedFromStorage) {
      return;
    }
    this.loadedFromStorage = true;
    try {
      await storage.delete(LEGACY_PR_CACHE_STORAGE_KEY);
      const stored = await storage.get(PR_CACHE_STORAGE_KEY);
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
        return;
      }
      for (const [projectKey, entries] of Object.entries(stored)) {
        if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
          continue;
        }
        for (const [key, value] of Object.entries(entries)) {
          const info = parseEntry(value);
          if (info && Number.isInteger(Number(key))) {
            this.forProject(projectKey).set(Number(key), info);
          }
        }
      }
    } catch {
      // Ignore storage read failure
    }
  }

  private forProject(projectKey: string): Map<number, PrStatusInfo> {
    let entries = this.cache.get(projectKey);
    if (!entries) {
      entries = new Map();
      this.cache.set(projectKey, entries);
    }
    return entries;
  }

  getCached(projectKey: string, prNumber: number): PrStatusInfo | null {
    return this.cache.get(projectKey)?.get(prNumber) ?? null;
  }

  /**
   * Schedules the update in the background without blocking the panel snapshot.
   */
  scheduleRefresh(
    projectKey: string,
    prNumbers: readonly number[],
    repoDir: string | null,
    storage: StorageApi,
    onUpdated: PrUpdateListener,
  ): void {
    if (!repoDir) {
      return;
    }
    const now = Date.now();
    const stale = [...new Set(prNumbers)].filter((pr) => {
      if (pr <= 0 || this.inFlight.has(`${projectKey}#${pr}`)) {
        return false;
      }
      const existing = this.getCached(projectKey, pr);
      return !existing || now - existing.checkedAt > PR_CACHE_TTL_MS;
    });

    if (stale.length === 0) {
      return;
    }

    for (const pr of stale) {
      this.inFlight.add(`${projectKey}#${pr}`);
    }

    void this.fetchBatch(projectKey, stale, repoDir, storage, onUpdated);
  }

  private async fetchBatch(
    projectKey: string,
    prNumbers: readonly number[],
    repoDir: string,
    storage: StorageApi,
    onUpdated: PrUpdateListener,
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
          this.forProject(projectKey).set(pr, info);
          updates[pr] = info;
        } catch {
          // If `gh` is not authenticated, there is no network or the PR belongs to another repo, keep the cache or null.
        } finally {
          this.inFlight.delete(`${projectKey}#${pr}`);
        }
      }),
    );

    if (Object.keys(updates).length > 0) {
      await this.persist(storage);
      onUpdated(projectKey, updates);
    }
  }

  private async persist(storage: StorageApi): Promise<void> {
    try {
      const serialized: Record<string, JsonValue> = {};
      for (const [projectKey, entries] of this.cache.entries()) {
        const byPr: Record<string, JsonValue> = {};
        for (const [pr, val] of entries.entries()) {
          byPr[String(pr)] = {
            pr: val.pr,
            state: val.state,
            label: val.label,
            url: val.url,
            checkedAt: val.checkedAt,
          };
        }
        serialized[projectKey] = byPr;
      }
      await storage.set(PR_CACHE_STORAGE_KEY, serialized);
    } catch {
      // Ignore cache persistence failure
    }
  }
}
