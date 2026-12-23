import path from 'node:path';
import type { DetectEnv } from './env.ts';
import type { ExistingDetection, PackageManager } from './types.ts';

const LOCKFILES: ReadonlyArray<readonly [string, PackageManager]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['package-lock.json', 'npm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['uv.lock', 'uv'],
];

/** An existing `.loomwork/` offers skipping finished steps; a legacy `.backlog/` offers `migrate`. */
export function detectExisting(env: DetectEnv): ExistingDetection {
  return {
    loomwork: env.exists(path.join(env.root, '.loomwork')),
    legacyBacklog: env.exists(path.join(env.root, '.backlog')),
  };
}

export function detectPackageManager(env: DetectEnv): PackageManager | null {
  for (const [lockfile, manager] of LOCKFILES) {
    if (env.exists(path.join(env.root, lockfile))) {
      return manager;
    }
  }
  return null;
}
