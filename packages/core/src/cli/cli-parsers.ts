import fs from 'node:fs/promises';
import path from 'node:path';
import type { Command } from 'commander';
import { BacklogError } from '../domain/errors.ts';
import { TicketAreaSchema, TicketIdSchema } from '../domain/schema.ts';
import type { TicketArea, TicketId, TicketPhase } from '../domain/types.ts';

export function parseTicketId(raw: string): TicketId {
  const parsed = TicketIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Identificador inválido "${raw}". Usa el formato FIV-NNNN (p. ej. FIV-0007).`,
    );
  }
  return parsed.data;
}

export function parsePhase(raw: string): TicketPhase {
  if (raw === 'null' || raw === 'none') {
    return null;
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 0 || num > 5) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Fase inválida "${raw}". Debe ser un entero entre 0 y 5, o "null".`,
    );
  }
  return num as TicketPhase;
}

export function parseAreas(raw: string): TicketArea[] {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.map((part) => {
    const parsed = TicketAreaSchema.safeParse(part);
    if (!parsed.success) {
      throw new BacklogError('VALIDATION_ERROR', `Área inválida "${part}".`);
    }
    return parsed.data;
  });
}

export function parseDeps(raw: string): TicketId[] {
  if (raw.trim() === '' || raw.trim() === 'none') {
    return [];
  }
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseTicketId);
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
