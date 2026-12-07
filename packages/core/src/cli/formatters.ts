import type { BoardSummary } from '../core/board.ts';
import type { CheckResult } from '../core/check.ts';
import type { DorReport } from '../domain/readiness.ts';
import { getTddRedSha, type TicketCriticality } from '../domain/tdd.ts';
import type {
  EpicDetail,
  EpicListEntry,
  EpicMutationResult,
  InitBacklogResult,
  MutationResult,
  VerifyContractResult,
} from '../core/service-types.ts';
import {
  formatRunDuration,
  formatTestRunResult as formatDomainTestRunResult,
  type TestRunResult,
} from '../domain/test-runner.ts';
import { parsePlanTasks } from '../domain/sections.ts';
import {
  TICKET_STATUSES,
  type ActorContext,
  type EpicId,
  type Ticket,
  type TicketFrontmatter,
} from '../domain/types.ts';
import type { SyncInitResult, SyncResult } from '../github/sync.ts';
import type { MigrateSummary } from '../migrations/types.ts';

export function writeStdout(text: string): void {
  process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
}

export function writeStderr(text: string): void {
  process.stderr.write(text.endsWith('\n') ? text : `${text}\n`);
}

export function printJson(payload: unknown): void {
  writeStdout(JSON.stringify(payload, null, 2));
}

export function formatTicketRow(ticket: TicketFrontmatter): string {
  const epic = ticket.epic ? `  ${ticket.epic}` : '';
  const phase = ticket.phase === null ? '-' : `F${ticket.phase}`;
  const areas = ticket.area.length > 0 ? ticket.area.join(',') : '-';
  const pr = ticket.pr !== null ? ` #${ticket.pr}` : '';
  return `${ticket.id}  [${ticket.status}]${epic}  ${phase}  ${ticket.priority}  ${ticket.role}  (${areas})${pr}  ${ticket.title}`;
}

export function formatTicketDetail(
  ticket: Ticket,
  epicSummary?: { id: EpicId; title: string } | null,
  criticality?: TicketCriticality | null,
): string {
  const fm = ticket.frontmatter;
  const epicLabel = fm.epic
    ? `${fm.epic} — ${epicSummary ? epicSummary.title : '(no encontrada)'}`
    : 'ninguna';
  const criticalLine = criticality?.critical
    ? `Crítico: sí (${criticality.source === 'ticket-override' ? 'campo critical: true' : `área crítica: ${criticality.matchedAreas.join(', ')}`})`
    : fm.critical === false && (criticality?.matchedAreas.length ?? 0) > 0
      ? `Crítico: no (critical: false anula ${criticality!.matchedAreas.join(', ')})`
      : null;
  const tddRedLine = fm.tdd
    ? (() => {
        const redSha = getTddRedSha(fm.tdd.red).slice(0, 7);
        const redAuthor =
          typeof fm.tdd.red === 'string'
            ? ''
            : ` por ${fm.tdd.red.by}${fm.tdd.red.dispatch ? ` (${fm.tdd.red.dispatch})` : ''}`;
        const verifyLabel = fm.tdd.verified
          ? `${fm.tdd.verified.ok ? 'ok' : 'flagged'} (${fm.tdd.verified.at})`
          : 'pendiente';
        return `TDD: red ${redSha}${redAuthor} (${fm.tdd.tests.length} test(s)) | verify: ${verifyLabel}`;
      })()
    : null;
  const lines: string[] = [
    `${fm.id}: ${fm.title}`,
    `Estado: ${fm.status} | Tipo: ${fm.type} | Fase: ${fm.phase ?? 'sin fase'} | Tamaño: ${fm.size} | Prioridad: ${fm.priority}`,
    `Épica: ${epicLabel}`,
    `Rol: ${fm.role} | Área: ${fm.area.length > 0 ? fm.area.join(', ') : 'ninguna'}`,
    ...(criticalLine ? [criticalLine] : []),
    `Dependencias: ${fm.deps.length > 0 ? fm.deps.join(', ') : 'ninguna'} | Parent: ${fm.parent ?? 'ninguno'}`,
    `Asignado: ${fm.assignee ? `${fm.assignee.dispatch ?? '-'} (sesión ${fm.assignee.session ?? '-'}${fm.assignee.worktree ? `, worktree ${fm.assignee.worktree}` : ''})` : 'sin asignar'}`,
    `Rama: ${fm.branch ?? '-'} | PR: ${fm.pr ?? '-'}`,
    ...(tddRedLine ? [tddRedLine] : []),
    `Creado: ${fm.created.at} por ${fm.created.by}`,
    '',
    'Historial:',
    ...fm.history.map((h) => {
      const arrow = h.from && h.to ? ` ${h.from} → ${h.to}` : h.to ? ` → ${h.to}` : '';
      const reason = h.reason ? ` (${h.reason})` : '';
      const pr = h.pr ? ` [PR #${h.pr}]` : '';
      return `  - ${h.at} [${h.by}] ${h.action}${arrow}${pr}${reason}`;
    }),
  ];

  lines.push('', '--- Spec ---');
  if (ticket.sections.spec.trim().length > 0) {
    lines.push(ticket.sections.spec.trimEnd());
  }

  const planStats = parsePlanTasks(ticket.sections.plan).stats;
  const planHeader =
    planStats.total > 0 ? `--- Plan (${planStats.done}/${planStats.total}) ---` : '--- Plan ---';
  lines.push('', planHeader);
  if (ticket.sections.plan.trim().length > 0) {
    lines.push(ticket.sections.plan.trimEnd());
  }

  lines.push('', '--- Log ---');
  if (ticket.sections.log.trim().length > 0) {
    lines.push(ticket.sections.log.trimEnd());
  }

  lines.push('', '--- Report ---');
  if (ticket.sections.report.trim().length > 0) {
    lines.push(ticket.sections.report.trimEnd());
  }

  return lines.join('\n');
}

