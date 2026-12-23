import type { DetectEnv } from '../detect/index.ts';
import { satisfiesNodeRange } from './node-version.ts';

export interface CheckResult {
  readonly id: 'git' | 'node' | 'gh';
  readonly ok: boolean;
  /** A failing required check stops the installer. */
  readonly required: boolean;
  readonly message: string;
  readonly hint?: string;
}

export interface CheckOptions {
  /** `engines.node` of the CLI package, e.g. `>=22`. */
  readonly nodeRange: string;
}

async function checkGit(env: DetectEnv): Promise<CheckResult> {
  const result = await env.run('git', ['rev-parse', '--is-inside-work-tree']);
  return result.code === 0
    ? { id: 'git', ok: true, required: true, message: 'Inside a git repository' }
    : {
        id: 'git',
        ok: false,
        required: true,
        message: 'This folder is not a git repository',
        hint: 'Run `git init` and make a first commit, then run `loomwork init` again.',
      };
}

function checkNode(env: DetectEnv, range: string): CheckResult {
  const ok = satisfiesNodeRange(env.nodeVersion, range);
  return {
    id: 'node',
    ok,
    required: true,
    message: ok
      ? `Node ${env.nodeVersion} satisfies ${range}`
      : `Node ${env.nodeVersion} does not satisfy ${range}`,
    ...(ok ? {} : { hint: `Install a Node version that satisfies ${range}.` }),
  };
}

function checkGh(env: DetectEnv): CheckResult {
  const ok = env.which('gh') !== null;
  return {
    id: 'gh',
    ok,
    required: false,
    message: ok ? 'GitHub CLI (gh) found' : 'GitHub CLI (gh) not found (optional)',
    ...(ok ? {} : { hint: 'Install it from https://cli.github.com to sync with GitHub Projects.' }),
  };
}

export async function runChecks(env: DetectEnv, options: CheckOptions): Promise<CheckResult[]> {
  return [await checkGit(env), checkNode(env, options.nodeRange), checkGh(env)];
}
