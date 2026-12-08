import {
  canActorPerformAction,
  evaluateDefinitionOfReady,
  getAllowedTransitions,
  readAllEpics,
  readAllTickets,
  readBacklogConfig,
  resolveStatusLanguage,
  runBacklogCheck,
  summarizeWip,
  type AllowedTransitionOption,
  type DorReport,
  type TicketFrontmatter,
  type TicketId,
} from '../../vendor/backlog-core.mjs';
import {
  resolveTicketLinks,
  resolveTicketLiveAgent,
  type TrackedAgentRecord,
} from '../domain/agent-status.ts';
import type { BacklogSnapshot, PendingDepInfo, TicketCardDto } from '@loomwork/board-ui';
import type { OrcaWorkerApi, WorkspaceListItem } from '../types/orca-api.ts';
import { OWNER_ACTOR } from './identity.ts';
import type { ResolvedBacklogLocation } from './location.ts';
import { resolveGithubRepoUrl, type PrStatusCache } from './pr-cache.ts';

// Local helper so the worker has no runtime import outside vendor/ (bundled in LW-0012).
function computePendingDeps(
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
 * Ready: the panel disables that column, with the unmet rules as the reason.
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

export async function createBacklogSnapshot(options: {
  orca: OrcaWorkerApi;
  located: ResolvedBacklogLocation;
  agentRecords: readonly TrackedAgentRecord[];
  workspaces: readonly WorkspaceListItem[];
  prCache: PrStatusCache;
  onGithubUrlResolved: (url: string | null) => void;
}): Promise<BacklogSnapshot> {
  const { orca, located, agentRecords, workspaces, prCache, onGithubUrlResolved } = options;

  if (!located.backlogDir) {
    return {
      status: located.errorMessage ? 'error' : 'not-initialized',
      backlogDir: null,
      mainWorktreeDir: null,
      source: located.source,
      language: 'en',
      errorMessage: located.errorMessage,
      actor: OWNER_ACTOR,
      config: null,
      tickets: [],
      checkIssuesCount: 0,
      updatedAt: new Date().toISOString(),
    };
  }

  try {
    const [config, rawTickets, rawEpics, checkResult] = await Promise.all([
      readBacklogConfig(located.backlogDir),
      readAllTickets(located.backlogDir),
      readAllEpics(located.backlogDir),
      runBacklogCheck(located.backlogDir).catch(() => ({ ok: true, issues: [] })),
    ]);

    const githubRepoUrl = await resolveGithubRepoUrl(config, located.mainWorktreeDir);
    onGithubUrlResolved(githubRepoUrl);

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
        getAllowedTransitions(fm, OWNER_ACTOR, ticketsById),
        dor,
      );
      const { depsInfo, pendingCount } = computePendingDeps(fm, ticketsById);
      const liveAgent = resolveTicketLiveAgent(fm, agentRecords, workspaces);
      const prStatus = fm.pr ? prCache.getCached(fm.pr) : null;
      const links = resolveTicketLinks(
        fm,
        liveAgent,
        workspaces,
        githubRepoUrl,
        prStatus?.url ?? null,
      );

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
          edit: canActorPerformAction('edit', OWNER_ACTOR, fm).allowed,
          comment: canActorPerformAction('log', OWNER_ACTOR, fm).allowed,
          approve: canActorPerformAction('approve', OWNER_ACTOR, fm).allowed,
          reject: canActorPerformAction('reject', OWNER_ACTOR, fm).allowed,
        },
        dor,
      };
    });

    prCache.scheduleRefresh(prNumbers, located.mainWorktreeDir, orca.storage, (updates) => {
      orca.panels.post('backlog.prUpdated', { prStates: updates });
    });

    return {
      status: 'ready',
      backlogDir: located.backlogDir,
      mainWorktreeDir: located.mainWorktreeDir,
      source: located.source,
      language: resolveStatusLanguage(config.project.language),
      actor: OWNER_ACTOR,
      config,
      epics: rawEpics.map((e) => ({
        id: e.frontmatter.id,
        title: e.frontmatter.title,
        status: e.frontmatter.status,
      })),
      tickets: cards,
      checkIssuesCount: checkResult.issues.length,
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
      backlogDir: located.backlogDir,
      mainWorktreeDir: located.mainWorktreeDir,
      source: located.source,
      language: 'en',
      errorMessage: message,
      actor: OWNER_ACTOR,
      config: null,
      tickets: [],
      checkIssuesCount: 0,
      updatedAt: new Date().toISOString(),
    };
  }
}
