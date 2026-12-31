import fs from 'node:fs/promises';
import path from 'node:path';
import type { OpenBoardResponse } from '@loomwork/board-ui';
import type { OrcaWorkerApi, WorkspaceContext, WorkspaceListItem } from '../types/orca-api.ts';
import type { ProjectLocation } from './projects/registry.ts';

export const BOARD_FILE_NAME = 'board.loomwork';

function boardFileContent(projectKey: string): string {
  return JSON.stringify({ kind: 'loomwork-board', version: 2, projectKey }, null, 2) + '\n';
}

/**
 * Writes the key of the project into its own `board.loomwork` (gitignored, local to this machine).
 * The large view reads it to know its project; the worker still validates it on every request.
 */
async function bindBoardFile(boardFilePath: string, projectKey: string): Promise<boolean> {
  const current = await fs.readFile(boardFilePath, 'utf8').catch(() => null);
  const next = boardFileContent(projectKey);
  if (current === next) {
    return false;
  }
  await fs.writeFile(boardFilePath, next, 'utf8');
  return true;
}

export async function openBacklogBoardTab(options: {
  orca: OrcaWorkerApi;
  location: ProjectLocation | null;
  errorMessage?: string;
  focusedContext: WorkspaceContext | null;
  /** The open workspaces of that project (its main checkout and linked worktrees). */
  projectWorkspaces: readonly WorkspaceListItem[];
  onBeforeWriteFile?: () => void;
}): Promise<OpenBoardResponse> {
  const { orca, location, focusedContext, projectWorkspaces, onBeforeWriteFile } = options;

  if (!orca.host.has('editor.open')) {
    return {
      ok: false,
      error: 'This Orca version does not support opening the board in a tab.',
    };
  }

  if (!location) {
    return {
      ok: false,
      error:
        options.errorMessage ?? 'There is no initialized .loomwork/ directory to open the board.',
    };
  }

  const boardFilePath = path.resolve(location.backlogDir, BOARD_FILE_NAME);
  onBeforeWriteFile?.();
  await bindBoardFile(boardFilePath, location.key);

  const resolvedMain = path.resolve(location.mainWorktreeDir);
  const matchingWorkspace =
    projectWorkspaces.find((ws) => path.resolve(ws.path) === resolvedMain) ?? projectWorkspaces[0];

  const targetWorkspaceId = matchingWorkspace?.id ?? focusedContext?.workspaceId;
  if (!targetWorkspaceId) {
    return {
      ok: false,
      error: `No open Orca workspace contains "${boardFilePath}".`,
    };
  }

  const workspaceRoot = matchingWorkspace ? path.resolve(matchingWorkspace.path) : null;
  const insideWorkspace =
    workspaceRoot !== null && boardFilePath.startsWith(`${workspaceRoot}${path.sep}`);
  const editorPath =
    workspaceRoot && insideWorkspace
      ? path.relative(workspaceRoot, boardFilePath).split(path.sep).join('/')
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
