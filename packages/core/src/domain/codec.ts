import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { CURRENT_SCHEMA_VERSION } from '../infra/storage-constants.ts';
import { BacklogError } from './errors.ts';
import {
  BacklogConfigSchema,
  LegacyBacklogConfigSchema,
  TicketFrontmatterSchema,
} from './schema.ts';
import { parseTicketSections, serializeTicketSections } from './sections.ts';
export { inspectTicketSections, parseTicketSections, serializeTicketSections } from './sections.ts';
import { cloneTddConfigInput } from './tdd.ts';
import type {
  BacklogConfig,
  BacklogConfigV1,
  BacklogConfigV2,
  BacklogConfigV3,
  HistoryEntry,
  KnownHistoryEntry,
  LegacyBacklogConfig,
  LegacyHistoryEntry,
  RosterConfig,
  RosterEntry,
  Ticket,
  TicketFrontmatter,
  TicketFrontmatterV3,
  TicketSections,
  TicketTdd,
} from './types.ts';
import { isForeignHistoryEntry } from './history-entry.ts';

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/;

function formatZodIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.map(String).join('.') : 'raíz';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

function normalizeKnownHistoryEntry<T extends KnownHistoryEntry | LegacyHistoryEntry>(entry: T): T {
  const ordered = {
    at: entry.at,
    by: entry.by,
    action: entry.action,
  } as T;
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
  if ('forced' in entry && entry.forced !== undefined) {
    (ordered as KnownHistoryEntry).forced = entry.forced;
  }
  return ordered;
}

/**
 * Las entradas con una acción desconocida (escritas por un Loomwork más nuevo)
 * se copian tal cual, con sus campos extra y su orden de claves (LW-0030).
 */
function normalizeHistoryEntry(entry: HistoryEntry): HistoryEntry {
  return isForeignHistoryEntry(entry) ? structuredClone(entry) : normalizeKnownHistoryEntry(entry);
}

function canonicalizeAssignee(
  assignee: TicketFrontmatter['assignee'],
): TicketFrontmatter['assignee'] {
  if (!assignee) {
    return null;
  }
  return {
    dispatch: assignee.dispatch,
    session: assignee.session,
    ...(assignee.worktree !== undefined && assignee.worktree !== null
      ? { worktree: assignee.worktree }
      : {}),
  };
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
 * Reconstruye el objeto del frontmatter con un orden de claves fijo (§4.2)
 * para garantizar serialización determinista y diffs limpios.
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
    ...(fm.tdd !== undefined ? { tdd: canonicalizeTdd(fm.tdd) } : {}),
    created: { at: fm.created.at, by: fm.created.by },
    history: fm.history.map(normalizeHistoryEntry),
  };
}

/**
 * Reconstruye un frontmatter v1–v3 (`agent` y actores heredados) para migraciones.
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
    history: fm.history.map(normalizeKnownHistoryEntry),
  };
}

/**
 * Normaliza el cuerpo Markdown a saltos LF y una sola nueva línea final.
 */
export function normalizeMarkdownBody(body: string): string {
  const lf = body.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '');
  return lf.length > 0 ? `${lf}\n` : '';
}

/**
 * Parsea y valida un fichero de ticket (frontmatter YAML + cuerpo Markdown).
 */
