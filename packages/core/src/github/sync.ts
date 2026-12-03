import { BacklogError } from '../domain/errors.ts';
import type { BacklogConfig, Ticket, TicketGithubRef, TicketId } from '../domain/types.ts';
import { createSystemActorContext, type BacklogService } from '../core/service.ts';
import type { TicketGithubRefUpdate } from '../core/service-types.ts';
import {
  buildDesiredIssueSnapshot,
  computeIssueDiff,
  computeProjectItemFieldUpdates,
  formatPhaseName,
  GITHUB_PROJECT_TITLE,
} from './mapping.ts';
import type {
  GitHubIssue,
  GitHubMilestone,
  GitHubPort,
  GitHubProjectDetails,
  GitHubProjectItem,
} from './port.ts';
import {
  resolveGitHubTarget,
  type SyncOptions,
  type SyncResult,
  type SyncTicketAction,
} from './sync-types.ts';

export { runGithubSyncInit } from './sync-init.ts';
export type {
  SyncActionKind,
  SyncInitResult,
  SyncOptions,
  SyncResult,
  SyncTicketAction,
} from './sync-types.ts';

const TICKET_TITLE_PREFIX_REGEX = /^\[(FIV-\d{4,})\]\s/;

function indexMilestonesByPhase(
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

function indexIssuesByTicketId(issues: readonly GitHubIssue[]): Map<TicketId, GitHubIssue> {
  const byTicketId = new Map<TicketId, GitHubIssue>();
  for (const issue of issues) {
    const match = TICKET_TITLE_PREFIX_REGEX.exec(issue.title);
    if (match?.[1]) {
      const id = match[1] as TicketId;
      if (!byTicketId.has(id)) {
        byTicketId.set(id, issue);
      }
    }
  }
  return byTicketId;
}

async function syncPullRequestsToBacklog(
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

/**
 * Ejecuta la sincronización acotada entre el backlog local y GitHub Projects.
 */
export async function runGithubSync(
  service: BacklogService,
  github: GitHubPort,
  options: SyncOptions = {},
): Promise<SyncResult> {
  const dryRun = Boolean(options.dryRun);
  const config = await service.getConfig();
  const { owner, repo } = await resolveGitHubTarget(service, config, options.owner, options.repo);

  const warnings: string[] = [];
  let projectDetails: GitHubProjectDetails | null = null;

  if (config.github.projectId) {
    projectDetails = await github.getProjectDetails(config.github.projectId);
  } else if (dryRun) {
    const found = await github.findUserProjectByTitle(owner, GITHUB_PROJECT_TITLE);
    if (found) {
      projectDetails = await github.getProjectDetails(found.id);
    } else {
      warnings.push(
        `El Project v2 "${GITHUB_PROJECT_TITLE}" aún no está inicializado en backlog.yaml ni en GitHub (ejecuta "pnpm backlog sync --init" antes de sincronizar en real).`,
      );
    }
  } else {
    throw new BacklogError(
      'NOT_INITIALIZED',
      'Falta inicializar la sección github de backlog.yaml. Ejecuta "pnpm backlog sync --init" primero.',
    );
  }

  const actions: SyncTicketAction[] = [];
  const skippedProposals: TicketId[] = [];
  const transitionedToDone: TicketId[] = [];
  const createdIssues: TicketId[] = [];
  const updatedIssues: TicketId[] = [];
  const closedIssues: TicketId[] = [];
  const reopenedIssues: TicketId[] = [];
  const addedProjectItems: TicketId[] = [];
  const updatedProjectItems: TicketId[] = [];
  const savedTicketRefs: TicketId[] = [];

  const initialTickets = await service.listTicketsFull();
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
  const issuesByNumber = new Map(existingIssues.map((issue) => [issue.number, issue]));
  const issuesByTicketId = indexIssuesByTicketId(existingIssues);

  const fieldsByName = new Map((projectDetails?.fields ?? []).map((f) => [f.name, f]));
  const itemsById = new Map((projectDetails?.items ?? []).map((item) => [item.id, item]));
  const itemsByIssueNumber = new Map<number, GitHubProjectItem>();
  for (const item of projectDetails?.items ?? []) {
    if (item.issueNumber !== null) {
      itemsByIssueNumber.set(item.issueNumber, item);
    }
  }

  const pendingRefUpdates: TicketGithubRefUpdate[] = [];
  let unchangedCount = 0;

  for (const ticket of tickets) {
    const fm = ticket.frontmatter;
    if (fm.status === 'propuesta') {
      skippedProposals.push(fm.id);
      continue;
    }

    const desired = buildDesiredIssueSnapshot(ticket, owner, repo, milestoneByPhase);
    let existingIssue: GitHubIssue | undefined =
      (fm.github ? issuesByNumber.get(fm.github.issue) : undefined) ?? issuesByTicketId.get(fm.id);
    let ticketHadChange = transitionedToDone.includes(fm.id);

    if (!existingIssue) {
      ticketHadChange = true;
      createdIssues.push(fm.id);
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
          closedIssues.push(fm.id);
        }
        existingIssue = created;
      } else if (desired.state === 'closed') {
        closedIssues.push(fm.id);
      }

      actions.push({
        ticketId: fm.id,
        kind: 'create-issue',
        summary:
          desired.state === 'closed'
            ? `Crear issue "${desired.title}" y cerrarlo (${desired.stateReason ?? 'closed'})`
            : `Crear issue "${desired.title}"`,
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
          closedIssues.push(fm.id);
          actions.push({
            ticketId: fm.id,
            kind: 'close-issue',
            issueNumber,
            summary: `Cerrar issue #${issueNumber} (${diff.stateReason ?? 'completed'})`,
          });
        } else if (diff.state === 'open') {
          reopenedIssues.push(fm.id);
          actions.push({
            ticketId: fm.id,
            kind: 'reopen-issue',
            issueNumber,
            summary: `Reabrir issue #${issueNumber}`,
          });
        }

        if (hasMetadataDiff) {
          updatedIssues.push(fm.id);
          const changedParts = [
            diff.title !== undefined ? 'título' : null,
            diff.body !== undefined ? 'cuerpo' : null,
            diff.labels !== undefined ? 'etiquetas' : null,
            diff.milestoneNumber !== undefined ? 'milestone' : null,
          ].filter((x): x is string => x !== null);
          actions.push({
            ticketId: fm.id,
            kind: 'update-issue',
            issueNumber,
            summary: `Actualizar issue #${issueNumber} (${changedParts.join(', ')})`,
          });
        }
      }
    }

    let itemId: string | null = fm.github?.item ?? null;
    if (projectDetails) {
      const existingItem =
        (fm.github?.item ? itemsById.get(fm.github.item) : undefined) ??
        (existingIssue ? itemsByIssueNumber.get(existingIssue.number) : undefined);

      if (existingItem) {
        itemId = existingItem.id;
      } else {
        ticketHadChange = true;
        addedProjectItems.push(fm.id);
        if (!dryRun && existingIssue) {
          itemId = await github.addIssueToProject(projectDetails.id, existingIssue.nodeId);
        }
        actions.push({
          ticketId: fm.id,
          kind: 'add-project-item',
          summary: 'Añadir issue al Project v2',
          ...(existingIssue ? { issueNumber: existingIssue.number } : {}),
          ...(itemId ? { itemId } : {}),
        });
      }

      const fieldUpdates = computeProjectItemFieldUpdates(
        fm,
        config,
        fieldsByName,
        existingItem ?? null,
      );
      if (fieldUpdates.length > 0) {
        ticketHadChange = true;
        updatedProjectItems.push(fm.id);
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
        actions.push({
          ticketId: fm.id,
          kind: 'update-project-fields',
          summary: `Actualizar campos del Project (${fieldUpdates.map((u) => `${u.fieldName}=${u.displayValue}`).join(', ')})`,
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
          pendingRefUpdates.push({ id: fm.id, github: desiredRef });
        } else if (dryRun) {
          savedTicketRefs.push(fm.id);
          actions.push({
            ticketId: fm.id,
            kind: 'save-github-ref',
            ...(desiredRef ? { issueNumber: desiredRef.issue } : {}),
            summary: desiredRef
              ? `Guardar github: { issue: ${desiredRef.issue}, item: ${desiredRef.item ?? 'pendiente'} }`
              : 'Guardar github: { issue, item } tras crear el issue',
          });
        }
      }
    } else if (dryRun) {
      addedProjectItems.push(fm.id);
      updatedProjectItems.push(fm.id);
      savedTicketRefs.push(fm.id);
      actions.push({
        ticketId: fm.id,
        kind: 'add-project-item',
        summary: 'Añadir al Project v2 y rellenar campos (tras sync --init)',
      });
    }

    if (!ticketHadChange) {
      unchangedCount += 1;
    }
  }

  let commitSha: string | null = null;
  if (!dryRun && pendingRefUpdates.length > 0) {
    const saved = await service
      .asActor(createSystemActorContext('Guardar referencias de GitHub en tickets'))
      .saveTicketGithubRefs(pendingRefUpdates);
    savedTicketRefs.push(...saved.updatedIds);
    commitSha = saved.commitSha;
    for (const upd of pendingRefUpdates) {
      if (saved.updatedIds.includes(upd.id)) {
        actions.push({
          ticketId: upd.id,
          kind: 'save-github-ref',
          issueNumber: upd.github.issue,
          ...(upd.github.item ? { itemId: upd.github.item } : {}),
          summary: `Guardar github: { issue: ${upd.github.issue}, item: ${upd.github.item ?? 'null'} }`,
        });
      }
    }
  }

  return {
    dryRun,
    owner,
    repo,
    projectInitialized: projectDetails !== null,
    projectId: projectDetails?.id ?? config.github.projectId,
    projectNumber: projectDetails?.number ?? config.github.projectNumber,
    skippedProposals,
    transitionedToDone,
    createdIssues,
    updatedIssues,
    closedIssues,
    reopenedIssues,
    addedProjectItems,
    updatedProjectItems,
    savedTicketRefs,
    actions,
    warnings,
    unchangedCount,
    commitSha,
  };
}
