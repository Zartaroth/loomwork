import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { PackageManager } from '../detect/index.ts';
import type { WriteReport } from './types.ts';

/** How each package manager installs from its lockfile (lesson 12: worktrees start ready). */
const SETUP_COMMANDS: Readonly<Record<PackageManager, string>> = {
  pnpm: 'pnpm install --frozen-lockfile',
  npm: 'npm ci',
  yarn: 'yarn install --frozen-lockfile',
  bun: 'bun install --frozen-lockfile',
  uv: 'uv sync',
};

/** Orca mode only: writes `orca.yaml` with `scripts.setup`, unless the file exists. */
export function writeOrcaYaml(
  root: string,
  orcaMode: 'orca' | 'manual',
  packageManager: PackageManager | null,
): WriteReport['orcaYaml'] {
  if (orcaMode !== 'orca' || packageManager === null) {
    return 'not-applicable';
  }
  const target = path.join(root, 'orca.yaml');
  if (existsSync(target)) {
    return 'skipped';
  }
  const content = [
    '# Every worktree Orca creates for a worker installs the dependencies first,',
    '# so workers never skip a check for a missing install.',
    'scripts:',
    `  setup: ${SETUP_COMMANDS[packageManager]}`,
    '',
  ].join('\n');
  writeFileSync(target, content, 'utf8');
  return 'created';
}
