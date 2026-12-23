import {
  createSystemActorContext,
  type BacklogService,
  type Epic,
  type EpicGithubRef,
  type EpicId,
  type Ticket,
} from '@loomwork/core';
import { computeIssueDiff } from '../mapping/index.ts';
import type { GitHubIssue, GitHubPort } from '../port/index.ts';
import { buildDesiredEpicIssueSnapshot, indexIssuesByEpicId } from './epic-mapping.ts';

export interface EpicSyncSummary {
  epicIssueByEpicId: Map<EpicId, GitHubIssue>;
  commitSha: string | null;
  hasChanges: boolean;
}

export async function syncEpicIssues(params: {
  service: BacklogService;
  github: GitHubPort;
  owner: string;
  repo: string;
  epics: readonly Epic[];
  existingIssues: readonly GitHubIssue[];
  milestoneByPhase: ReadonlyMap<number, number>;
  dryRun: boolean;
}): Promise<EpicSyncSummary> {
  const { service, github, owner, repo, epics, existingIssues, milestoneByPhase, dryRun } = params;
  const issuesByNumber = new Map(existingIssues.map((i) => [i.number, i]));
  const issuesByEpicId = indexIssuesByEpicId(existingIssues);
  const epicIssueByEpicId = new Map<EpicId, GitHubIssue>();
  const pendingRefUpdates: Array<{ id: EpicId; github: EpicGithubRef }> = [];
  let hasChanges = false;

  for (const epic of epics) {
    const fm = epic.frontmatter;
    const desired = buildDesiredEpicIssueSnapshot(epic, owner, repo, milestoneByPhase);
    let existingIssue: GitHubIssue | undefined =
      (fm.github ? issuesByNumber.get(fm.github.issue) : undefined) ?? issuesByEpicId.get(fm.id);

    if (!existingIssue) {
      hasChanges = true;
      if (!dryRun) {
        let created = await github.createIssue(owner, repo, {
          title: desired.title,
          body: desired.body,
          labels: desired.labels,
          milestoneNumber: desired.milestoneNumber,
        });
        if (desired.state === 'closed') {
          created = await github.updateIssue(owner, repo, created.number, {
            state: 'closed',
            stateReason: desired.stateReason,
          });
        }
        existingIssue = created;
      }
    } else {
      const diff = computeIssueDiff(existingIssue, desired);
      if (diff) {
        hasChanges = true;
        if (!dryRun) {
          existingIssue = await github.updateIssue(owner, repo, existingIssue.number, diff);
        }
      }
    }

    if (existingIssue) {
      epicIssueByEpicId.set(fm.id, existingIssue);
      if (fm.github?.issue !== existingIssue.number) {
        hasChanges = true;
        if (!dryRun) {
          pendingRefUpdates.push({ id: fm.id, github: { issue: existingIssue.number } });
        }
      }
    }
  }

  let commitSha: string | null = null;
  if (!dryRun && pendingRefUpdates.length > 0) {
    const saved = await service
      .asActor(createSystemActorContext('Save GitHub references in epics'))
      .saveEpicGithubRefs(pendingRefUpdates);
    commitSha = saved.commitSha;
  }

  return { epicIssueByEpicId, commitSha, hasChanges };
}

export async function reconcileTicketSubIssues(params: {
  github: GitHubPort;
  owner: string;
  repo: string;
  tickets: readonly Ticket[];
  ticketIssuesByNumber: ReadonlyMap<string, GitHubIssue>;
  epicIssueByEpicId: ReadonlyMap<EpicId, GitHubIssue>;
  dryRun: boolean;
}): Promise<boolean> {
  const { github, owner, repo, tickets, ticketIssuesByNumber, epicIssueByEpicId, dryRun } = params;
  if (epicIssueByEpicId.size === 0) {
    return false;
  }

  const currentParentByChildNumber = new Map<number, GitHubIssue>();
  for (const epicIssue of epicIssueByEpicId.values()) {
    const children = await github.listSubIssues(owner, repo, epicIssue.number);
    for (const child of children) {
      currentParentByChildNumber.set(child.number, epicIssue);
    }
  }

  let changed = false;
  for (const ticket of tickets) {
    const fm = ticket.frontmatter;
    if (fm.status === 'proposed') {
      continue;
    }
    const ticketIssue = ticketIssuesByNumber.get(fm.id);
    if (!ticketIssue) {
      continue;
    }

    const desiredParent = fm.epic ? epicIssueByEpicId.get(fm.epic) : undefined;
    const currentParent = currentParentByChildNumber.get(ticketIssue.number);

    if (desiredParent && currentParent?.number !== desiredParent.number) {
      changed = true;
      if (!dryRun) {
        await github.addSubIssue(owner, repo, desiredParent.nodeId, ticketIssue.nodeId, {
          replaceParent: true,
        });
      }
    } else if (!desiredParent && currentParent) {
      changed = true;
      if (!dryRun) {
        await github.removeSubIssue(owner, repo, currentParent.nodeId, ticketIssue.nodeId);
      }
    }
  }

  return changed;
}