export function formatBoard(summary: BoardSummary): string {
  const header =
    summary.phase === 'all'
      ? `Tablero completo (${summary.total} tickets)`
      : `Tablero · Fase ${summary.phase} (${summary.total} tickets)`;
  const lines = [
    header,
    '='.repeat(header.length),
    `WIP ${summary.wip.active}/${summary.wip.maxActive} (max ${summary.wip.maxActivePerActor} per actor)`,
  ];
  for (const over of summary.wip.over) {
    lines.push(
      `  ! over limit ${over.limit}${over.actorKey ? ` for ${over.actorKey}` : ''}: ${over.active.join(', ')}`,
    );
  }

  for (const col of summary.columns) {
    lines.push(`\n${col.label} (${col.count})`);
    if (col.tickets.length === 0) {
      lines.push('  (vacío)');
    } else {
      for (const ticket of col.tickets) {
        lines.push(`  - ${formatTicketRow(ticket)}`);
      }
    }
  }
  return lines.join('\n');
}

export function formatDorReport(report: DorReport): string {
  const failed = report.rules.filter((r) => !r.ok).length;
  const criticalTag = report.critical ? ' [CRITICAL]' : '';
  const header = report.ready
    ? `${report.ticketId}: meets the Definition of Ready.${criticalTag}`
    : `${report.ticketId}: fails the Definition of Ready (${failed} rule(s)).${criticalTag}`;
  const criticalLines = report.critical
    ? [`  ! critical: ${report.criticalReason ?? 'Critical ticket'} (requires separate tester)`]
    : report.criticalReason
      ? [`  · critical: ${report.criticalReason}`]
      : [];
  return [
    header,
    ...criticalLines,
    ...report.rules.map((r) => `  ${r.ok ? '✓' : '✗'} ${r.id}: ${r.message}`),
  ].join('\n');
}

export function formatCheck(result: CheckResult): string {
  const warningLines =
    result.warnings.length > 0
      ? [
          `Avisos (${result.warnings.length}):`,
          ...result.warnings.map((warning) => `  - [${warning.code}] ${warning.message}`),
        ]
      : [];

  const epicPart = result.epicCount > 0 ? ` y ${result.epicCount} épica(s)` : '';
  if (result.ok) {
    return [
      `OK: ${result.ticketCount} tickets${epicPart} validados sin errores.`,
      ...warningLines,
    ].join('\n');
  }
  const lines = [
    `ERROR: se encontraron ${result.issues.length} problema(s) al validar ${result.ticketCount} ticket(s)${epicPart}:`,
    ...result.issues.map((issue) => `  - [${issue.code}] ${issue.message}`),
    ...warningLines,
  ];
  return lines.join('\n');
}

export function formatWhoami(actor: ActorContext): string {
  return [
    `Actor: ${actor.actor} (rol: ${actor.role}, tier: ${actor.tier ?? 'ninguno'})`,
    `Ticket propio: ${actor.ownedTicketId ?? 'ninguno'}`,
    `Regla: ${actor.rule}`,
    `Worktree: ${actor.worktree ?? 'ninguno'}`,
    `Sesión: ${actor.sessionId ?? 'ninguna'}`,
    `Dispatch: ${actor.dispatchId ?? 'ninguno'}`,
    `Terminal: ${actor.terminalHandle ?? 'ninguna'}`,
    `Motivo: ${actor.reason}`,
  ].join('\n');
}

