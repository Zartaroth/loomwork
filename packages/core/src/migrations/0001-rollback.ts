import { runMigrationGit } from './helpers.ts';

/** What migration 0001 changed so far, so a failure can put every piece back. */
export interface Migration0001Undo {
  mainWorktreeDir: string;
  legacyBranch: string;
  loomworkBranch: string;
  /** Commit the legacy branch pointed to before the migration. */
  originalHead: string | null;
  branchRenamed: boolean;
  /** The worktree was moved from `from` to `to`. */
  worktreeMoved: { from: string; to: string } | null;
  /** The worktree was created at this path (there was none before). */
  worktreeAdded: string | null;
  /** The worktree (at its current path) the migration committed in. */
  worktreeDir: string | null;
}

/**
 * Restores the `backlog` branch, the `.backlog/` worktree and the index. Every step is tried even
 * when an earlier one fails; returns the steps that failed (empty when all went back).
 */
export async function rollbackMigration0001(undo: Migration0001Undo): Promise<string[]> {
  const failures: string[] = [];
  const attempt = async (label: string, fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn();
    } catch (error) {
      failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const dir = undo.worktreeDir;
  if (dir && undo.originalHead) {
    await attempt('reset index and files', () =>
      runMigrationGit(dir, ['reset', '--hard', undo.originalHead as string]),
    );
    await attempt('remove files created by the migration', () =>
      runMigrationGit(dir, ['clean', '-fdq', '--', 'loomwork.yaml', '.gitignore']),
    );
  }
  if (undo.worktreeMoved) {
    const { from, to } = undo.worktreeMoved;
    await attempt('move the worktree back', () =>
      runMigrationGit(undo.mainWorktreeDir, ['worktree', 'move', to, from]),
    );
  }
  if (undo.worktreeAdded) {
    const added = undo.worktreeAdded;
    await attempt('remove the new worktree', () =>
      runMigrationGit(undo.mainWorktreeDir, ['worktree', 'remove', '--force', added]),
    );
  }
  if (undo.branchRenamed) {
    await attempt('rename the branch back', () =>
      runMigrationGit(undo.mainWorktreeDir, [
        'branch',
        '-m',
        undo.loomworkBranch,
        undo.legacyBranch,
      ]),
    );
  }
  return failures;
}
