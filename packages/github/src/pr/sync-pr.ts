import {
  createSystemActorContext,
  type BacklogConfig,
  type BacklogService,
  type Ticket,
  type TicketId,
} from '@loomwork/core';
import { formatPhaseName } from '../mapping/index.ts';
import type { GitHubIssue, GitHubMilestone, GitHubPort } from '../port/index.ts';
import type { SyncTicketAction } from '../sync/index.ts';

export function indexMilestonesByPhase(
  config: BacklogConfig,
  milestones: readonly GitHubMilestone[],
): Map<number, number> {
  const byTitle = new Map(milestones.map((m) => [m.title, m.number]));
  const result = new Map<number, number>();
  for (const phase of config.phases) {
    const expectedTitle = formatPhaseName(phase, config.project.language);
    const matched =
      byTitle.get(expectedTitle) ??
      milestones.find((m) => new RegExp(`^(?:Fase|Phase)\\s+${phase.id}\\s+·`).test(m.title))
        ?.number;
    if (matched !== undefined) {
      result.set(phase.id, matched);
    }
  }
  return result;
}

/**
 * Regex for the title of a synced issue: `[<PREFIX>-NNNN] …`, using the backlog prefix.
 */
export function ticketTitleRegexFor(prefix: string): RegExp {
  return new RegExp(`^\\[(${prefix}-\\d{4,})\\]`);
}

export function indexIssuesByTicketId(
  issues: readonly GitHubIssue[],
  prefix: string,
): Map<TicketId, GitHubIssue> {
  const titleRegex = ticketTitleRegexFor(prefix);
  const byTicketId = new Map<TicketId, GitHubIssue>();
  const ordered = [...issues].sort((a, b) => a.number - b.number);
  for (const issue of ordered) {
    const match = titleRegex.exec(issue.title);
    if (match?.[1]) {
      const id = match[1] as TicketId;
      if (!byTicketId.has(id)) {
        byTicketId.set(id, issue);
      }
    }
  }
  return byTicketId;
}

export async function syncPullRequestsToBacklog(
  service: BacklogService,
  github: GitHubPort,
  owner: string,
  repo: string,
  tickets: Ticket[],
  dryRun: boolean,
  actions: SyncTicketAction[],
  transitionedToDone: TicketId[],
  warnings: string[],
): Promise<Ticket[]> {
  const systemService = service.asActor(createSystemActorContext('Automatic sync of merged PR'));
  const updatedTickets: Ticket[] = [];

  for (const ticket of tickets) {
    const fm = ticket.frontmatter;
    if ((fm.status !== 'in-review' && fm.status !== 'in-progress') || fm.pr === null) {
      updatedTickets.push(ticket);
      continue;
    }

    const pr = await github.getPullRequest(owner, repo, fm.pr);
    if (!pr) {
      warnings.push(
        `${fm.id}: PR #${fm.pr} was not found in ${owner}/${repo} when checking its status.`,
      );
      updatedTickets.push(ticket);
      continue;
    }

    if (!pr.merged) {
      updatedTickets.push(ticket);
      continue;
    }

    if (fm.status === 'in-progress') {
      warnings.push(
        `${fm.id}: PR #${pr.number} is already merged on GitHub, but the ticket is still in "in-progress" (move it to "in-review" so the next sync closes it as "done").`,
      );
      updatedTickets.push(ticket);
      continue;
    }

    transitionedToDone.push(fm.id);
    actions.push({
      ticketId: fm.id,
      kind: 'transition-done',
      summary: `PR #${pr.number} merged → done (system actor)`,
    });

    if (dryRun) {
      updatedTickets.push({
        frontmatter: { ...fm, status: 'done' },
        sections: ticket.sections,
        body: ticket.body,
      });
    } else {
      const moved = await systemService.move(fm.id, 'done');
      updatedTickets.push(moved.ticket);
    }
  }

  return updatedTickets;
}
