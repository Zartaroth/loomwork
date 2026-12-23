import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Everything detection and checks read from the machine. Tests inject a fake, so they never
 * touch the real PATH, home folder or processes.
 */
export interface DetectEnv {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homeDir: string;
  /** The repository root the installer works in. */
  readonly root: string;
  readonly platform: NodeJS.Platform;
  /** `process.version` shape, e.g. `v22.3.0`. */
  readonly nodeVersion: string;
  /** Absolute path of `binary` on PATH, or null. */
  which(binary: string): string | null;
  exists(target: string): boolean;
  run(
    command: string,
    args: readonly string[],
    options?: { readonly timeoutMs?: number },
  ): Promise<CommandResult>;
}

const DEFAULT_TIMEOUT_MS = 15_000;

function findOnPath(
  binary: string,
  pathVariable: string | undefined,
  platform: string,
): string | null {
  const extensions = platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
  for (const dir of (pathVariable ?? '').split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(dir, `${binary}${extension}`);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function runCommand(
  command: string,
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(
      command,
      [...args],
      { cwd, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 127;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

/** The adapter over the real machine. */
export function createRealDetectEnv(
  root: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): DetectEnv {
  return {
    env,
    homeDir: env.HOME ?? env.USERPROFILE ?? os.homedir(),
    root,
    platform: process.platform,
    nodeVersion: process.version,
    which: (binary) => findOnPath(binary, env.PATH, process.platform),
    exists: (target) => existsSync(target),
    run: (command, args, options) =>
      runCommand(command, args, root, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  };
}