export function formatInitResult(result: InitBacklogResult): string {
  if (result.alreadyInitialized) {
    return `Backlog ya inicializado en ${result.backlogDir}.`;
  }
  return `Backlog inicializado en ${result.backlogDir} (archivos creados: ${result.createdFiles.join(', ') || 'ninguno'}).`;
}

export function formatMigrateSummary(summary: MigrateSummary): string {
  const prefix = summary.dryRun ? '[DRY-RUN] ' : '';
  const pendingOrApplied = summary.results.filter((r) => r.applied || r.plan.length > 0);
  if (pendingOrApplied.length === 0) {
    return `${prefix}Sin cambios: el backlog en ${summary.backlogDir} ya está actualizado.`;
  }

  const lines: string[] = [`${prefix}Migración del backlog (${summary.backlogDir})`];
  for (const res of pendingOrApplied) {
    const sha = res.commitSha ? ` [commit ${res.commitSha.slice(0, 7)}]` : '';
    lines.push(`\n• ${res.id}: ${res.description}${sha}`);
    for (const step of res.plan) {
      lines.push(`  - ${step}`);
    }
    if (res.pushSkippedReason) {
      lines.push(`  - Push remoto omitido (${res.pushSkippedReason}).`);
    } else if (res.pushedRemote) {
      lines.push(
        `  - Push de loomwork completado${res.deletedLegacyRemote ? ' y rama remota backlog eliminada' : ''}.`,
      );
    }
    if (res.diff) {
      lines.push('', res.diff);
    }
  }
  return lines.join('\n');
}

export function formatMutationResult(result: MutationResult, verb: string): string {
  const fm = result.ticket.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  return `${fm.id}: ${verb} (${fm.status})${sha}`;
}

export function formatTestRunResult(result: TestRunResult): string {
  return formatDomainTestRunResult(result);
}

export function formatVerifyResult(result: VerifyContractResult): string {
  const fm = result.ticket.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  const statusLabel = result.ok ? 'OK' : result.contractOk ? 'FAILED' : 'FLAGGED';
  const lines = [
    `${fm.id}: verify ${statusLabel} (red ${result.resolvedRedCommit.slice(0, 7)}${
      result.rebased ? ` ← rebased from ${result.redCommit.slice(0, 7)} via patch-id` : ''
    })${sha}`,
  ];
  for (const file of result.files) {
    if (file.status === 'ok') {
      lines.push(`  ✓ ${file.file}: ok`);
    } else if (file.status === 'unlocked') {
      lines.push(`  ○ ${file.file}: unlocked (${file.unlockReason ?? 'approved'})`);
    } else {
      const detail = file.findings.map((f) => `[${f.rule}] ${f.message}`).join('; ');
      lines.push(`  ✗ ${file.file}: ${detail}`);
    }
  }
  for (const entry of result.evidence) {
    const icon = entry.ok ? '✓' : '✗';
    const label = entry.ok ? 'pass' : 'fail';
    lines.push(
      `  ${icon} ${entry.command}: ${label} (${formatRunDuration(entry.durationMs)}) · ${entry.logPath}`,
    );
  }
  return lines.join('\n');
}

export function formatEpicMutationResult(result: EpicMutationResult, verb: string): string {
  const fm = result.epic.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  return `${fm.id}: ${verb} (${fm.status})${sha}`;
}

export function formatEpicRow(entry: EpicListEntry): string {
  const fm = entry.epic.frontmatter;
  const phase = fm.phase === undefined || fm.phase === null ? '-' : `F${fm.phase}`;
  return `${fm.id}  [${fm.status}]  ${phase}  ${entry.progress.done}/${entry.progress.total}  ${fm.title}`;
}

