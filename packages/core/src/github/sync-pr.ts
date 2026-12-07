import { createSystemActorContext, type BacklogService } from '../core/service.ts';
import type { BacklogConfig, Ticket, TicketId } from '../domain/types.ts';
import { formatPhaseName } from './mapping.ts';
import type { GitHubIssue, GitHubMilestone, GitHubPort } from './port.ts';
import type { SyncTicketAction } from './sync-types.ts';

export function indexMilestonesByPhase(
  config: BacklogConfig,
  milestones: readonly GitHubMilestone[],
): Map<number, number> {
  const byTitle = new Map(milestones.map((m) => [m.title, m.number]));
  const result = new Map<number, number>();
  for (const phase of config.phases) {
    const num = byTitle.get(formatPhaseName(phase));
    if (num !== undefined) {
      result.set(phase.id, num);
    }
  }
  return result;
}

/**
 * Regex del título de un issue sincronizado: `[<PREFIJO>-NNNN] …`, con el prefijo del backlog.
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
  const systemService = service.asActor(
    createSystemActorContext('Sincronización automática de PR fusionado'),
  );
  const updatedTickets: Ticket[] = [];

  for (const ticket of tickets) {
    const fm = ticket.frontmatter;
    if ((fm.status !== 'en-revision' && fm.status !== 'en-curso') || fm.pr === null) {
      updatedTickets.push(ticket);
      continue;
    }

    const pr = await github.getPullRequest(owner, repo, fm.pr);
    if (!pr) {
      warnings.push(
        `${fm.id}: no se encontró el PR #${fm.pr} en ${owner}/${repo} al consultar su estado.`,
      );
      updatedTickets.push(ticket);
      continue;
    }

    if (!pr.merged) {
      updatedTickets.push(ticket);
      continue;
    }

    if (fm.status === 'en-curso') {
      warnings.push(
        `${fm.id}: el PR #${pr.number} ya está fusionado en GitHub, pero el ticket sigue en "en-curso" (pásalo a "en-revision" para que la siguiente sincronización lo cierre como "hecho").`,
      );
      updatedTickets.push(ticket);
      continue;
    }

    transitionedToDone.push(fm.id);
    actions.push({
      ticketId: fm.id,
      kind: 'transition-hecho',
      summary: `PR #${pr.number} fusionado → hecho (actor sistema)`,
    });

    if (dryRun) {
      updatedTickets.push({
        frontmatter: { ...fm, status: 'hecho' },
        body: ticket.body,
      });
    } else {
      const moved = await systemService.move(fm.id, 'hecho');
      updatedTickets.push(moved.ticket);
    }
  }

  return updatedTickets;
}
