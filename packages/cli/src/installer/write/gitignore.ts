import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FileOutcome } from './types.ts';

/**
 * The backlog worktree and the installer's cache (the packaged Orca plugin). `.backlog/` belongs
 * to legacy migrations, not to a new install.
 */
export const GITIGNORE_LINES = ['.loomwork/', '.loomwork-cache/'] as const;

function isPresent(lines: readonly string[], wanted: string): boolean {
  const bare = wanted.replace(/\/$/, '');
  return lines.some((line) => line.trim() === wanted || line.trim() === bare);
}

export function writeGitignore(root: string): FileOutcome {
  const target = path.join(root, '.gitignore');
  const exists = existsSync(target);
  const current = exists ? readFileSync(target, 'utf8') : '';
  const missing = GITIGNORE_LINES.filter((line) => !isPresent(current.split('\n'), line));
  if (missing.length === 0) {
    return 'unchanged';
  }
  const separator = current === '' || current.endsWith('\n') ? '' : '\n';
  writeFileSync(target, `${current}${separator}${missing.join('\n')}\n`, 'utf8');
  return exists ? 'updated' : 'created';
}
