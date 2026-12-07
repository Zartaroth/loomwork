import { parseEpic } from '../domain/epic-codec.ts';
import { BacklogError } from '../domain/errors.ts';
import { ACTION_PERMISSIONS, actorNameToRole } from '../domain/permissions.ts';
import type {
  BacklogConfig,
  Epic,
  EpicFrontmatter,
  EpicId,
  EpicStatus,
  Ticket,
  TicketId,
} from '../domain/types.ts';
import { listEpicFiles } from '../infra/epic-storage.ts';
import type { CheckIssue } from './check.ts';
import { computeEpicProgress } from './epic-ops.ts';

function validateEpicHistory(fm: EpicFrontmatter): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const [first, ...rest] = fm.history;
  if (!first) {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: el historial está vacío.`,
    });
    return issues;
  }

  if (first.action !== 'create') {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: la primera entrada del historial debe ser "create" (encontrado "${first.action}").`,
    });
    return issues;
  }

  if (first.to !== 'open') {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: la entrada inicial "create" debe ir a "open" (encontrado "${first.to ?? 'vacío'}").`,
    });
  }

  const firstRole = actorNameToRole(first.by);
  if (!ACTION_PERMISSIONS.epic.allowedRoles.includes(firstRole)) {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: el actor "${first.by}" (rol "${firstRole}") no tiene permiso para crear épicas.`,
    });
  }

  if (first.by !== fm.created.by || first.at !== fm.created.at) {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: la entrada inicial del historial (${first.by} @ ${first.at}) no coincide con created (${fm.created.by} @ ${fm.created.at}).`,
    });
  }

  let simulatedStatus: EpicStatus = first.to ?? 'open';
  let prevTimestamp = Date.parse(first.at);

  for (let idx = 0; idx < rest.length; idx += 1) {
    const entry = rest[idx];
    if (!entry) {
      continue;
    }
    const pos = idx + 2;
    const ts = Date.parse(entry.at);
    if (ts < prevTimestamp) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: la entrada #${pos} del historial tiene fecha anterior a la entrada previa (${entry.at}).`,
      });
    }
    prevTimestamp = ts;

    const role = actorNameToRole(entry.by);
    if (!ACTION_PERMISSIONS.epic.allowedRoles.includes(role)) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: el actor "${entry.by}" (rol "${role}") no tiene permiso para "${entry.action}" en la entrada #${pos}.`,
      });
    }

    if (entry.action === 'create') {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: la acción "create" en la entrada #${pos} solo puede aparecer al inicio del historial.`,
      });
      continue;
    }

    if (entry.action === 'edit') {
      continue;
    }

    if (!entry.from || !entry.to) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: la entrada #${pos} ("${entry.action}") debe indicar "from" y "to".`,
      });
      continue;
    }

    if (entry.from !== simulatedStatus) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: discontinuidad en la entrada #${pos}: la épica estaba en "${simulatedStatus}" pero parte de "${entry.from}".`,
      });
    }

    const validTransition =
      (entry.action === 'close' && entry.from === 'open' && entry.to === 'closed') ||
      (entry.action === 'discard' &&
        (entry.from === 'open' || entry.from === 'closed') &&
        entry.to === 'discarded') ||
      (entry.action === 'reopen' &&
        (entry.from === 'closed' || entry.from === 'discarded') &&
        entry.to === 'open');

    if (!validTransition) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: transición inválida "${entry.action}" (${entry.from} → ${entry.to}) en la entrada #${pos}.`,
      });
    }

    if (entry.action === 'discard' && (!entry.reason || entry.reason.trim().length === 0)) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id} (entrada #${pos}): descartar una épica exige motivo.`,
      });
    }

    simulatedStatus = entry.to;
  }

  if (simulatedStatus !== fm.status) {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: el estado final ("${fm.status}") no coincide con el último estado del historial ("${simulatedStatus}").`,
    });
  }

  return issues;
}

export async function validateEpicsInCheck(
  backlogDir: string,
  config: BacklogConfig | null,
  ticketsById: ReadonlyMap<TicketId, Ticket>,
): Promise<{ epicCount: number; issues: CheckIssue[]; warnings: CheckIssue[] }> {
  const issues: CheckIssue[] = [];
  const warnings: CheckIssue[] = [];
  const rawEpicFiles = await listEpicFiles(backlogDir);
  const epicsById = new Map<EpicId, Epic>();

  for (const file of rawEpicFiles) {
    let parsed: Epic;
    try {
      parsed = parseEpic(file.rawContent, file.relativePath);
    } catch (error) {
      const msg =
        error instanceof BacklogError
          ? error.message
          : `Error leyendo ${file.relativePath}: ${String(error)}`;
      issues.push({
        ticketId: null,
        epicId: file.fileName.replace(/\.md$/, ''),
        code: 'INVALID_EPIC',
        message: msg,
      });
      continue;
    }

    const expectedName = `${parsed.frontmatter.id}.md`;
    if (file.fileName !== expectedName) {
      issues.push({
        ticketId: null,
        epicId: parsed.frontmatter.id,
        code: 'EPIC_FILENAME_MISMATCH',
        message: `El fichero "${file.relativePath}" contiene el id "${parsed.frontmatter.id}", debería llamarse "${expectedName}".`,
      });
    }

    if (epicsById.has(parsed.frontmatter.id)) {
      issues.push({
        ticketId: null,
        epicId: parsed.frontmatter.id,
        code: 'DUPLICATE_EPIC_ID',
        message: `Identificador de épica duplicado: ${parsed.frontmatter.id}.`,
      });
      continue;
    }

    if (
      config &&
      parsed.frontmatter.phase !== undefined &&
      parsed.frontmatter.phase !== null &&
      !config.phases.some((p) => p.id === parsed.frontmatter.phase)
    ) {
      issues.push({
        ticketId: null,
        epicId: parsed.frontmatter.id,
        code: 'INVALID_EPIC',
        message: `${parsed.frontmatter.id}: la fase ${parsed.frontmatter.phase} no existe en la configuración.`,
      });
    }

    issues.push(...validateEpicHistory(parsed.frontmatter));
    epicsById.set(parsed.frontmatter.id, parsed);
  }

  const ticketFms = [...ticketsById.values()].map((t) => t.frontmatter);
  for (const fm of ticketFms) {
    if (fm.epic !== undefined && !epicsById.has(fm.epic)) {
      issues.push({
        ticketId: fm.id,
        epicId: fm.epic,
        code: 'MISSING_EPIC',
        message: `${fm.id}: la épica "${fm.epic}" no existe.`,
      });
    }
  }

  for (const epic of epicsById.values()) {
    if (epic.frontmatter.status !== 'open') {
      continue;
    }
    const progress = computeEpicProgress(epic.frontmatter.id, ticketFms);
    if (progress.total > 0 && progress.done === progress.total) {
      warnings.push({
        ticketId: null,
        epicId: epic.frontmatter.id,
        code: 'EPIC_READY_TO_CLOSE',
        message: `${epic.frontmatter.id} ("${epic.frontmatter.title}"): todos sus tickets están hechos (${progress.done}/${progress.total}), lista para cerrar (ready to close).`,
      });
    }
  }

  return { epicCount: rawEpicFiles.length, issues, warnings };
}
