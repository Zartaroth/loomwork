import { existsSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { InitBacklogResult } from '@loomwork/core';
import type { CommandResult, DetectEnv } from '../detect/index.ts';
import type { InstallerIo } from '../steps/index.ts';

export const HOME = '/home/tester';

export interface FakeEnvOptions {
  root?: string;
  env?: Record<string, string | undefined>;
  /** Binary name → absolute path found on PATH. */
  bins?: Record<string, string>;
  /** Extra absolute paths that exist (besides real files under `root`). */
  files?: string[];
  nodeVersion?: string;
  platform?: NodeJS.Platform;
  /** Answers a command; the default is "git works, nothing else is installed". */
  run?: (command: string, args: readonly string[]) => CommandResult;
}

const OK: CommandResult = { code: 0, stdout: '', stderr: '' };
const FAIL: CommandResult = { code: 127, stdout: '', stderr: 'not found' };

export function makeTempRoot(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'lw-installer-'));
}

export function makeDetectEnv(options: FakeEnvOptions = {}): DetectEnv & {
  calls: Array<{ command: string; args: readonly string[] }>;
} {
  const root = options.root ?? '/work/demo';
  const files = new Set(options.files ?? []);
  const calls: Array<{ command: string; args: readonly string[] }> = [];
  return {
    env: options.env ?? {},
    homeDir: HOME,
    root,
    platform: options.platform ?? 'linux',
    nodeVersion: options.nodeVersion ?? 'v22.3.0',
    calls,
    which: (binary) => options.bins?.[binary] ?? null,
    exists: (target) => files.has(target) || (target.startsWith(root) && existsSync(target)),
    run: async (command, args) => {
      calls.push({ command, args });
      if (options.run) {
        return options.run(command, args);
      }
      return command === 'git' ? OK : FAIL;
    },
  };
}

export const NOT_A_GIT_REPO: CommandResult = {
  code: 128,
  stdout: '',
  stderr: 'fatal: not a git repository',
};

export function fakeBacklog(): InstallerIo['backlog'] & { inits: unknown[] } {
  const inits: unknown[] = [];
  return {
    inits,
    init: async (options) => {
      inits.push(options);
      const result: InitBacklogResult = {
        backlogDir: '/fake/.loomwork',
        mainWorktreeDir: '/fake',
        createdWorktree: inits.length === 1,
        createdBranch: inits.length === 1,
        createdFiles: inits.length === 1 ? ['loomwork.yaml'] : [],
        commitSha: null,
        alreadyInitialized: inits.length > 1,
      };
      return result;
    },
  };
}
