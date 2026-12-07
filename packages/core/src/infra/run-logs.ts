import fs from 'node:fs/promises';
import path from 'node:path';
import type { TicketId } from '../domain/types.ts';
import { LOOMWORK_DIR } from './storage-constants.ts';

const RUNS_DIR = 'runs';

export interface WrittenRunLog {
  logNumber: number;
  relativeLogPath: string;
  absoluteLogPath: string;
}

/**
 * Escribe el log completo de una ejecución en `.loomwork/runs/<ticket>/<n>.log`
 * asignando el siguiente entero positivo disponible de forma atómica.
 */
export async function writeTicketRunLog(
  backlogDir: string,
  ticketId: TicketId,
  content: string,
): Promise<WrittenRunLog> {
  const ticketRunsDir = path.join(backlogDir, RUNS_DIR, ticketId);
  await fs.mkdir(ticketRunsDir, { recursive: true });
  const existing = await fs.readdir(ticketRunsDir);
  let maxNumber = 0;
  for (const name of existing) {
    const match = /^(\d+)\.log$/.exec(name);
    if (match?.[1]) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNumber) {
        maxNumber = parsed;
      }
    }
  }

  let nextNumber = maxNumber + 1;
  while (true) {
    const fileName = `${nextNumber}.log`;
    const absoluteLogPath = path.join(ticketRunsDir, fileName);
    try {
      await fs.writeFile(absoluteLogPath, content, { encoding: 'utf8', flag: 'wx' });
      return {
        logNumber: nextNumber,
        relativeLogPath: path.posix.join(LOOMWORK_DIR, RUNS_DIR, ticketId, fileName),
        absoluteLogPath,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        nextNumber += 1;
        continue;
      }
      throw error;
    }
  }
}
