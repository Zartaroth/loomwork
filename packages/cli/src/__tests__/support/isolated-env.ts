import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  createIsolatedEnv,
  type IsolatedEnv,
  type IsolatedEnvOptions,
} from '@loomwork/config/test-env';
import { writeFakeOrca } from './fake-orca.ts';

export interface CliEnvOptions extends Omit<IsolatedEnvOptions, 'orcaCommand'> {
  /** `fake`: a logging fake Orca answers; `absent`: Orca is not installed. */
  orca: 'fake' | 'absent';
}

export interface CliEnv extends IsolatedEnv {
  /** Every call the fake Orca received, one entry per call (empty when Orca is absent). */
  orcaCalls(): string[];
}

/** The isolated env of {@link createIsolatedEnv}, plus the fake Orca the CLI tests need. */
export function createCliEnv(options: CliEnvOptions): CliEnv {
  const { orca, ...rest } = options;
  const probe = createIsolatedEnv(rest);
  const logFile = path.join(probe.root, 'orca-calls.log');
  let command: string | null = null;
  if (orca === 'fake') {
    command = path.join(probe.root, 'fake-orca', 'orca-fake');
    writeFakeOrca(command, logFile);
  }
  const iso =
    command === null ? probe : { ...probe, env: { ...probe.env, ORCA_CLI_COMMAND: command } };
  return {
    ...iso,
    orcaCalls: () => {
      try {
        return readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
      } catch {
        return [];
      }
    },
  };
}
