import { spawn } from 'node:child_process';

export interface ShellCommandResult {
  ok: boolean;
  exitCode: number;
  durationMs: number;
  output: string;
}

/**
 * Runs a shell command in `cwd`, capturing the combined stdout and stderr together with its duration.
 */
export function runShellCommand(
  cwd: string,
  command: string,
  env?: NodeJS.ProcessEnv,
): Promise<ShellCommandResult> {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      env: env ?? process.env,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const chunks: string[] = [];
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: string) => {
      chunks.push(chunk);
    });

    child.on('error', (error) => {
      chunks.push(`\n${error.message}\n`);
      resolve({
        ok: false,
        exitCode: 1,
        durationMs: Math.max(0, Date.now() - startedAt),
        output: chunks.join(''),
      });
    });

    child.on('close', (code) => {
      const exitCode = typeof code === 'number' ? code : 1;
      resolve({
        ok: exitCode === 0,
        exitCode,
        durationMs: Math.max(0, Date.now() - startedAt),
        output: chunks.join(''),
      });
    });
  });
}
