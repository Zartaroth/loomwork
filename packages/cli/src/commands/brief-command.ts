import type { Command } from 'commander';
import type { BacklogService, EpicId, Ticket, TicketId, TicketType } from '@loomwork/core';
import { printJson, writeStdout } from '../format/index.ts';
import { addJsonOption, isJsonMode, parseTicketId } from '../lib/index.ts';

export const WORKER_BRIEF_RULES = [
  'Run `loomwork` (or `pnpm lw` in this repo) from your own worktree; check identity with `loomwork whoami`.',
  'Start with `loomwork start <id> --branch <branch>`, write the Plan (`loomwork plan <id> --file ...`), and submit (`loomwork plan-submit <id>`). Size L/XL waits for plan approval before coding.',
  'Write failing contract/acceptance tests first, commit them (`test(<scope>): red — <id>`), and record the red commit (`loomwork red <id>`). Never weaken, skip, or delete locked contract tests.',
  'Check off plan tasks (`loomwork task <id> T1 --done`), log decisions (`loomwork log <id> --text "..."`), and run `loomwork verify <id>` before opening review.',
  'Write the summary (`loomwork report <id> --file ...`), open the PR, and move to review (`loomwork review <id> --pr <N>`).',
  'Never edit `.loomwork/` by hand; out-of-scope findings become proposals (`loomwork propose --parent <id> ...`).',
] as const;

export interface TicketBriefPayload {
  header: {
    id: TicketId;
    title: string;
    status: string;
    type: TicketType;
    phase: number | null;
    size: string;
    priority: string;
    role: string;
    area: string[];
    epic: EpicId | null;
    epicTitle: string | null;
    deps: TicketId[];
    parent: TicketId | null;
    branch: string | null;
    assignee: Ticket['frontmatter']['assignee'];
  };
  suggestedBranch: string;
  workerRules: string[];
  spec: string;
  plan: string;
  log: string;
}

/**
 * Derives a `feature/...` or `fix/...` branch name from ticket type and title.
 */
export function deriveSuggestedBranch(
  type: TicketType,
  title: string,
  id: TicketId,
  explicitBranch?: string | null,
): string {
  if (explicitBranch && explicitBranch.trim().length > 0) {
    return explicitBranch.trim();
  }
  const prefix = type === 'bug' || type === 'fix' ? 'fix' : 'feature';
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '');
  return `${prefix}/${slug || id.toLowerCase()}`;
}

export function buildTicketBrief(
  ticket: Ticket,
  epicSummary?: { id: EpicId; title: string } | null,
): TicketBriefPayload {
  const fm = ticket.frontmatter;
  const suggestedBranch = deriveSuggestedBranch(fm.type, fm.title, fm.id, fm.branch);
  return {
    header: {
      id: fm.id,
      title: fm.title,
      status: fm.status,
      type: fm.type,
      phase: fm.phase,
      size: fm.size,
      priority: fm.priority,
      role: fm.role,
      area: [...fm.area],
      epic: fm.epic ?? null,
      epicTitle: epicSummary?.title ?? null,
      deps: [...fm.deps],
      parent: fm.parent,
      branch: fm.branch,
      assignee: fm.assignee,
    },
    suggestedBranch,
    workerRules: [...WORKER_BRIEF_RULES],
    spec: ticket.sections.spec.trimEnd(),
    plan: ticket.sections.plan.trimEnd(),
    log: ticket.sections.log.trimEnd(),
  };
}

export function formatTicketBrief(brief: TicketBriefPayload): string {
  const h = brief.header;
  const epicText = h.epic ? `${h.epic}${h.epicTitle ? ` — ${h.epicTitle}` : ''}` : 'none';
  const lines: string[] = [
    `${h.id}: ${h.title}`,
    `Status: ${h.status} | Type: ${h.type} | Phase: ${h.phase ?? 'none'} | Size: ${h.size} | Priority: ${h.priority}`,
    `Role: ${h.role} | Area: ${h.area.length > 0 ? h.area.join(', ') : 'none'} | Epic: ${epicText}`,
    `Deps: ${h.deps.length > 0 ? h.deps.join(', ') : 'none'} | Parent: ${h.parent ?? 'none'}`,
    `Suggested branch: ${brief.suggestedBranch}`,
    '',
    'Worker rules:',
    ...brief.workerRules.map((rule) => `  - ${rule}`),
    '',
    '--- Spec ---',
    ...(brief.spec.length > 0 ? [brief.spec] : []),
    '',
    '--- Plan ---',
    ...(brief.plan.length > 0 ? [brief.plan] : []),
    '',
    '--- Log ---',
    ...(brief.log.length > 0 ? [brief.log] : []),
  ];
  return lines.join('\n');
}

export function registerBriefCommand(program: Command, getService: () => BacklogService): void {
  addJsonOption(
    program
      .command('brief <id>')
      .description('Print a self-contained worker brief (header, branch, rules, Spec, Plan, Log)'),
  ).action(async (rawId: string, _opts, cmd: Command) => {
    const service = getService();
    const ticket = await service.show(await parseTicketId(rawId, getService));
    const epicSummary = ticket.frontmatter.epic
      ? await service.resolveEpicSummary(ticket.frontmatter.epic)
      : null;
    const brief = buildTicketBrief(ticket, epicSummary);
    if (isJsonMode(cmd)) {
      printJson({ ok: true, brief });
      return;
    }
    writeStdout(formatTicketBrief(brief));
  });
}
