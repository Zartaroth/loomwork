import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import {
  BacklogError,
  FRONTMATTER_REGEX,
  canonicalizeAssignee,
  formatZodIssues,
} from '../shared/index.ts';
import type { TicketTdd } from '../tdd/index.ts';
import { isForeignHistoryEntry } from './history-entry.ts';
import { TicketFrontmatterSchema } from './schema.ts';
import { parseTicketSections, serializeTicketSections } from './sections.ts';
import type {
  HistoryEntry,
  KnownHistoryEntry,
  Ticket,
  TicketFrontmatter,
  TicketSections,
} from './types.ts';

function normalizeKnownHistoryEntry(entry: KnownHistoryEntry): KnownHistoryEntry {
  const ordered: KnownHistoryEntry = {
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
  if (entry.forced !== undefined) {
    ordered.forced = entry.forced;
  }
  return ordered;
}

/**
 * Entries with an unknown action (written by a newer Loomwork)
 * are copied as they are, with their extra fields and key order (LW-0030).
 */
function normalizeHistoryEntry(entry: HistoryEntry): HistoryEntry {
  return isForeignHistoryEntry(entry) ? structuredClone(entry) : normalizeKnownHistoryEntry(entry);
}

function canonicalizeTdd(tdd: TicketTdd): TicketTdd {
  const result: TicketTdd = {
    red:
      typeof tdd.red === 'string'
        ? tdd.red
        : {
            sha: tdd.red.sha,
            by: tdd.red.by,
            dispatch: tdd.red.dispatch ?? null,
          },
    tests: [...tdd.tests],
  };
  if (tdd.verified !== undefined) {
    result.verified = {
      at: tdd.verified.at,
      ok: tdd.verified.ok,
      ...(tdd.verified.commit !== undefined ? { commit: tdd.verified.commit } : {}),
    };
  }
  if (tdd.unlocks !== undefined && tdd.unlocks.length > 0) {
    result.unlocks = tdd.unlocks.map((u) => ({
      file: u.file,
      reason: u.reason,
      at: u.at,
      by: u.by,
    }));
  }
  return result;
}

/**
 * Rebuilds the frontmatter object with a fixed key order (§4.2)
 * to guarantee deterministic serialization and clean diffs.
 */
export function canonicalizeFrontmatter(fm: TicketFrontmatter): TicketFrontmatter {
  return {
    id: fm.id,
    ...(fm.epic !== undefined ? { epic: fm.epic } : {}),
    title: fm.title,
    type: fm.type,
    phase: fm.phase,
    area: [...fm.area],
    ...(fm.critical !== undefined ? { critical: fm.critical } : {}),
    role: fm.role,
    size: fm.size,
    priority: fm.priority,
    status: fm.status,
    deps: [...fm.deps],
    parent: fm.parent,
    assignee: canonicalizeAssignee(fm.assignee),
    branch: fm.branch,
    pr: fm.pr,
    github: fm.github ? { issue: fm.github.issue, item: fm.github.item } : null,
    ...(fm.importedFrom !== undefined
      ? { importedFrom: { issue: fm.importedFrom.issue, url: fm.importedFrom.url } }
      : {}),
    ...(fm.tdd !== undefined ? { tdd: canonicalizeTdd(fm.tdd) } : {}),
    created: { at: fm.created.at, by: fm.created.by },
    history: fm.history.map(normalizeHistoryEntry),
  };
}

/**
 * Parses and validates a ticket file (YAML frontmatter + Markdown body).
 */
export function parseTicket(rawContent: string, sourceLabel = 'ticket'): Ticket {
  const normalized = rawContent.replace(/\r\n/g, '\n');
  const match = FRONTMATTER_REGEX.exec(normalized);
  if (!match) {
    throw new BacklogError(
      'INVALID_TICKET',
      `The file ${sourceLabel} does not contain a YAML frontmatter delimited by "---".`,
    );
  }

  const rawYaml = match[1] ?? '';
  const rawBody = match[2] ?? '';

  let parsedYaml: unknown;
  try {
    parsedYaml = parseYaml(rawYaml);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'INVALID_TICKET',
      `Invalid YAML in the frontmatter of ${sourceLabel}: ${detail}`,
    );
  }

  const validation = TicketFrontmatterSchema.safeParse(parsedYaml);
  if (!validation.success) {
    throw new BacklogError(
      'INVALID_TICKET',
      `Invalid frontmatter in ${sourceLabel}: ${formatZodIssues(validation.error.issues)}`,
    );
  }

  const sections = parseTicketSections(rawBody);
  return {
    frontmatter: canonicalizeFrontmatter(validation.data),
    body: serializeTicketSections(sections),
    sections,
  };
}

export type SerializableTicket = Omit<Ticket, 'sections'> & { sections?: TicketSections };

/**
 * Serializes a ticket in a stable, deterministic way.
 */
export function serializeTicket(ticket: SerializableTicket): string {
  const canonical = canonicalizeFrontmatter(ticket.frontmatter);
  const yamlText = stringifyYaml(canonical, {
    lineWidth: 0,
    sortMapEntries: false,
  }).trimEnd();
  const sections = ticket.sections ?? parseTicketSections(ticket.body);
  const body = serializeTicketSections(sections);
  return `---\n${yamlText}\n---\n\n${body}`;
}