export function parseTicket(rawContent: string, sourceLabel = 'ticket'): Ticket {
  const normalized = rawContent.replace(/\r\n/g, '\n');
  const match = FRONTMATTER_REGEX.exec(normalized);
  if (!match) {
    throw new BacklogError(
      'INVALID_TICKET',
      `El fichero ${sourceLabel} no contiene un frontmatter YAML delimitado por "---".`,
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
      `YAML inválido en el frontmatter de ${sourceLabel}: ${detail}`,
    );
  }

  const validation = TicketFrontmatterSchema.safeParse(parsedYaml);
  if (!validation.success) {
    throw new BacklogError(
      'INVALID_TICKET',
      `Frontmatter inválido en ${sourceLabel}: ${formatZodIssues(validation.error.issues)}`,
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
 * Serializa un ticket de forma estable y determinista.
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

function normalizeRosterEntry(entry: RosterEntry): RosterEntry {
  const ordered: RosterEntry = { tool: entry.tool };
  if (entry.model !== undefined) {
    ordered.model = entry.model;
  }
  if (entry.effort !== undefined) {
    ordered.effort = entry.effort;
  }
  return ordered;
}

const DEFAULT_ROSTER_KEY_ORDER = ['orchestrator', 'builder', 'solver', 'runner'];

function normalizeRoster(roster: RosterConfig): RosterConfig {
  const result: RosterConfig = {};
  for (const key of DEFAULT_ROSTER_KEY_ORDER) {
    const entry = roster[key];
    if (entry !== undefined) {
      result[key] = normalizeRosterEntry(entry);
    }
  }
  const extraKeys = Object.keys(roster)
    .filter((key) => !DEFAULT_ROSTER_KEY_ORDER.includes(key))
    .sort((a, b) => a.localeCompare(b));
  for (const key of extraKeys) {
    const entry = roster[key];
    if (entry !== undefined) {
      result[key] = normalizeRosterEntry(entry);
    }
  }
  return result;
}

/**
 * Parsea y valida `.loomwork/loomwork.yaml` (esquema v2).
 * Si detecta un `schemaVersion` anterior o una configuración heredada con `version`,
 * lanza `MIGRATION_REQUIRED` indicando ejecutar `migrate`.
 */
export function parseBacklogConfig(rawYaml: string): BacklogConfig {
  let parsed: unknown;
  try {
    parsed = parseYaml(rawYaml);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('INVALID_CONFIG', `YAML inválido en loomwork.yaml: ${detail}`);
  }

  if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const rec = parsed as Record<string, unknown>;
    if (
      typeof rec.schemaVersion === 'number' &&
      Number.isInteger(rec.schemaVersion) &&
      rec.schemaVersion < CURRENT_SCHEMA_VERSION
    ) {
      throw new BacklogError(
        'MIGRATION_REQUIRED',
        `El backlog usa schemaVersion ${rec.schemaVersion} (actual: ${CURRENT_SCHEMA_VERSION}). Ejecuta "pnpm lw migrate" para actualizarlo.`,
      );
    }
    if (rec.schemaVersion === undefined && typeof rec.version === 'number') {
      throw new BacklogError(
        'MIGRATION_REQUIRED',
        `Configuración heredada detectada (version ${rec.version} sin schemaVersion). Ejecuta "pnpm lw migrate" para migrar a loomwork.yaml.`,
      );
    }
  }

  const validation = BacklogConfigSchema.safeParse(parsed);
  if (!validation.success) {
    throw new BacklogError(
      'INVALID_CONFIG',
      `Configuración inválida en loomwork.yaml: ${formatZodIssues(validation.error.issues)}`,
    );
  }

  return validation.data;
}

export const parseLoomworkConfig = parseBacklogConfig;

/**
 * Parsea y valida un fichero heredado `.backlog/backlog.yaml`.
 */
export function parseLegacyBacklogConfig(rawYaml: string): LegacyBacklogConfig {
  let parsed: unknown;
  try {
    parsed = parseYaml(rawYaml);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('INVALID_CONFIG', `YAML inválido en backlog.yaml: ${detail}`);
  }

  const validation = LegacyBacklogConfigSchema.safeParse(parsed);
  if (!validation.success) {
    throw new BacklogError(
      'INVALID_CONFIG',
      `Configuración inválida en backlog.yaml: ${formatZodIssues(validation.error.issues)}`,
    );
  }

  return validation.data;
}

/**
 * Serializa `loomwork.yaml` (v1, v2, v3 o v4) con orden estable de claves.
 */
export function serializeBacklogConfig(
  config: BacklogConfig | BacklogConfigV3 | BacklogConfigV2 | BacklogConfigV1,
): string {
  const base = {
    schemaVersion: config.schemaVersion,
    project: {
      name: config.project.name,
      ticketPrefix: config.project.ticketPrefix,
      language: config.project.language,
    },
    phases: config.phases.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
    })),
    statuses: config.statuses.map((s) => ({
      id: s.id,
      column: s.column,
      description: s.description,
    })),
    fields:
      config.schemaVersion === 4
        ? {
            types: [...config.fields.types],
            areas: [...config.fields.areas],
            sizes: [...config.fields.sizes],
            priorities: [...config.fields.priorities],
          }
        : {
            types: [...config.fields.types],
            areas: [...config.fields.areas],
            agents: [...config.fields.agents],
            sizes: [...config.fields.sizes],
            priorities: [...config.fields.priorities],
          },
    roles:
      config.schemaVersion === 4
        ? {
            owner: config.roles.owner,
            orchestrator: config.roles.orchestrator,
            worker: config.roles.worker,
            system: config.roles.system,
          }
        : {
            titular: config.roles.titular,
            opus: config.roles.opus,
            worker: config.roles.worker,
            sistema: config.roles.sistema,
          },
    roster: normalizeRoster(config.roster),
    github: {
      owner: config.github.owner,
      repo: config.github.repo,
      projectNumber: config.github.projectNumber,
      projectId: config.github.projectId,
      ...(config.github.projectTitle === undefined
        ? {}
        : { projectTitle: config.github.projectTitle }),
      fieldIds: { ...config.github.fieldIds },
    },
    orca: { ...config.orca },
  } as BacklogConfig | BacklogConfigV3 | BacklogConfigV2 | BacklogConfigV1;

  if (config.wip !== undefined) {
    base.wip = { ...config.wip };
  }
  if (config.dor !== undefined) {
    base.dor = { ...config.dor };
  }
  if (config.tdd !== undefined) {
    base.tdd = config.schemaVersion === 4 ? cloneTddConfigInput(config.tdd) : { ...config.tdd };
  }

  return stringifyYaml(base, { lineWidth: 0, sortMapEntries: false });
}

export const serializeLoomworkConfig = serializeBacklogConfig;
export { canonicalizeEpicFrontmatter, parseEpic, serializeEpic } from './epic-codec.ts';
