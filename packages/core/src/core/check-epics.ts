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
      message: `${fm.id}: the history is empty.`,
    });
    return issues;
  }

  if (first.action !== 'create') {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: the first history entry must be "create" (found "${first.action}").`,
    });
    return issues;
  }

  if (first.to !== 'open') {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: the initial "create" entry must go to "open" (found "${first.to ?? 'empty'}").`,
    });
  }

  const firstRole = actorNameToRole(first.by);
  if (!ACTION_PERMISSIONS.epic.allowedRoles.includes(firstRole)) {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: actor "${first.by}" (role "${firstRole}") is not allowed to create epics.`,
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
        message: `${fm.id}: history entry #${pos} is dated before the previous entry (${entry.at}).`,
      });
    }
    prevTimestamp = ts;

    const role = actorNameToRole(entry.by);
    if (!ACTION_PERMISSIONS.epic.allowedRoles.includes(role)) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: actor "${entry.by}" (role "${role}") is not allowed to "${entry.action}" in entry #${pos}.`,
      });
    }

    if (entry.action === 'create') {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: the "create" action in entry #${pos} can only appear at the start of the history.`,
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
        message: `${fm.id}: entry #${pos} ("${entry.action}") must set "from" and "to".`,
      });
      continue;
    }

    if (entry.from !== simulatedStatus) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id}: discontinuity at entry #${pos}: the epic was in "${simulatedStatus}" but the transition starts from "${entry.from}".`,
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
        message: `${fm.id}: invalid transition "${entry.action}" (${entry.from} → ${entry.to}) in entry #${pos}.`,
      });
    }

    if (entry.action === 'discard' && (!entry.reason || entry.reason.trim().length === 0)) {
      issues.push({
        ticketId: null,
        epicId: fm.id,
        code: 'INVALID_EPIC_HISTORY',
        message: `${fm.id} (entry #${pos}): discarding an epic requires a reason.`,
      });
    }

    simulatedStatus = entry.to;
  }

  if (simulatedStatus !== fm.status) {
    issues.push({
      ticketId: null,
      epicId: fm.id,
      code: 'INVALID_EPIC_HISTORY',
      message: `${fm.id}: the final status ("${fm.status}") does not match the last status in the history ("${simulatedStatus}").`,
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
        message: `File "${file.relativePath}" contains the id "${parsed.frontmatter.id}", but it should be named "${expectedName}".`,
      });
    }

    if (epicsById.has(parsed.frontmatter.id)) {
      issues.push({
        ticketId: null,
        epicId: parsed.frontmatter.id,
        code: 'DUPLICATE_EPIC_ID',
        message: `Duplicate epic id: ${parsed.frontmatter.id}.`,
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
        message: `${parsed.frontmatter.id}: phase ${parsed.frontmatter.phase} does not exist in the configuration.`,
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
        message: `${fm.id}: epic "${fm.epic}" does not exist.`,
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
        message: `${epic.frontmatter.id} ("${epic.frontmatter.title}"): all its tickets are done (${progress.done}/${progress.total}), ready to close.`,
      });
    }
  }

  return { epicCount: rawEpicFiles.length, issues, warnings };
}
