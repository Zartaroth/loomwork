import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { BacklogError, canonicalizeAssignee, formatZodIssues } from '../shared/index.ts';
import {
  parseTicketSections,
  serializeTicketSections,
  type TicketSections,
} from '../ticket/index.ts';
import { LegacyBacklogConfigSchema } from './legacy-schema.ts';
import type {
  LegacyBacklogConfig,
  LegacyHistoryEntry,
  TicketFrontmatterV3,
} from './legacy-types.ts';

function normalizeLegacyHistoryEntry(entry: LegacyHistoryEntry): LegacyHistoryEntry {
  const ordered: LegacyHistoryEntry = {
    at: entry.at,
    by: entry.by,
    action: entry.action,
  };
  if (entry.from !== undefined) {
    ordered.from = entry.from;
  }
  if (entry.to !== undefined) {
    ordered.to = entry.to;
  }
  if (entry.reason !== undefined) {
    ordered.reason = entry.reason;
  }
  if (entry.pr !== undefined) {
    ordered.pr = entry.pr;
  }
  if (entry.rules !== undefined) {
    ordered.rules = entry.rules;
  }
  return ordered;
}

/**
 * Rebuilds a v1–v3 frontmatter (`agent` and legacy actors) for migrations.
 */
export function canonicalizeLegacyFrontmatter(fm: TicketFrontmatterV3): TicketFrontmatterV3 {
  return {
    id: fm.id,
    ...(fm.epic !== undefined ? { epic: fm.epic } : {}),
    title: fm.title,
    type: fm.type,
    phase: fm.phase,
    area: [...fm.area],
    agent: fm.agent,
    size: fm.size,
    priority: fm.priority,
    status: fm.status,
    deps: [...fm.deps],
    parent: fm.parent,
    assignee: canonicalizeAssignee(fm.assignee),
    branch: fm.branch,
    pr: fm.pr,
    github: fm.github ? { issue: fm.github.issue, item: fm.github.item } : null,
    created: { at: fm.created.at, by: fm.created.by },
    history: fm.history.map(normalizeLegacyHistoryEntry),
  };
}

export function serializeLegacyTicket(ticket: {
  frontmatter: TicketFrontmatterV3;
  body: string;
  sections?: TicketSections;
}): string {
  const canonical = canonicalizeLegacyFrontmatter(ticket.frontmatter);
  const yamlText = stringifyYaml(canonical, {
    lineWidth: 0,
    sortMapEntries: false,
  }).trimEnd();
  const sections = ticket.sections ?? parseTicketSections(ticket.body);
  const body = serializeTicketSections(sections);
  return `---\n${yamlText}\n---\n\n${body}`;
}

/**
 * Parses and validates a legacy `.backlog/backlog.yaml` file.
 */
export function parseLegacyBacklogConfig(rawYaml: string): LegacyBacklogConfig {
  let parsed: unknown;
  try {
    parsed = parseYaml(rawYaml);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('INVALID_CONFIG', `Invalid YAML in backlog.yaml: ${detail}`);
  }

  const validation = LegacyBacklogConfigSchema.safeParse(parsed);
  if (!validation.success) {
    throw new BacklogError(
      'INVALID_CONFIG',
      `Invalid configuration in backlog.yaml: ${formatZodIssues(validation.error.issues)}`,
    );
  }

  return validation.data;
}
