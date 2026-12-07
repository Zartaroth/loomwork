import fs from 'node:fs/promises';
import path from 'node:path';
import { BacklogError } from '../domain/errors.ts';
import type { TicketId } from '../domain/types.ts';

const NEXT_ID_FILENAME = 'next-id';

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
 * Asigna el siguiente identificador `<PREFIJO>-NNNN` (`project.ticketPrefix`) y actualiza
 * `.backlog/next-id`. Debe ejecutarse siempre dentro de `withBacklogLock`.
 */
export async function allocateNextTicketId(backlogDir: string, prefix: string): Promise<TicketId> {
  const current = await readNextIdNumber(backlogDir);
  const ticketId = formatTicketId(current, prefix);
  const nextIdPath = path.join(backlogDir, NEXT_ID_FILENAME);
  await fs.writeFile(nextIdPath, `${current + 1}\n`, 'utf8');
  return ticketId;
}
