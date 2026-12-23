import fs from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import type {
  BacklogConfig,
  BacklogService,
  EpicId,
  PhaseConfig,
  RosterConfig,
  TicketArea,
  TicketId,
  TicketPhase,
} from '@loomwork/core';
import {
  BacklogError,
  EPIC_ID_REGEX,
  PhaseConfigSchema,
  RosterSchema,
  invalidTicketIdMessage,
  ticketIdRegexFor,
} from '@loomwork/core';

export type ServiceGetter = () => BacklogService;

async function configOf(getService: ServiceGetter): Promise<BacklogConfig> {
  return getService().getConfig();
}

/**
 * Validates an id against the prefix configured in `backlog.yaml` of the current backlog.
 */
export async function parseTicketId(raw: string, getService: ServiceGetter): Promise<TicketId> {
  const prefix = (await configOf(getService)).project.ticketPrefix;
  if (!ticketIdRegexFor(prefix).test(raw)) {
    throw new BacklogError('VALIDATION_ERROR', invalidTicketIdMessage(raw, prefix));
  }
  return raw as TicketId;
}

export function parseEpicId(raw: string): EpicId {
  const trimmed = raw.trim();
  if (!EPIC_ID_REGEX.test(trimmed)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Invalid epic id "${raw}". Use the format EPIC-<nn> (e.g. EPIC-01).`,
    );
  }
  return trimmed as EpicId;
}

export function parseNullableEpicId(raw: string): EpicId | null {
  const trimmed = raw.trim();
  if (trimmed === 'none' || trimmed === 'null') {
    return null;
  }
  return parseEpicId(trimmed);
}

/**
 * A phase is a non-negative integer or `null`; the service checks that it exists in the configuration
 * when writing, and `check` over the whole backlog.
 */
export function parsePhase(raw: string): TicketPhase {
  if (raw === 'null' || raw === 'none') {
    return null;
  }
  const num = Number(raw);
  if (raw.trim() === '' || !Number.isInteger(num) || num < 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Invalid phase "${raw}". It must be a non-negative integer declared in backlog.yaml, or "null".`,
    );
  }
  return num;
}

export async function parseArea(raw: string, getService: ServiceGetter): Promise<TicketArea> {
  const areas = (await configOf(getService)).fields.areas;
  if (!areas.includes(raw)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Invalid area "${raw}". Areas of this backlog: ${areas.join(', ')}.`,
    );
  }
  return raw;
}

export async function parseAreas(raw: string, getService: ServiceGetter): Promise<TicketArea[]> {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return Promise.all(parts.map((part) => parseArea(part, getService)));
}

export async function parseDeps(raw: string, getService: ServiceGetter): Promise<TicketId[]> {
  if (raw.trim() === '' || raw.trim() === 'none') {
    return [];
  }
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return Promise.all(parts.map((part) => parseTicketId(part, getService)));
}

/**
 * Reads `--phases <file.yaml>`: a list of `{ id, name, description }` (or `{ phases: [...] }`).
 */
export async function readPhasesFile(
  filePath: string,
  callerCwd: string,
): Promise<readonly PhaseConfig[]> {
  const resolved = path.resolve(callerCwd, filePath);
  let raw: string;
  try {
    raw = await fs.readFile(resolved, 'utf8');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Could not read the phases file "${resolved}": ${detail}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('VALIDATION_ERROR', `Invalid YAML in "${resolved}": ${detail}`);
  }
  const list =
    parsed !== null && typeof parsed === 'object' && 'phases' in parsed ? parsed.phases : parsed;
  const result = z.array(PhaseConfigSchema).min(1).safeParse(list);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'value'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Invalid phases in "${resolved}" (expected a list of id, name and description): ${detail}`,
    );
  }
  return result.data;
}

/**
 * Reads `--roster <file.yaml>`: `{ orchestrator, builder, solver, runner }` at the root or wrapped under `roster:`.
 */
export async function readRosterFile(filePath: string, callerCwd: string): Promise<RosterConfig> {
  const resolved = path.resolve(callerCwd, filePath);
  let raw: string;
  try {
    raw = await fs.readFile(resolved, 'utf8');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Could not read the roster file "${resolved}": ${detail}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('VALIDATION_ERROR', `Invalid YAML in "${resolved}": ${detail}`);
  }
  const candidate =
    parsed !== null &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed) &&
    'roster' in parsed &&
    parsed.roster !== null &&
    typeof parsed.roster === 'object'
      ? parsed.roster
      : parsed;
  const result = RosterSchema.safeParse(candidate);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'value'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError('VALIDATION_ERROR', `Invalid roster in "${resolved}": ${detail}`);
  }
  return result.data;
}

export function parsePositiveInt(raw: string, fieldName: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `The field "${fieldName}" must be a positive integer (received "${raw}").`,
    );
  }
  return num;
}

export async function readBodyFile(
  filePath: string | undefined,
  callerCwd: string,
): Promise<string | undefined> {
  if (!filePath) {
    return undefined;
  }
  const resolved = path.resolve(callerCwd, filePath);
  try {
    return await fs.readFile(resolved, 'utf8');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Could not read the spec file "${resolved}": ${detail}`,
    );
  }
}

export function addJsonOption(command: Command): Command {
  return command.option('--json', 'Print output in JSON format');
}

export function isJsonMode(command: Command): boolean {
  const opts = command.optsWithGlobals<{ json?: boolean }>();
  return Boolean(opts.json);
}
