import {
  BacklogError,
  assertBacklogInitialized,
  createSystemActorContext,
  withSyncLockOrCoalesce,
  type BacklogConfig,
  type BacklogService,
  type Epic,
  type TicketId,
} from '@loomwork/core';
import { reconcileTicketSubIssues, syncEpicIssues } from '../epics/index.ts';
import { ensureProjectFields } from '../init/index.ts';
import {
  buildExpectedProjectFieldSpecs,
  resolveGitHubTarget,
  resolveGithubProjectTitle,
} from '../mapping/index.ts';
import type {
  GitHubIssue,
  GitHubPort,
  GitHubProjectDetails,
  GitHubProjectItem,
} from '../port/index.ts';
import {
  indexIssuesByTicketId,
  indexMilestonesByPhase,
  syncPullRequestsToBacklog,
} from '../pr/index.ts';
import { syncSingleTicket, type SyncTicketCounters } from './sync-ticket.ts';
import {
  createCoalescedSyncResult,
  mergeSyncPassResults,
  type SyncOptions,
  type SyncResult,
  type SyncTicketAction,
} from './sync-types.ts';

export { runGithubSyncInit } from '../init/index.ts';

async function syncEpicProjectFieldOptions(
  github: GitHubPort,
  projectDetails: GitHubProjectDetails | null,
  config: BacklogConfig,
  epics: readonly Epic[],
  dryRun: boolean,
): Promise<GitHubProjectDetails | null> {
  if (!projectDetails || epics.length === 0) {
    return projectDetails;
  }
  const epicSpec = buildExpectedProjectFieldSpecs(config, epics).find((s) => s.key === 'epic');
  if (!epicSpec) {
    return projectDetails;
  }
  const { updatedFields, createdFields } = await ensureProjectFields({
    github,
    projectId: projectDetails.id,
    existingFields: projectDetails.fields,
    specs: [epicSpec],
    config,
    dryRun,
  });
  if (!dryRun && (updatedFields.length > 0 || createdFields.length > 0)) {
    return github.getProjectDetails(projectDetails.id);
  }
  return projectDetails;
}

