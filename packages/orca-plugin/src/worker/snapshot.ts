import {
  canActorPerformAction,
  getAllowedTransitions,
  readAllEpics,
  readAllTickets,
  readBacklogConfig,
  runBacklogCheck,
  type TicketFrontmatter,
  type TicketId,
} from '../../vendor/backlog-core.mjs';
import {
  resolveTicketLinks,
  resolveTicketLiveAgent,
  type TrackedAgentRecord,
} from '../domain/agent-status.ts';
import { computePendingDeps } from '../domain/board-logic.ts';
import type { BacklogSnapshot, TicketCardDto } from '../protocol.ts';
import type { OrcaWorkerApi, WorkspaceListItem } from '../types/orca-api.ts';
import { TITULAR_ACTOR } from './identity.ts';
import type { ResolvedBacklogLocation } from './location.ts';
import { resolveGithubRepoUrl, type PrStatusCache } from './pr-cache.ts';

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
      errorMessage: located.errorMessage,
      actor: TITULAR_ACTOR,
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
      const allowedTransitions = getAllowedTransitions(fm, TITULAR_ACTOR, ticketsById);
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
          edit: canActorPerformAction('edit', TITULAR_ACTOR, fm).allowed,
          comment: canActorPerformAction('log', TITULAR_ACTOR, fm).allowed,
          approve: canActorPerformAction('approve', TITULAR_ACTOR, fm).allowed,
          reject: canActorPerformAction('reject', TITULAR_ACTOR, fm).allowed,
        },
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
      actor: TITULAR_ACTOR,
      config,
      epics: rawEpics.map((e) => ({
        id: e.frontmatter.id,
        title: e.frontmatter.title,
        status: e.frontmatter.status,
      })),
      tickets: cards,
      checkIssuesCount: checkResult.issues.length,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: 'error',
      backlogDir: located.backlogDir,
      mainWorktreeDir: located.mainWorktreeDir,
      source: located.source,
      errorMessage: message,
      actor: TITULAR_ACTOR,
      config: null,
      tickets: [],
      checkIssuesCount: 0,
      updatedAt: new Date().toISOString(),
    };
  }
}
