import { spawn, spawnSync } from 'node:child_process';

/** A failed step: carries the step name, the command and its output. */
export class SmokeFailure extends Error {
  constructor(step, command, output) {
    super(`smoke step failed: ${step}`);
    this.step = step;
    this.command = command;
    this.output = output;
  }
}

export function describeCommand(command, args) {
  return [command, ...args]
    .map((part) => (/[\s"]/.test(part) ? JSON.stringify(part) : part))
    .join(' ');
}

/** Runs a command to completion. Never throws on a non-zero exit. */
export function run(command, args, { cwd, env, input } = {}) {
  const result = spawnSync(command, args, { cwd, env, input, encoding: 'utf8' });
  return {
    code: result.status ?? (result.error ? 127 : 1),
    stdout: result.stdout ?? '',
    stderr: `${result.stderr ?? ''}${result.error ? String(result.error) : ''}`,
    command: describeCommand(command, args),
  };
}

export function output(result) {
  return `${result.stdout}${result.stderr}`.trim();
}

/** Runs a command and fails the step unless it exits 0. */
export function runOk(step, command, args, options) {
  const result = run(command, args, options);
  if (result.code !== 0) {
    throw new SmokeFailure(step, result.command, `exit ${result.code}\n${output(result)}`);
  }
  return result;
}

/** Fails the step when a condition does not hold. */
export function expect(step, command, condition, message) {
  if (!condition) {
    throw new SmokeFailure(step, command, message);
  }
}

/** Starts a long-running command and resolves once its stdout matches `pattern`. */
export function startAndWait(step, command, args, { cwd, env, pattern, timeoutMs = 15_000 }) {
  const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  const commandLine = describeCommand(command, args);
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new SmokeFailure(step, commandLine, `timed out\n${stdout}${stderr}`.trim()));
    }, timeoutMs);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      const match = pattern.exec(stdout);
      if (match) {
        clearTimeout(timer);
        resolve(match);
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(
        new SmokeFailure(step, commandLine, `exited early (${code})\n${stdout}${stderr}`.trim()),
      );
    });
  });
  const stop = () =>
    new Promise((resolve) => {
      if (child.exitCode !== null) {
        resolve(child.exitCode);
        return;
      }
      child.once('exit', (code) => resolve(code));
      child.kill('SIGINT');
    });
  return { ready, stop, commandLine };
}
