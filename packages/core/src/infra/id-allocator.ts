import fs from 'node:fs/promises';
import path from 'node:path';
import { parseEpic } from '../domain/epic-codec.ts';
import { BacklogError } from '../domain/errors.ts';
import type { EpicId, TicketId } from '../domain/types.ts';
import { listEpicFiles } from './epic-storage.ts';

const NEXT_ID_FILENAME = 'next-id';
const EPIC_FILENAME_NUMBER_REGEX = /^EPIC-(\d{2,})\.md$/;

/**
 * Formatea un entero positivo como `<PREFIJO>-NNNN` (relleno a 4 dígitos como mínimo).
 */
export function formatTicketId(num: number, prefix: string): TicketId {
  if (!Number.isInteger(num) || num < 1) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `El número de ticket debe ser un entero positivo (recibido: ${num}).`,
    );
  }
  return `${prefix}-${String(num).padStart(4, '0')}`;
}

/**
 * Lee el siguiente número disponible en `.backlog/next-id`.
 */
export async function readNextIdNumber(backlogDir: string): Promise<number> {
  const nextIdPath = path.join(backlogDir, NEXT_ID_FILENAME);
  let raw: string;
  try {
    raw = await fs.readFile(nextIdPath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return 1;
    }
    throw error;
  }
  const trimmed = raw.trim();
  const parsed = Number.parseInt(trimmed, 10);
  if (!/^\d+$/.test(trimmed) || !Number.isInteger(parsed) || parsed < 1) {
    throw new BacklogError(
      'INVALID_CONFIG',
      `Contenido inválido en "${nextIdPath}": se esperaba un entero positivo y se encontró "${trimmed}".`,
    );
  }
  return parsed;
}

/**
 * Escribe `n` como siguiente número disponible en `.backlog/next-id`.
 */
export async function writeNextIdNumber(backlogDir: string, n: number): Promise<void> {
  await fs.writeFile(path.join(backlogDir, NEXT_ID_FILENAME), `${n}\n`, 'utf8');
}

/**
 * Asigna el siguiente identificador `<PREFIJO>-NNNN` (`project.ticketPrefix`) y actualiza
 * `.backlog/next-id`. Debe ejecutarse siempre dentro de `withBacklogLock`.
 */
export async function allocateNextTicketId(backlogDir: string, prefix: string): Promise<TicketId> {
  const current = await readNextIdNumber(backlogDir);
  const ticketId = formatTicketId(current, prefix);
  await writeNextIdNumber(backlogDir, current + 1);
  return ticketId;
}

/**
 * Formatea un entero positivo como `EPIC-<nn>` (2 dígitos mínimo, creciendo desde 100).
 */
export function formatEpicId(num: number): EpicId {
  if (!Number.isInteger(num) || num < 1) {
    throw new BacklogError(
      'VALIDATION_ERROR',
      `El número de épica debe ser un entero positivo (recibido: ${num}).`,
    );
  }
  return `EPIC-${String(num).padStart(2, '0')}`;
}

/**
 * Asigna el siguiente identificador `EPIC-<nn>` como el mayor número existente + 1.
 * No usa ni modifica `next-id`. Debe ejecutarse siempre dentro de `withBacklogLock`.
 */
export async function allocateNextEpicId(backlogDir: string): Promise<EpicId> {
  const files = await listEpicFiles(backlogDir);
  let maxNumber = 0;

  for (const file of files) {
    const fileMatch = EPIC_FILENAME_NUMBER_REGEX.exec(file.fileName);
    if (fileMatch?.[1]) {
      const n = Number.parseInt(fileMatch[1], 10);
      if (Number.isInteger(n) && n > maxNumber) {
        maxNumber = n;
      }
    }
    try {
      const parsed = parseEpic(file.rawContent, file.relativePath);
      const idNum = Number.parseInt(parsed.frontmatter.id.slice('EPIC-'.length), 10);
      if (Number.isInteger(idNum) && idNum > maxNumber) {
        maxNumber = idNum;
      }
    } catch {
      // Si un fichero está dañado, el número del nombre de fichero sigue reservado.
    }
  }

  return formatEpicId(maxNumber + 1);
}
