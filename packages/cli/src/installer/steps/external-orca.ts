import {
  automationExists,
  createAutomation,
  describeAutomation,
  describePlugin,
  setupPlugin,
} from '../orca/index.ts';
import type { InstallerIo, InstallerState } from './state.ts';

/** The plugin and the automation, after the files were written. */
export async function runOrcaSetup(
  state: InstallerState,
  io: InstallerIo,
): Promise<InstallerState> {
  const command = state.detection?.orca.command;
  if (io.orca === undefined || command === undefined || command === null) {
    return state;
  }
  let orcaSetup = state.orcaSetup;
  if (state.external.plugin) {
    const plugin = await setupPlugin({ env: state.detectEnv, command, port: io.orca });
    describePlugin(plugin).forEach(io.out);
    orcaSetup = { ...orcaSetup, plugin };
  }
  const runner = state.external.automation;
  if (runner !== null) {
    const automation = (await automationExists(state.detectEnv, command))
      ? ({ status: 'exists' } as const)
      : await createAutomation({
          env: state.detectEnv,
          command,
          language: state.project.language,
          runner,
        });
    describeAutomation(automation).forEach(io.out);
    orcaSetup = { ...orcaSetup, automation };
  }
  return { ...state, orcaSetup };
}
