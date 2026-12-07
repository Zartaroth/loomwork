import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  parseBacklogConfig,
  parseTicket,
  serializeBacklogConfig,
  serializeTicket,
} from '../domain/codec.ts';
import { BacklogError } from '../domain/errors.ts';
import { TICKET_ID_REGEX } from '../domain/schema.ts';
import type { BacklogConfig, Ticket, TicketId } from '../domain/types.ts';

import { LEGACY_CONFIG_FILE, LOOMWORK_CONFIG_FILE } from './storage-constants.ts';

const CONFIG_FILE = LOOMWORK_CONFIG_FILE;
const README_FILE = 'README.md';
const GITIGNORE_FILE = '.gitignore';
const NEXT_ID_FILE = 'next-id';
const TICKETS_DIR = 'tickets';

export const REQUIRED_GITIGNORE_ENTRIES = [
  '.lock',
  '.push-pending',
  '.sync.lock',
  '.sync-requested',
  'tablero.fivoldboard',
  'runs/',
] as const;

export const GITIGNORE_RELATIVE_PATH = '.gitignore';

/**
 * Asegura que todas las entradas indicadas están presentes en `.loomwork/.gitignore`.
 * Devuelve `true` si creó o modificó el fichero.
 */
export async function ensureGitignoreEntries(
  backlogDir: string,
  entries: readonly string[],
): Promise<boolean> {
  const gitignorePath = path.join(backlogDir, GITIGNORE_FILE);
  if (!existsSync(gitignorePath)) {
    await fs.writeFile(gitignorePath, `${entries.join('\n')}\n`, 'utf8');
    return true;
  }
  const existingRaw = await fs.readFile(gitignorePath, 'utf8');
  const existingLines = new Set(
    existingRaw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  );
  const missing = entries.filter((entry) => !existingLines.has(entry));
  if (missing.length === 0) {
    return false;
  }
  const normalized = existingRaw.replace(/\r?\n/g, '\n');
  const prefix =
    normalized.length === 0 || normalized.endsWith('\n') ? normalized : `${normalized}\n`;
  await fs.writeFile(gitignorePath, `${prefix}${missing.join('\n')}\n`, 'utf8');
  return true;
}

export function ticketRelativePath(id: TicketId): string {
  return path.posix.join(TICKETS_DIR, `${id}.md`);
}

export function ticketAbsolutePath(backlogDir: string, id: TicketId): string {
  return path.join(backlogDir, TICKETS_DIR, `${id}.md`);
}

/**
 * Lee y valida `.loomwork/loomwork.yaml`.
 */
export async function readBacklogConfig(backlogDir: string): Promise<BacklogConfig> {
  const filePath = path.join(backlogDir, CONFIG_FILE);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return parseBacklogConfig(raw);
  } catch (error) {
    if (error instanceof BacklogError) {
      throw error;
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      const legacyPath = path.join(backlogDir, LEGACY_CONFIG_FILE);
      if (existsSync(legacyPath)) {
        throw new BacklogError(
          'MIGRATION_REQUIRED',
          `Se encontró "${legacyPath}" sin migrar a "${CONFIG_FILE}". Ejecuta "pnpm lw migrate" primero.`,
        );
      }
      throw new BacklogError(
        'NOT_INITIALIZED',
        `No existe "${filePath}". Ejecuta "pnpm lw init" primero.`,
      );
    }
    throw error;
  }
}

/**
 * Escribe `.backlog/backlog.yaml` con orden estable.
 */
export async function writeBacklogConfig(backlogDir: string, config: BacklogConfig): Promise<void> {
  const filePath = path.join(backlogDir, CONFIG_FILE);
  await fs.writeFile(filePath, serializeBacklogConfig(config), 'utf8');
}

/**
 * Lee un ticket individual por su identificador `<PREFIJO>-NNNN`.
 */
