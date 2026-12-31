import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import {
  LOOMWORK_CONFIG_FILE,
  canActorPerformAction,
  evaluateDefinitionOfReady,
  getAllowedTransitions,
  readAllEpics,
  readAllTickets,
  readBacklogConfig,
  resolveBacklogLocations,
  resolveStatusLanguage,
  runBacklogCheck,
  summarizeWip,
  type ActorContext,
  type AllowedTransitionOption,
  type BacklogConfig,
  type BacklogService,
  type DorReport,
  type Epic,
  type Ticket,
  type TicketFrontmatter,
  type TicketId,
} from '@loomwork/core';
import type {
  BacklogSnapshot,
  LiveAgentInfo,
  PendingDepInfo,
  PrStatusInfo,
  TicketCardDto,
  TicketLinks,
} from '../protocol/index.ts';
import { resolveGithubRepoUrl } from './github-url.ts';

export interface SnapshotLocation {
  backlogDir: string | null;
  mainWorktreeDir: string | null;
  source: 'setting' | 'workspace' | 'none';
  errorMessage?: string;
}

export interface SnapshotCardEnricher {
  resolveLiveAgent?: (ticket: TicketFrontmatter) => LiveAgentInfo | null;
  resolvePrStatus?: (prNumber: number) => PrStatusInfo | null;
  resolveLinks?: (
    ticket: TicketFrontmatter,
    liveAgent: LiveAgentInfo | null,
    prStatus: PrStatusInfo | null,
    githubRepoUrl: string | null,
  ) => TicketLinks;
  resolveGithubRepoUrl?: (
    config: BacklogConfig | null,
    mainWorktreeDir: string | null,
  ) => Promise<string | null>;
  onLoaded?: (context: { prNumbers: readonly number[]; mainWorktreeDir: string | null }) => void;
}

export interface CreateBacklogSnapshotOptions {
  service?: BacklogService;
  cwd?: string;
  location?: SnapshotLocation;
  actor?: ActorContext;
  enricher?: SnapshotCardEnricher;
}

/** Canonical real path of a backlog directory: the identity of its project. */
export function canonicalProjectKey(backlogDir: string): string {
  try {
    return realpathSync(backlogDir);
  } catch {
    return path.resolve(backlogDir);
  }
}

export function computePendingDeps(
  ticket: TicketFrontmatter,
  ticketsById: ReadonlyMap<TicketId, TicketFrontmatter>,
): { depsInfo: PendingDepInfo[]; pendingCount: number } {
  const depsInfo: PendingDepInfo[] = ticket.deps.map((depId) => {
    const dep = ticketsById.get(depId);
    if (!dep) {
      return { id: depId, status: 'missing', done: false };
    }
    return {
      id: depId,
      status: dep.status,
      done: dep.status === 'done',
    };
  });

  const pendingCount = depsInfo.filter((dep) => !dep.done).length;
  return { depsInfo, pendingCount };
}

/**
 * The core rejects with `DOR_FAILED` every entry to `ready` that does not meet the Definition of
 * Ready: the board disables that column, with the unmet rules as the reason.
 */
export function applyDorToTransitions(
  transitions: readonly AllowedTransitionOption[],
  dor: DorReport,
): AllowedTransitionOption[] {
  if (dor.ready) {
    return [...transitions];
  }
  const reason = `Definition of Ready: ${dor.rules
    .filter((r) => !r.ok)
    .map((r) => r.message)
    .join(' ')}`;
  return transitions.map((t) =>
    t.to === 'ready' && t.allowed ? { ...t, allowed: false, reason } : t,
  );
}

