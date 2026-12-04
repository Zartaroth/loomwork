import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { OpenBoardResponse } from '../protocol.ts';
import type { OrcaWorkerApi, WorkspaceContext, WorkspaceListItem } from '../types/orca-api.ts';
import type { ResolvedBacklogLocation } from './location.ts';

export const BOARD_FILE_NAME = 'tablero.fivoldboard';
const BOARD_FILE_INITIAL_CONTENT =
  JSON.stringify({ kind: 'fivold-backlog-board', version: 1 }, null, 2) + '\n';

export async function openBacklogBoardTab(options: {
  orca: OrcaWorkerApi;
  located: ResolvedBacklogLocation;
  focusedContext: WorkspaceContext | null;
  workspaces: readonly WorkspaceListItem[];
  onBeforeCreateFile?: () => void;
}): Promise<OpenBoardResponse> {
  const { orca, located, focusedContext, workspaces, onBeforeCreateFile } = options;

  if (!orca.host.has('editor.open')) {
    return {
      ok: false,
      error: 'Esta versión de Orca no soporta abrir el tablero en una pestaña.',
    };
  }

  if (!located.backlogDir || !located.mainWorktreeDir) {
    return {
      ok: false,
      error:
        located.errorMessage ??
        'No hay ningún directorio .backlog/ inicializado para abrir el tablero.',
    };
  }

  const boardFilePath = path.resolve(located.backlogDir, BOARD_FILE_NAME);
  if (!existsSync(boardFilePath)) {
    onBeforeCreateFile?.();
    await fs.writeFile(boardFilePath, BOARD_FILE_INITIAL_CONTENT, 'utf8');
  }

  const resolvedMain = path.resolve(located.mainWorktreeDir);
  const matchingWorkspace =
    workspaces.find((ws) => path.resolve(ws.path) === resolvedMain) ??
    workspaces.find((ws) => {
      const wsPath = path.resolve(ws.path);
      return boardFilePath === wsPath || boardFilePath.startsWith(`${wsPath}${path.sep}`);
    });

  const targetWorkspaceId = matchingWorkspace?.id ?? focusedContext?.workspaceId;
  if (!targetWorkspaceId) {
    return {
      ok: false,
      error: `No se encontró un workspace abierto en Orca que contenga "${boardFilePath}".`,
    };
  }

  const editorPath = matchingWorkspace
    ? path.relative(path.resolve(matchingWorkspace.path), boardFilePath).split(path.sep).join('/')
    : boardFilePath;

  try {
    await orca.host.call('editor.open', {
      workspaceId: targetWorkspaceId,
      path: editorPath,
    });
    return { ok: true, path: boardFilePath };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
