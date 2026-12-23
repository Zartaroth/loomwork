import type {
  BacklogConfig,
  Epic,
  EpicId,
  Ticket,
  TicketGithubRef,
  TicketGithubRefUpdate,
  TicketId,
} from '@loomwork/core';
import {
  buildDesiredIssueSnapshot,
  computeIssueDiff,
  computeProjectItemFieldUpdates,
} from '../mapping/index.ts';
import type {
  GitHubIssue,
  GitHubPort,
  GitHubProjectDetails,
  GitHubProjectField,
  GitHubProjectItem,
} from '../port/index.ts';
import type { SyncTicketAction } from './sync-types.ts';

export interface SyncTicketDeps {
  github: GitHubPort;
  owner: string;
  repo: string;
  config: BacklogConfig;
  dryRun: boolean;
  projectDetails: GitHubProjectDetails | null;
  fieldsByName: ReadonlyMap<string, GitHubProjectField>;
  itemsById: ReadonlyMap<string, GitHubProjectItem>;
  itemsByIssueNumber: ReadonlyMap<number, GitHubProjectItem>;
  issuesByNumber: ReadonlyMap<number, GitHubIssue>;
  issuesByTicketId: ReadonlyMap<TicketId, GitHubIssue>;
  milestoneByPhase: ReadonlyMap<number, number>;
  epicsById: ReadonlyMap<EpicId, Epic>;
  transitionedToDone: readonly TicketId[];
}

export interface SyncTicketCounters {
  createdIssues: TicketId[];
  updatedIssues: TicketId[];
  closedIssues: TicketId[];
  reopenedIssues: TicketId[];
  addedProjectItems: TicketId[];
  updatedProjectItems: TicketId[];
  savedTicketRefs: TicketId[];
  actions: SyncTicketAction[];
  pendingRefUpdates: TicketGithubRefUpdate[];
  unchangedCount: number;
}

