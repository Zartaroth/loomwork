import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { BacklogConfigV1, BacklogConfigV2, BacklogConfigV3 } from '../legacy/index.ts';
import {
  BacklogError,
  formatZodIssues,
  type RosterConfig,
  type RosterEntry,
  type RosterSubstitute,
} from '../shared/index.ts';
import { CURRENT_SCHEMA_VERSION } from '../shared/types.ts';
import { cloneTddConfigInput } from '../tdd/index.ts';
import { BacklogConfigSchema } from './schema.ts';
import type { BacklogConfig } from './types.ts';

function normalizeSubstitute(entry: RosterSubstitute): RosterSubstitute {
  const ordered: RosterSubstitute = { tool: entry.tool };
  if (entry.model !== undefined) {
    ordered.model = entry.model;
  }
  if (entry.effort !== undefined) {
    ordered.effort = entry.effort;
  }
  return ordered;
}

function normalizeRosterEntry(entry: RosterEntry): RosterEntry {
  const ordered: RosterEntry = { tool: entry.tool };
  if (entry.model !== undefined) {
    ordered.model = entry.model;
  }
  if (entry.effort !== undefined) {
    ordered.effort = entry.effort;
  }
  if (entry.fallback !== undefined) {
    ordered.fallback = entry.fallback.map(normalizeSubstitute);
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
 * Parses and validates `.loomwork/loomwork.yaml` (schema v4).
 * If it detects an older `schemaVersion` or a legacy configuration with `version`,
 * throws `MIGRATION_REQUIRED` indicating to run `migrate`.
 */
export function parseBacklogConfig(rawYaml: string): BacklogConfig {
  let parsed: unknown;
  try {
    parsed = parseYaml(rawYaml);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('INVALID_CONFIG', `Invalid YAML in loomwork.yaml: ${detail}`);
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
        `The backlog uses schemaVersion ${rec.schemaVersion} (current: ${CURRENT_SCHEMA_VERSION}). Run "loomwork migrate" to update it.`,
      );
    }
    if (rec.schemaVersion === undefined && typeof rec.version === 'number') {
      throw new BacklogError(
        'MIGRATION_REQUIRED',
        `Legacy configuration detected (version ${rec.version} without schemaVersion). Run "loomwork migrate" to migrate to loomwork.yaml.`,
      );
    }
  }

  const validation = BacklogConfigSchema.safeParse(parsed);
  if (!validation.success) {
    throw new BacklogError(
      'INVALID_CONFIG',
      `Invalid configuration in loomwork.yaml: ${formatZodIssues(validation.error.issues)}`,
    );
  }

  return validation.data;
}

export const parseLoomworkConfig = parseBacklogConfig;

/**
 * Serializes `loomwork.yaml` (v1, v2, v3 or v4) with a stable key order.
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

  if (config.schemaVersion === 4 && config.agents !== undefined) {
    const { tools } = config.agents;
    (base as BacklogConfig).agents = tools === undefined ? {} : { tools: [...tools] };
  }
  if (config.schemaVersion === 4 && config.workflow !== undefined) {
    (base as BacklogConfig).workflow = { ...config.workflow };
  }

  return stringifyYaml(base, { lineWidth: 0, sortMapEntries: false });
}

export const serializeLoomworkConfig = serializeBacklogConfig;
