import type { BoardSummary } from '../core/board.ts';
import type { CheckResult } from '../core/check.ts';
import type { InitBacklogResult, MutationResult } from '../core/service-types.ts';
import type { ActorContext, Ticket, TicketFrontmatter } from '../domain/types.ts';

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
  const phase = ticket.phase === null ? '-' : `F${ticket.phase}`;
  const areas = ticket.area.length > 0 ? ticket.area.join(',') : '-';
  const pr = ticket.pr !== null ? ` #${ticket.pr}` : '';
  return `${ticket.id}  [${ticket.status}]  ${phase}  ${ticket.priority}  ${ticket.agent}  (${areas})${pr}  ${ticket.title}`;
}

export function formatTicketDetail(ticket: Ticket): string {
  const fm = ticket.frontmatter;
  const lines: string[] = [
    `${fm.id}: ${fm.title}`,
    `Estado: ${fm.status} | Tipo: ${fm.type} | Fase: ${fm.phase ?? 'sin fase'} | Tamaño: ${fm.size} | Prioridad: ${fm.priority}`,
    `Agente: ${fm.agent} | Área: ${fm.area.length > 0 ? fm.area.join(', ') : 'ninguna'}`,
    `Dependencias: ${fm.deps.length > 0 ? fm.deps.join(', ') : 'ninguna'} | Parent: ${fm.parent ?? 'ninguno'}`,
    `Asignado: ${fm.assignee ? `${fm.assignee.dispatch ?? '-'} (sesión ${fm.assignee.session ?? '-'})` : 'sin asignar'}`,
    `Rama: ${fm.branch ?? '-'} | PR: ${fm.pr ?? '-'}`,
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

  if (fm.comments.length > 0) {
    lines.push('', 'Comentarios:');
    for (const comment of fm.comments) {
      lines.push(`  - ${comment.at} [${comment.by}]: ${comment.text}`);
    }
  }

  if (ticket.body.trim().length > 0) {
    lines.push('', '--- Spec ---', ticket.body.trimEnd());
  }

  return lines.join('\n');
}

export function formatBoard(summary: BoardSummary): string {
  const header =
    summary.phase === 'all'
      ? `Tablero completo (${summary.total} tickets)`
      : `Tablero · Fase ${summary.phase} (${summary.total} tickets)`;
  const lines = [header, '='.repeat(header.length)];

  for (const col of summary.columns) {
    lines.push(`\n${col.status} (${col.count})`);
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

export function formatCheck(result: CheckResult): string {
  if (result.ok) {
    return `OK: ${result.ticketCount} tickets validados sin errores.`;
  }
  const lines = [
    `ERROR: se encontraron ${result.issues.length} problema(s) al validar ${result.ticketCount} ticket(s):`,
    ...result.issues.map((issue) => `  - [${issue.code}] ${issue.message}`),
  ];
  return lines.join('\n');
}

export function formatWhoami(actor: ActorContext): string {
  return [
    `Actor: ${actor.actor} (rol: ${actor.role})`,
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

export function formatMutationResult(result: MutationResult, verb: string): string {
  const fm = result.ticket.frontmatter;
  const sha = result.commitSha ? ` [commit ${result.commitSha.slice(0, 7)}]` : '';
  return `${fm.id}: ${verb} (${fm.status})${sha}`;
}