export async function syncSingleTicket(
  ticket: Ticket,
  deps: SyncTicketDeps,
  counters: SyncTicketCounters,
): Promise<GitHubIssue | undefined> {
  const fm = ticket.frontmatter;
  const { github, owner, repo, dryRun, projectDetails } = deps;
  const desired = buildDesiredIssueSnapshot(ticket, owner, repo, deps.milestoneByPhase);

  let existingIssue: GitHubIssue | undefined =
    (fm.github ? deps.issuesByNumber.get(fm.github.issue) : undefined) ??
    deps.issuesByTicketId.get(fm.id);
  let ticketHadChange = deps.transitionedToDone.includes(fm.id);

  if (!existingIssue) {
    ticketHadChange = true;
    counters.createdIssues.push(fm.id);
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
        counters.closedIssues.push(fm.id);
      }
      existingIssue = created;
    } else if (desired.state === 'closed') {
      counters.closedIssues.push(fm.id);
    }

    counters.actions.push({
      ticketId: fm.id,
      kind: 'create-issue',
      summary:
        desired.state === 'closed'
          ? `Create issue "${desired.title}" and close it (${desired.stateReason ?? 'closed'})`
          : `Create issue "${desired.title}"`,
      ...(existingIssue ? { issueNumber: existingIssue.number } : {}),
    });
  } else {
    const diff = computeIssueDiff(existingIssue, desired);
    if (diff) {
      ticketHadChange = true;
      const issueNumber = existingIssue.number;
      const hasMetadataDiff =
        diff.title !== undefined ||
        diff.body !== undefined ||
        diff.labels !== undefined ||
        diff.milestoneNumber !== undefined;

      if (!dryRun) {
        existingIssue = await github.updateIssue(owner, repo, issueNumber, diff);
      }

      if (diff.state === 'closed') {
        counters.closedIssues.push(fm.id);
        counters.actions.push({
          ticketId: fm.id,
          kind: 'close-issue',
          issueNumber,
          summary: `Close issue #${issueNumber} (${diff.stateReason ?? 'completed'})`,
        });
      } else if (diff.state === 'open') {
        counters.reopenedIssues.push(fm.id);
        counters.actions.push({
          ticketId: fm.id,
          kind: 'reopen-issue',
          issueNumber,
          summary: `Reopen issue #${issueNumber}`,
        });
      }

      if (hasMetadataDiff) {
        counters.updatedIssues.push(fm.id);
        const changedParts = [
          diff.title !== undefined ? 'title' : null,
          diff.body !== undefined ? 'body' : null,
          diff.labels !== undefined ? 'labels' : null,
          diff.milestoneNumber !== undefined ? 'milestone' : null,
        ].filter((x): x is string => x !== null);
        counters.actions.push({
          ticketId: fm.id,
          kind: 'update-issue',
          issueNumber,
          summary: `Update issue #${issueNumber} (${changedParts.join(', ')})`,
        });
      }
    }
  }

  let itemId: string | null = fm.github?.item ?? null;
  if (projectDetails) {
    const existingItem =
      (fm.github?.item ? deps.itemsById.get(fm.github.item) : undefined) ??
      (existingIssue ? deps.itemsByIssueNumber.get(existingIssue.number) : undefined);

    if (existingItem) {
      itemId = existingItem.id;
    } else {
      ticketHadChange = true;
      counters.addedProjectItems.push(fm.id);
      if (!dryRun && existingIssue) {
        itemId = await github.addIssueToProject(projectDetails.id, existingIssue.nodeId);
      }
      counters.actions.push({
        ticketId: fm.id,
        kind: 'add-project-item',
        summary: 'Add issue to the Project v2',
        ...(existingIssue ? { issueNumber: existingIssue.number } : {}),
        ...(itemId ? { itemId } : {}),
      });
    }

    const fieldUpdates = computeProjectItemFieldUpdates(
      fm,
      deps.config,
      deps.fieldsByName,
      existingItem ?? null,
      deps.epicsById,
    );
    if (fieldUpdates.length > 0) {
      ticketHadChange = true;
      counters.updatedProjectItems.push(fm.id);
      if (!dryRun && itemId) {
        for (const fu of fieldUpdates) {
          await github.updateProjectItemFieldValue({
            projectId: projectDetails.id,
            itemId,
            fieldId: fu.fieldId,
            value: fu.value,
          });
        }
      }
      counters.actions.push({
        ticketId: fm.id,
        kind: 'update-project-fields',
        summary: `Update Project fields (${fieldUpdates.map((u) => `${u.fieldName}=${u.displayValue}`).join(', ')})`,
        ...(existingIssue ? { issueNumber: existingIssue.number } : {}),
        ...(itemId ? { itemId } : {}),
      });
    }

    const desiredRef: TicketGithubRef | null = existingIssue
      ? { issue: existingIssue.number, item: itemId }
      : null;
    const needsRefSave =
      desiredRef !== null
        ? !fm.github || fm.github.issue !== desiredRef.issue || fm.github.item !== desiredRef.item
        : dryRun && !fm.github;

    if (needsRefSave) {
      ticketHadChange = true;
      if (!dryRun && desiredRef) {
        counters.pendingRefUpdates.push({ id: fm.id, github: desiredRef });
      } else if (dryRun) {
        counters.savedTicketRefs.push(fm.id);
        counters.actions.push({
          ticketId: fm.id,
          kind: 'save-github-ref',
          ...(desiredRef ? { issueNumber: desiredRef.issue } : {}),
          summary: desiredRef
            ? `Save github: { issue: ${desiredRef.issue}, item: ${desiredRef.item ?? 'pending'} }`
            : 'Save github: { issue, item } after creating the issue',
        });
      }
    }
  } else if (dryRun) {
    counters.addedProjectItems.push(fm.id);
    counters.updatedProjectItems.push(fm.id);
    counters.savedTicketRefs.push(fm.id);
    counters.actions.push({
      ticketId: fm.id,
      kind: 'add-project-item',
      summary: 'Add to the Project v2 and fill in fields (after sync --init)',
    });
  }

  if (!ticketHadChange) {
    counters.unchangedCount += 1;
  }

  return existingIssue;
}
