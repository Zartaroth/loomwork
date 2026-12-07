import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseEpic, serializeEpic } from '../domain/epic-codec.ts';
import { BacklogError } from '../domain/errors.ts';
import { EPIC_ID_REGEX } from '../domain/schema.ts';
import type { Epic, EpicId } from '../domain/types.ts';
import type { RawTicketEntry } from './storage.ts';

const EPICS_DIR = 'epics';

export function epicRelativePath(id: EpicId): string {
  return path.posix.join(EPICS_DIR, `${id}.md`);
}

export function epicAbsolutePath(backlogDir: string, id: EpicId): string {
  return path.join(backlogDir, EPICS_DIR, `${id}.md`);
}

/**
 * Lee una épica individual por su identificador `EPIC-<nn>`.
 */
export async function readEpic(backlogDir: string, id: EpicId): Promise<Epic> {
  if (!EPIC_ID_REGEX.test(id)) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `Identificador de épica inválido "${id}". Debe tener formato EPIC-<nn> (p. ej. EPIC-01).`,
    );
  }
  const filePath = epicAbsolutePath(backlogDir, id);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return parseEpic(raw, epicRelativePath(id));
  } catch (error) {
    if (error instanceof BacklogError) {
      throw error;
    }
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new BacklogError('EPIC_NOT_FOUND', `No existe la épica ${id} en el backlog.`);
    }
    throw error;
  }
}

/**
 * Escribe una épica en `.loomwork/epics/EPIC-<nn>.md`.
 */
export async function writeEpic(backlogDir: string, epic: Epic): Promise<void> {
  const epicsDir = path.join(backlogDir, EPICS_DIR);
  await fs.mkdir(epicsDir, { recursive: true });
  const filePath = epicAbsolutePath(backlogDir, epic.frontmatter.id);
  await fs.writeFile(filePath, serializeEpic(epic), 'utf8');
}

/**
 * Lista todos los ficheros `.md` dentro de `.loomwork/epics/` ordenados por nombre.
 */
export async function listEpicFiles(backlogDir: string): Promise<RawTicketEntry[]> {
  const epicsDir = path.join(backlogDir, EPICS_DIR);
  if (!existsSync(epicsDir)) {
    return [];
  }
  const names = (await fs.readdir(epicsDir))
    .filter((name) => name.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b));

  const results: RawTicketEntry[] = [];
  for (const name of names) {
    const rawContent = await fs.readFile(path.join(epicsDir, name), 'utf8');
    results.push({
      fileName: name,
      relativePath: path.posix.join(EPICS_DIR, name),
      rawContent,
    });
  }
  return results;
}

/**
 * Lee y valida todas las épicas del backlog.
 */
export async function readAllEpics(backlogDir: string): Promise<Epic[]> {
  const entries = await listEpicFiles(backlogDir);
  return entries.map((entry) => parseEpic(entry.rawContent, entry.relativePath));
}