export async function readTicket(backlogDir: string, id: TicketId): Promise<Ticket> {
  if (!TICKET_ID_REGEX.test(id)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Identificador de ticket inválido "${id}". Debe tener formato <PREFIJO>-NNNN.`,
    );
  }
  const filePath = ticketAbsolutePath(backlogDir, id);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return parseTicket(raw, ticketRelativePath(id));
  } catch (error) {
    if (error instanceof BacklogError) {
      throw error;
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new BacklogError('TICKET_NOT_FOUND', `No existe el ticket ${id} en el backlog.`);
    }
    throw error;
  }
}

/**
 * Escribe un ticket en `.backlog/tickets/<PREFIJO>-NNNN.md`.
 */
export async function writeTicket(backlogDir: string, ticket: Ticket): Promise<void> {
  const ticketsDir = path.join(backlogDir, TICKETS_DIR);
  await fs.mkdir(ticketsDir, { recursive: true });
  const filePath = ticketAbsolutePath(backlogDir, ticket.frontmatter.id);
  await fs.writeFile(filePath, serializeTicket(ticket), 'utf8');
}

export interface RawTicketEntry {
  fileName: string;
  relativePath: string;
  rawContent: string;
}

/**
 * Lista todos los ficheros `.md` dentro de `.backlog/tickets/` ordenados por nombre.
 */
export async function listTicketFiles(backlogDir: string): Promise<RawTicketEntry[]> {
  const ticketsDir = path.join(backlogDir, TICKETS_DIR);
  if (!existsSync(ticketsDir)) {
    return [];
  }
  const names = (await fs.readdir(ticketsDir))
    .filter((name) => name.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b));

  const results: RawTicketEntry[] = [];
  for (const name of names) {
    const rawContent = await fs.readFile(path.join(ticketsDir, name), 'utf8');
    results.push({
      fileName: name,
      relativePath: path.posix.join(TICKETS_DIR, name),
      rawContent,
    });
  }
  return results;
}

/**
 * Lee y valida todos los tickets del backlog.
 */
export async function readAllTickets(backlogDir: string): Promise<Ticket[]> {
  const entries = await listTicketFiles(backlogDir);
  return entries.map((entry) => parseTicket(entry.rawContent, entry.relativePath));
}

/**
 * Inicializa los ficheros base faltantes dentro de `.backlog/`.
 * Devuelve la lista de rutas relativas que se crearon en esta llamada.
 */
export async function ensureBaseFiles(
  backlogDir: string,
  defaults: { config: BacklogConfig; readme: string },
): Promise<string[]> {
  await fs.mkdir(backlogDir, { recursive: true });
  await fs.mkdir(path.join(backlogDir, TICKETS_DIR), { recursive: true });

  const createdPaths: string[] = [];

  const gitignorePath = path.join(backlogDir, GITIGNORE_FILE);
  if (!existsSync(gitignorePath)) {
    await fs.writeFile(gitignorePath, `${REQUIRED_GITIGNORE_ENTRIES.join('\n')}\n`, 'utf8');
    createdPaths.push(GITIGNORE_FILE);
  } else {
    const existingRaw = await fs.readFile(gitignorePath, 'utf8');
    const existingLines = new Set(
      existingRaw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0),
    );
    const missing = REQUIRED_GITIGNORE_ENTRIES.filter((entry) => !existingLines.has(entry));
    if (missing.length > 0) {
      const normalized = existingRaw.replace(/\r\n/g, '\n');
      const prefix =
        normalized.length === 0 || normalized.endsWith('\n') ? normalized : `${normalized}\n`;
      await fs.writeFile(gitignorePath, `${prefix}${missing.join('\n')}\n`, 'utf8');
      createdPaths.push(GITIGNORE_FILE);
    }
  }

  const configPath = path.join(backlogDir, CONFIG_FILE);
  if (!existsSync(configPath)) {
    await writeBacklogConfig(backlogDir, defaults.config);
    createdPaths.push(CONFIG_FILE);
  }

  const nextIdPath = path.join(backlogDir, NEXT_ID_FILE);
  if (!existsSync(nextIdPath)) {
    await fs.writeFile(nextIdPath, '1\n', 'utf8');
    createdPaths.push(NEXT_ID_FILE);
  }

  const readmePath = path.join(backlogDir, README_FILE);
  if (!existsSync(readmePath)) {
    await fs.writeFile(readmePath, defaults.readme, 'utf8');
    createdPaths.push(README_FILE);
  }

  return createdPaths;
}

export {
  epicAbsolutePath,
  epicRelativePath,
  listEpicFiles,
  readAllEpics,
  readEpic,
  writeEpic,
} from './epic-storage.ts';
