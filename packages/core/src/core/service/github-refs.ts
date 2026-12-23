import type {
  ActorContext,
  BacklogConfig,
  Epic,
  EpicGithubRef,
  EpicId,
  Ticket,
  TicketId,
} from '../../domain/index.ts';
import {
  LOOMWORK_CONFIG_FILE,
  epicRelativePath,
  readBacklogConfig,
  readEpic,
  readTicket,
  ticketRelativePath,
  writeBacklogConfig,
  writeEpic,
  writeTicket,
} from '../../infra/index.ts';
import type {
  CommitAndPushFn,
  SaveGithubConfigResult,
  SaveTicketGithubRefsResult,
  TicketGithubRefUpdate,
} from '../shared/index.ts';

/**
 * Builds the `system` actor context for automatic transitions and sync commits.
 */
export function createSystemActorContext(
  reason = 'Automatic sync with GitHub Projects',
): ActorContext {
  return {
    role: 'system',
    tier: null,
    actor: 'system',
    ownedTicketId: null,
    rule: 'system',
    worktree: null,
    sessionId: null,
    dispatchId: null,
    terminalHandle: null,
    orcaAgent: null,
    reason,
  };
}

export async function persistGithubConfig(
  backlogDir: string,
  githubConfig: BacklogConfig['github'],
  actor: ActorContext,
  commitAndPush: CommitAndPushFn,
): Promise<SaveGithubConfigResult> {
  const current = await readBacklogConfig(backlogDir);
  const next: BacklogConfig = {
    ...current,
    github: {
      owner: githubConfig.owner,
      repo: githubConfig.repo,
      projectNumber: githubConfig.projectNumber,
      projectId: githubConfig.projectId,
      ...(githubConfig.projectTitle === undefined
        ? {}
        : { projectTitle: githubConfig.projectTitle }),
      fieldIds: { ...githubConfig.fieldIds },
    },
  };
  if (JSON.stringify(current.github) === JSON.stringify(next.github)) {
    return {
      config: current,
      commitSha: null,
      pushStarted: false,
      retriedPendingPush: false,
    };
  }
  await writeBacklogConfig(backlogDir, next);
  const gitRes = await commitAndPush(
    backlogDir,
    [LOOMWORK_CONFIG_FILE],
    `configurar espejo GitHub Projects [${actor.actor}]`,
  );
  return { config: next, ...gitRes };
}

export function emptySaveTicketGithubRefsResult(): SaveTicketGithubRefsResult {
  return { updatedIds: [], commitSha: null, pushStarted: false, retriedPendingPush: false };
}

export async function persistTicketGithubRefs(
  backlogDir: string,
  updates: readonly TicketGithubRefUpdate[],
  actor: ActorContext,
  commitAndPush: CommitAndPushFn,
): Promise<SaveTicketGithubRefsResult> {
  const updatedIds: TicketId[] = [];
  const paths: string[] = [];

  for (const update of updates) {
    const ticket = await readTicket(backlogDir, update.id);
    const currentRef = ticket.frontmatter.github;
    if (
      currentRef &&
      currentRef.issue === update.github.issue &&
      currentRef.item === update.github.item
    ) {
      continue;
    }
    const updatedTicket: Ticket = {
      frontmatter: {
        ...ticket.frontmatter,
        github: { issue: update.github.issue, item: update.github.item },
      },
      sections: ticket.sections,
      body: ticket.body,
    };
    await writeTicket(backlogDir, updatedTicket);
    updatedIds.push(update.id);
    paths.push(ticketRelativePath(update.id));
  }

  if (updatedIds.length === 0) {
    return { updatedIds: [], commitSha: null, pushStarted: false, retriedPendingPush: false };
  }

  const firstUpdate = updates.find((u) => u.id === updatedIds[0]);
  const message =
    updatedIds.length === 1 && firstUpdate
      ? `${updatedIds[0]} enlazar GitHub #${firstUpdate.github.issue} [${actor.actor}]`
      : `link ${updatedIds.length} tickets to GitHub [${actor.actor}]`;
  const gitRes = await commitAndPush(backlogDir, paths, message);
  return { updatedIds, ...gitRes };
}

export async function persistEpicGithubRefs(
  backlogDir: string,
  updates: readonly { id: EpicId; github: EpicGithubRef }[],
  actor: ActorContext,
  commitAndPush: CommitAndPushFn,
): Promise<{
  updatedIds: EpicId[];
  commitSha: string | null;
  pushStarted: boolean;
  retriedPendingPush: boolean;
}> {
  const updatedIds: EpicId[] = [];
  const paths: string[] = [];

  for (const update of updates) {
    const epic = await readEpic(backlogDir, update.id);
    if (epic.frontmatter.github?.issue === update.github.issue) {
      continue;
    }
    const updatedEpic: Epic = {
      frontmatter: {
        ...epic.frontmatter,
        github: { issue: update.github.issue },
      },
      body: epic.body,
    };
    await writeEpic(backlogDir, updatedEpic);
    updatedIds.push(update.id);
    paths.push(epicRelativePath(update.id));
  }

  if (updatedIds.length === 0) {
    return { updatedIds: [], commitSha: null, pushStarted: false, retriedPendingPush: false };
  }

  const firstUpdate = updates.find((u) => u.id === updatedIds[0]);
  const message =
    updatedIds.length === 1 && firstUpdate
      ? `${updatedIds[0]} link GitHub #${firstUpdate.github.issue} [${actor.actor}]`
      : `link ${updatedIds.length} epics to GitHub [${actor.actor}]`;
  const gitRes = await commitAndPush(backlogDir, paths, message);
  return { updatedIds, ...gitRes };
}
