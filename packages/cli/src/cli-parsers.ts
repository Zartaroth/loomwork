import fs from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import type { BacklogService } from '../core/service.ts';
import { invalidTicketIdMessage, ticketIdRegexFor } from '../domain/config-rules.ts';
import { BacklogError } from '../domain/errors.ts';
import { EPIC_ID_REGEX, PhaseConfigSchema, RosterSchema } from '../domain/schema.ts';
import type {
  BacklogConfig,
  EpicId,
  PhaseConfig,
  RosterConfig,
  TicketArea,
  TicketId,
  TicketPhase,
} from '../domain/types.ts';

export type ServiceGetter = () => BacklogService;

async function configOf(getService: ServiceGetter): Promise<BacklogConfig> {
  return getService().getConfig();
}

/**
 * Valida un id contra el prefijo configurado en `backlog.yaml` del backlog actual.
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
      `Identificador de épica inválido "${raw}". Usa el formato EPIC-<nn> (p. ej. EPIC-01).`,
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
 * Una fase es un entero no negativo o `null`; que exista en la configuración lo comprueba el
 * servicio al escribir, y `check` en todo el backlog.
 */
export function parsePhase(raw: string): TicketPhase {
  if (raw === 'null' || raw === 'none') {
    return null;
  }
  const num = Number(raw);
  if (raw.trim() === '' || !Number.isInteger(num) || num < 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Fase inválida "${raw}". Debe ser un entero no negativo declarado en backlog.yaml, o "null".`,
    );
  }
  return num;
}

export async function parseArea(raw: string, getService: ServiceGetter): Promise<TicketArea> {
  const areas = (await configOf(getService)).fields.areas;
  if (!areas.includes(raw)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Área inválida "${raw}". Áreas de este backlog: ${areas.join(', ')}.`,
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
 * Lee `--phases <file.yaml>`: una lista de `{ id, name, description }` (o `{ phases: [...] }`).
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
      `No se pudo leer el fichero de fases "${resolved}": ${detail}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('VALIDATION_ERROR', `YAML inválido en "${resolved}": ${detail}`);
  }
  const list =
    parsed !== null && typeof parsed === 'object' && 'phases' in parsed ? parsed.phases : parsed;
  const result = z.array(PhaseConfigSchema).min(1).safeParse(list);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'valor'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Fases inválidas en "${resolved}" (se espera una lista de id, name y description): ${detail}`,
    );
  }
  return result.data;
}

/**
 * Lee `--roster <file.yaml>`: `{ orchestrator, builder, solver, runner }` en raíz o envuelto bajo `roster:`.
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
      `No se pudo leer el fichero de roster "${resolved}": ${detail}`,
    );
  }
  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new BacklogError('VALIDATION_ERROR', `YAML inválido en "${resolved}": ${detail}`);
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
      .map((issue) => `${issue.path.join('.') || 'valor'}: ${issue.message}`)
      .join('; ');
    throw new BacklogError('VALIDATION_ERROR', `Roster inválido en "${resolved}": ${detail}`);
  }
  return result.data;
}

export function parsePositiveInt(raw: string, fieldName: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `El campo "${fieldName}" debe ser un entero positivo (recibido "${raw}").`,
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
      `No se pudo leer el fichero de spec "${resolved}": ${detail}`,
    );
  }
}

export function addJsonOption(command: Command): Command {
  return command.option('--json', 'Emitir salida en formato JSON');
}

export function isJsonMode(command: Command): boolean {
  const opts = command.optsWithGlobals<{ json?: boolean }>();
  return Boolean(opts.json);
}