export function formatEpicDetail(detail: EpicDetail): string {
  const fm = detail.epic.frontmatter;
  const lines: string[] = [
    `${fm.id}: ${fm.title}`,
    `Estado: ${fm.status} | Fase: ${fm.phase ?? 'sin fase'} | Progreso: ${detail.progress.done}/${detail.progress.total}`,
    `SDD: ${fm.sdd ?? '-'}`,
    `Creado: ${fm.created.at} por ${fm.created.by}`,
    '',
    'Historial:',
    ...fm.history.map((h) => {
      const arrow = h.from && h.to ? ` ${h.from} → ${h.to}` : h.to ? ` → ${h.to}` : '';
      const reason = h.reason ? ` (${h.reason})` : '';
      return `  - ${h.at} [${h.by}] ${h.action}${arrow}${reason}`;
    }),
    '',
    'Tickets por estado:',
  ];

  let hasTickets = false;
  for (const status of TICKET_STATUSES) {
    const items = detail.ticketsByStatus[status];
    if (items.length > 0) {
      hasTickets = true;
      lines.push(`  ${status} (${items.length}):`);
      for (const t of items) {
        lines.push(`    - ${t.id}  ${t.title}`);
      }
    }
  }
  if (!hasTickets) {
    lines.push('  (sin tickets)');
  }

  lines.push('', '--- Descripción ---');
  if (detail.epic.body.trim().length > 0) {
    lines.push(detail.epic.body.trimEnd());
  }

  return lines.join('\n');
}

export function formatSyncInitResult(result: SyncInitResult): string {
  const prefix = result.dryRun ? '[DRY-RUN] ' : '';
  const lines = [
    `${prefix}Inicialización GitHub Projects (${result.owner}/${result.repo})`,
    `Project v2 "${result.projectTitle}": ${
      result.projectId
        ? `#${result.projectNumber ?? '?'} (${result.projectId})${result.createdProject ? ' [creado]' : ' [existente]'}`
        : 'se creará al ejecutar sin --dry-run'
    }`,
    `Repositorio enlazado: ${result.linkedRepository ? (result.dryRun ? 'se enlazará' : 'enlazado ahora') : 'ya enlazado'}`,
    `Campos creados: ${result.createdFields.length > 0 ? result.createdFields.join(', ') : 'ninguno'}`,
    `Campos actualizados: ${result.updatedFields.length > 0 ? result.updatedFields.join(', ') : 'ninguno'}`,
    `Etiquetas creadas: ${result.createdLabels.length > 0 ? result.createdLabels.join(', ') : 'ninguna'}`,
    `Etiquetas actualizadas: ${result.updatedLabels.length > 0 ? result.updatedLabels.join(', ') : 'ninguna'}`,
    `Milestones creados: ${result.createdMilestones.length > 0 ? result.createdMilestones.join(', ') : 'ninguno'}`,
    `Milestones actualizados: ${result.updatedMilestones.length > 0 ? result.updatedMilestones.join(', ') : 'ninguno'}`,
    `loomwork.yaml: ${result.configUpdated ? (result.dryRun ? 'se actualizará' : 'actualizado') : 'sin cambios'}${result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : ''}`,
  ];
  return lines.join('\n');
}

export function formatSyncResult(result: SyncResult): string {
  if (result.coalesced) {
    return `Sincronización GitHub (${result.owner}/${result.repo}): ya hay una sincronización en curso (.sync.lock); petición registrada en .sync-requested.`;
  }
  const prefix = result.dryRun ? '[DRY-RUN] ' : '';
  const extraSuffix = result.extraPasses > 0 ? ` (pasadas extra: ${result.extraPasses})` : '';
  const lines: string[] = [
    `${prefix}Sincronización GitHub (${result.owner}/${result.repo})${extraSuffix}`,
    `Project v2: ${
      result.projectInitialized && result.projectId
        ? `#${result.projectNumber ?? '?'} (${result.projectId})`
        : 'sin inicializar (ejecuta sync --init)'
    }`,
    `Resumen: hecho=${result.transitionedToDone.length} | creados=${result.createdIssues.length} | actualizados=${result.updatedIssues.length} | cerrados=${result.closedIssues.length} | reabiertos=${result.reopenedIssues.length} | items+=${result.addedProjectItems.length} | campos=${result.updatedProjectItems.length} | refs=${result.savedTicketRefs.length} | sin cambios=${result.unchangedCount} | propuestas omitidas=${result.skippedProposals.length}`,
  ];

  if (result.commitSha) {
    lines.push(`Commit en backlog: ${result.commitSha.slice(0, 7)}`);
  }

  if (result.skippedProposals.length > 0) {
    lines.push(`Propuestas omitidas: ${result.skippedProposals.join(', ')}`);
  }

  if (result.warnings.length > 0) {
    lines.push('Avisos:');
    for (const warning of result.warnings) {
      lines.push(`  - ${warning}`);
    }
  }

  if (result.actions.length === 0) {
    lines.push('Acciones: ninguna (todo sincronizado).');
  } else {
    lines.push('Acciones:');
    for (const action of result.actions) {
      lines.push(`  - [${action.ticketId}] ${action.summary}`);
    }
  }

  return lines.join('\n');
}
