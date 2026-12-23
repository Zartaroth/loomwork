import { accessSync, constants, mkdirSync, symlinkSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { buildSmokeEnv, checkEnvironment } from './checks.mjs';
import { writeFakeOrca } from './fake-orca.mjs';

/** The only programs the smoke run may use (npx spawns its commands through sh). */
const TOOLS = ['node', 'npm', 'npx', 'git', 'sh'];

function findOnPath(name, callerPath) {
  for (const dir of (callerPath ?? '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return realpathSync(candidate);
    } catch {
      // keep looking
    }
  }
  return null;
}

/**
 * Builds the clean sandbox: a temporary HOME, a bin folder with only node, npm, npx, git and sh (npx spawns its commands through sh),
 * and a fake Orca. The caller's environment is read only to locate those four programs.
 */
export function createSandbox({ tmp, repoRoot, callerEnv }) {
  const home = path.join(tmp, 'home');
  const binDir = path.join(tmp, 'bin');
  mkdirSync(home, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  for (const tool of TOOLS) {
    const target = tool === 'node' ? process.execPath : findOnPath(tool, callerEnv.PATH);
    if (target === null) {
      throw new Error(`smoke needs "${tool}" on PATH`);
    }
    symlinkSync(target, path.join(binDir, tool));
  }
  const orcaCommand = path.join(binDir, 'fake-orca');
  const orcaLog = path.join(tmp, 'orca.log');
  writeFakeOrca({ file: orcaCommand, logFile: orcaLog, repoRoot });
  const paths = { home, binDir, orcaCommand };
  const env = buildSmokeEnv(paths);
  const problems = checkEnvironment(env, paths);
  if (problems.length > 0) {
    throw new Error(`the smoke environment is not clean:\n${problems.join('\n')}`);
  }
  return { env, home, binDir, orcaCommand, orcaLog };
}