async function resolveLocation(options: CreateBacklogSnapshotOptions): Promise<SnapshotLocation> {
  if (options.location) {
    return options.location;
  }
  if (!options.cwd) {
    return { backlogDir: null, mainWorktreeDir: null, source: 'workspace' };
  }
  try {
    const loc = await resolveBacklogLocations(options.cwd);
    if (existsSync(path.join(loc.backlogDir, LOOMWORK_CONFIG_FILE))) {
      return {
        backlogDir: loc.backlogDir,
        mainWorktreeDir: loc.mainWorktreeDir,
        source: 'workspace',
      };
    }
    return { backlogDir: null, mainWorktreeDir: null, source: 'none' };
  } catch (error) {
    return {
      backlogDir: null,
      mainWorktreeDir: null,
      source: 'none',
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}

async function loadBacklogData(
  backlogDir: string | null,
  service?: BacklogService,
): Promise<{
  config: BacklogConfig;
  rawTickets: Ticket[];
  rawEpics: Epic[];
  checkIssuesCount: number;
}> {
  if (backlogDir) {
    const [config, rawTickets, rawEpics, checkResult] = await Promise.all([
      readBacklogConfig(backlogDir),
      readAllTickets(backlogDir),
      readAllEpics(backlogDir),
      runBacklogCheck(backlogDir).catch(() => ({ ok: true, issues: [] })),
    ]);
    return {
      config,
      rawTickets,
      rawEpics,
      checkIssuesCount: checkResult.issues.length,
    };
  }
  if (!service) {
    throw new Error('Either location.backlogDir or service is required to build a snapshot.');
  }
  const [config, rawTickets, epicEntries, checkResult] = await Promise.all([
    service.getConfig(),
    service.listTicketsFull(),
    service.listEpics(),
    service.check().catch(() => ({ ok: true, issues: [] })),
  ]);
  return {
    config,
    rawTickets,
    rawEpics: epicEntries.map((entry) => entry.epic),
    checkIssuesCount: checkResult.issues.length,
  };
}

function buildDefaultLinks(
  fm: TicketFrontmatter,
  githubRepoUrl: string | null,
  cachedPrUrl: string | null,
): TicketLinks {
  const prUrl =
    cachedPrUrl ??
    (fm.pr && githubRepoUrl ? `${githubRepoUrl.replace(/\/$/, '')}/pull/${fm.pr}` : null);
  return {
    prUrl,
    worktreeWorkspaceId: null,
    workerTerminalId: null,
  };
}

export async function createBacklogSnapshot(
  options: CreateBacklogSnapshotOptions,
): Promise<BacklogSnapshot> {
  const located = await resolveLocation(options);
  const actor = options.actor ?? (options.service ? await options.service.whoami() : undefined);

  if (!actor) {
    throw new Error('Either actor or service is required to build a backlog snapshot.');
  }

  if (!located.backlogDir && !options.service) {
    return {
      status: located.errorMessage ? 'error' : 'not-initialized',
      projectKey: null,
      backlogDir: null,
      mainWorktreeDir: null,
      source: located.source,
      language: 'en',
      errorMessage: located.errorMessage,
      actor,
      config: null,
      tickets: [],
      checkIssuesCount: 0,
      updatedAt: new Date().toISOString(),
    };
  }

  try {
    const { config, rawTickets, rawEpics, checkIssuesCount } = await loadBacklogData(
      located.backlogDir,
      options.service,
    );

    const resolveRepoUrl = options.enricher?.resolveGithubRepoUrl ?? resolveGithubRepoUrl;
    const githubRepoUrl = await resolveRepoUrl(config, located.mainWorktreeDir);

    const ticketsById = new Map<TicketId, TicketFrontmatter>(
      rawTickets.map((t) => [t.frontmatter.id, t.frontmatter]),
    );

    const prNumbers: number[] = [];

    const cards: TicketCardDto[] = rawTickets.map((entry) => {
      const fm = entry.frontmatter;
      if (fm.pr) {
        prNumbers.push(fm.pr);
      }
      const dor = evaluateDefinitionOfReady(fm, entry.sections.spec, config, ticketsById);
      const allowedTransitions = applyDorToTransitions(
        getAllowedTransitions(fm, actor, ticketsById),
        dor,
      );
      const { depsInfo, pendingCount } = computePendingDeps(fm, ticketsById);
      const liveAgent = options.enricher?.resolveLiveAgent?.(fm) ?? null;
      const prStatus = fm.pr ? (options.enricher?.resolvePrStatus?.(fm.pr) ?? null) : null;
      const links = options.enricher?.resolveLinks
        ? options.enricher.resolveLinks(fm, liveAgent, prStatus, githubRepoUrl)
        : buildDefaultLinks(fm, githubRepoUrl, prStatus?.url ?? null);

      return {
        frontmatter: fm,
        body: entry.body,
        sections: entry.sections,
        allowedTransitions,
        depsInfo,
        pendingDepsCount: pendingCount,
        liveAgent,
        prStatus,
        links,
        permissions: {
          edit: canActorPerformAction('edit', actor, fm).allowed,
          comment: canActorPerformAction('log', actor, fm).allowed,
          approve: canActorPerformAction('approve', actor, fm).allowed,
          reject: canActorPerformAction('reject', actor, fm).allowed,
        },
        dor,
      };
    });

    options.enricher?.onLoaded?.({
      prNumbers,
      mainWorktreeDir: located.mainWorktreeDir,
    });

    return {
      status: 'ready',
      projectKey: located.backlogDir ? canonicalProjectKey(located.backlogDir) : null,
      backlogDir: located.backlogDir,
      mainWorktreeDir: located.mainWorktreeDir,
      source: located.source,
      language: resolveStatusLanguage(config.project.language),
      actor,
      config,
      epics: rawEpics.map((e) => ({
        id: e.frontmatter.id,
        title: e.frontmatter.title,
        status: e.frontmatter.status,
      })),
      tickets: cards,
      checkIssuesCount,
      wip: summarizeWip(
        rawTickets.map((t) => t.frontmatter),
        config,
      ),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: 'error',
      projectKey: located.backlogDir ? canonicalProjectKey(located.backlogDir) : null,
      backlogDir: located.backlogDir,
      mainWorktreeDir: located.mainWorktreeDir,
      source: located.source,
      language: 'en',
      errorMessage: message,
      actor,
      config: null,
      tickets: [],
      checkIssuesCount: 0,
      updatedAt: new Date().toISOString(),
    };
  }
}
