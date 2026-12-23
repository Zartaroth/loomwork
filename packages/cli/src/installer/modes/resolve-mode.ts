import type { DetectEnv } from '../detect/index.ts';
import type { ModeId } from './types.ts';

/** True when HEAD has a commit with files besides `.gitignore`. */
export async function repoHasFiles(env: DetectEnv): Promise<boolean> {
  const result = await env.run('git', ['ls-tree', '-r', '--name-only', 'HEAD']);
  if (result.code !== 0) {
    return false;
  }
  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .some((line) => line !== '' && line !== '.gitignore');
}

/** The mode `--yes` picks and the one a prompt offers first. `--base` means a base. */
export function resolveMode(hasFiles: boolean, base: string | undefined): ModeId {
  if (base !== undefined && base !== '') {
    return 'base';
  }
  return hasFiles ? 'adopt' : 'new';
}
