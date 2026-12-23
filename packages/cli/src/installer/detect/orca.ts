import path from 'node:path';
import type { DetectEnv } from './env.ts';
import type { OrcaDetection } from './types.ts';

const NOT_FOUND: OrcaDetection = { found: false, command: null, via: null, running: false };

function shimPath(env: DetectEnv): string | null {
  return env.platform === 'linux'
    ? path.join(env.homeDir, '.config', 'orca', 'linux-orca-cli-shim', 'orca')
    : null;
}

function resolveCommand(env: DetectEnv): Pick<OrcaDetection, 'command' | 'via'> {
  const fromEnv = env.env.ORCA_CLI_COMMAND?.trim();
  if (fromEnv && (env.exists(fromEnv) || env.which(fromEnv) !== null)) {
    return { command: fromEnv, via: 'env' };
  }
  const orcaIde = env.which('orca-ide');
  if (orcaIde !== null) {
    return { command: orcaIde, via: 'orca-ide' };
  }
  const shim = shimPath(env);
  if (shim !== null && env.exists(shim)) {
    return { command: shim, via: 'shim' };
  }
  return { command: null, via: null };
}

/**
 * Finds the Orca CLI through `$ORCA_CLI_COMMAND`, `orca-ide` or the shim, then runs `status`.
 * The bare `orca` is never used: on Linux it can be the screen reader.
 */
export async function detectOrca(env: DetectEnv): Promise<OrcaDetection> {
  const { command, via } = resolveCommand(env);
  if (command === null) {
    return NOT_FOUND;
  }
  const status = await env.run(command, ['status']);
  return { found: true, command, via, running: status.code === 0 };
}
