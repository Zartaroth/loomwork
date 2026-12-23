import { mkdtempSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DetectEnv } from '../../detect/index.ts';

const URL_PATTERN = /^(https?:\/\/|ssh:\/\/|git:\/\/|file:\/\/|git@[^:]+:)/;
const CLONE_TIMEOUT_MS = 120_000;

export interface PreparedBase {
  /** The folder to copy from. */
  readonly directory: string;
  /** Removes the temporary clone, if there was one. */
  cleanup(): void;
}

export class BaseUnavailableError extends Error {}

function isDirectory(candidate: string): boolean {
  try {
    return statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

/**
 * A path is used as it is; a URL is cloned shallowly (injected runner) into a temporary folder
 * outside the repository.
 */
export async function prepareBase(env: DetectEnv, source: string): Promise<PreparedBase> {
  if (!URL_PATTERN.test(source)) {
    const directory = path.resolve(env.root, source);
    if (!isDirectory(directory)) {
      throw new BaseUnavailableError(`The base "${source}" is not a folder or a git URL.`);
    }
    return { directory, cleanup: () => undefined };
  }
  const directory = mkdtempSync(path.join(os.tmpdir(), 'loomwork-base-'));
  const cleanup = () => rmSync(directory, { recursive: true, force: true });
  const result = await env.run('git', ['clone', '--depth', '1', '--', source, directory], {
    timeoutMs: CLONE_TIMEOUT_MS,
  });
  if (result.code !== 0) {
    cleanup();
    throw new BaseUnavailableError(
      `Could not clone ${source}: ${result.stderr.trim() || `exit code ${result.code}`}`,
    );
  }
  return { directory, cleanup };
}