async function runSingleSyncPass(
  service: BacklogService,
  github: GitHubPort,
  dryRun: boolean,
  config: BacklogConfig,
  owner: string,
  repo: string,
): Promise<SyncResult> {
  const warnings: string[] = [];
  let projectDetails: GitHubProjectDetails | null = null;

  if (config.github.projectId) {
    projectDetails = await github.getProjectDetails(config.github.projectId);
  } else if (dryRun) {
    const projectTitle = resolveGithubProjectTitle(config);
    const found = await github.findUserProjectByTitle(owner, projectTitle);
    if (found) {
      projectDetails = await github.getProjectDetails(found.id);
    } else {
      warnings.push(
        `The Project v2 "${projectTitle}" is not initialized in loomwork.yaml or on GitHub yet (run "pnpm lw sync --init" before a real sync).`,
      );
    }
  } else {
    throw new BacklogError(
      'NOT_INITIALIZED',
      'The github section of loomwork.yaml must be initialized first. Run "pnpm lw sync --init" first.',
    );
  }

  const actions: SyncTicketAction[] = [];
  const skippedProposals: TicketId[] = [];
  const transitionedToDone: TicketId[] = [];

  const [initialTickets, epics] = await Promise.all([
    service.listTicketsFull(),
    service.listEpicsFull(),
  ]);
  const tickets = await syncPullRequestsToBacklog(
    service,
    github,
    owner,
    repo,
    initialTickets,
    dryRun,
    actions,
    transitionedToDone,
    warnings,
  );

  const [existingIssues, existingMilestones] = await Promise.all([
    github.listIssues(owner, repo),
    github.listMilestones(owner, repo),
  ]);

  const milestoneByPhase = indexMilestonesByPhase(config, existingMilestones);
  const epicSync = await syncEpicIssues({
    service,
    github,
    owner,
    repo,
    epics,
    existingIssues,
    milestoneByPhase,
    dryRun,
  });

  projectDetails = await syncEpicProjectFieldOptions(github, projectDetails, config, epics, dryRun);

  const issuesByNumber = new Map(existingIssues.map((issue) => [issue.number, issue]));
  const issuesByTicketId = indexIssuesByTicketId(existingIssues, config.project.ticketPrefix);
  const epicsById = new Map(epics.map((e) => [e.frontmatter.id, e]));

  const fieldsByName = new Map((projectDetails?.fields ?? []).map((f) => [f.name, f]));
  const itemsById = new Map((projectDetails?.items ?? []).map((item) => [item.id, item]));
  const itemsByIssueNumber = new Map<number, GitHubProjectItem>();
  for (const item of projectDetails?.items ?? []) {
    if (item.issueNumber !== null) {
      itemsByIssueNumber.set(item.issueNumber, item);
    }
  }

  const counters: SyncTicketCounters = {
    createdIssues: [],
    updatedIssues: [],
    closedIssues: [],
    reopenedIssues: [],
    addedProjectItems: [],
    updatedProjectItems: [],
    savedTicketRefs: [],
    actions,
    pendingRefUpdates: [],
    unchangedCount: 0,
  };

  const ticketIssuesById = new Map<string, GitHubIssue>();
  for (const ticket of tickets) {
    if (ticket.frontmatter.status === 'proposed') {
      skippedProposals.push(ticket.frontmatter.id);
      continue;
    }
    const syncedIssue = await syncSingleTicket(
      ticket,
      {
        github,
        owner,
        repo,
        config,
        dryRun,
        projectDetails,
        fieldsByName,
        itemsById,
        itemsByIssueNumber,
        issuesByNumber,
        issuesByTicketId,
        milestoneByPhase,
        epicsById,
        transitionedToDone,
      },
      counters,
    );
    if (syncedIssue) {
      ticketIssuesById.set(ticket.frontmatter.id, syncedIssue);
    }
  }

  await reconcileTicketSubIssues({
    github,
    owner,
    repo,
    tickets,
    ticketIssuesByNumber: ticketIssuesById,
    epicIssueByEpicId: epicSync.epicIssueByEpicId,
    dryRun,
  });

  let commitSha: string | null = epicSync.commitSha;
  if (!dryRun && counters.pendingRefUpdates.length > 0) {
    const saved = await service
      .asActor(createSystemActorContext('Save GitHub references in tickets'))
      .saveTicketGithubRefs(counters.pendingRefUpdates);
    counters.savedTicketRefs.push(...saved.updatedIds);
    commitSha = saved.commitSha ?? commitSha;
    for (const upd of counters.pendingRefUpdates) {
      if (saved.updatedIds.includes(upd.id)) {
        counters.actions.push({
          ticketId: upd.id,
          kind: 'save-github-ref',
          issueNumber: upd.github.issue,
          ...(upd.github.item ? { itemId: upd.github.item } : {}),
          summary: `Save github: { issue: ${upd.github.issue}, item: ${upd.github.item ?? 'null'} }`,
        });
      }
    }
  }

  return {
    dryRun,
    coalesced: false,
    extraPasses: 0,
    owner,
    repo,
    projectInitialized: projectDetails !== null,
    projectId: projectDetails?.id ?? config.github.projectId,
    projectNumber: projectDetails?.number ?? config.github.projectNumber,
    skippedProposals,
    transitionedToDone,
    createdIssues: counters.createdIssues,
    updatedIssues: counters.updatedIssues,
    closedIssues: counters.closedIssues,
    reopenedIssues: counters.reopenedIssues,
    addedProjectItems: counters.addedProjectItems,
    updatedProjectItems: counters.updatedProjectItems,
    savedTicketRefs: counters.savedTicketRefs,
    actions: counters.actions,
    warnings,
    unchangedCount: counters.unchangedCount,
    commitSha,
  };
}

/**
 * Runs the scoped sync between the local backlog and GitHub Projects.
 * In real mode it acquires `.loomwork/.sync.lock` and coalesces concurrent requests via `.sync-requested`.
 */
export async function runGithubSync(
  service: BacklogService,
  github: GitHubPort,
  options: SyncOptions = {},
): Promise<SyncResult> {
  const dryRun = Boolean(options.dryRun);
  const config = await service.getConfig();

  if (!dryRun && !config.github.projectId) {
    throw new BacklogError(
      'NOT_INITIALIZED',
      'The github section of loomwork.yaml must be initialized first. Run "pnpm lw sync --init" first.',
    );
  }

  const { owner, repo } = await resolveGitHubTarget(service, config, options.owner, options.repo);

  if (dryRun) {
    return runSingleSyncPass(service, github, true, config, owner, repo);
  }

  const locations = await service.resolveLocations();
  assertBacklogInitialized(locations.backlogDir, locations.mainWorktreeDir);

  const passes: SyncResult[] = [];
  const lockRes = await withSyncLockOrCoalesce(
    locations.backlogDir,
    async () => {
      const passConfig = await service.getConfig();
      const passResult = await runSingleSyncPass(service, github, false, passConfig, owner, repo);
      passes.push(passResult);
      return passResult;
    },
    options.syncLockOptions,
  );

  if (lockRes.coalesced) {
    return createCoalescedSyncResult(owner, repo, config);
  }

  return mergeSyncPassResults(passes);
}
