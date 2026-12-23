import { describePlugin, setupPlugin } from '../orca/index.ts';
import type { Step } from './state.ts';

/** Where to get Orca. Kept in one place so the link is easy to correct. */
export const ORCA_URL = 'https://github.com/stablyai/orca';

/** Step 5: report Orca and, in Orca mode, package and install the plugin. */
export const orcaStep: Step = async (state, io) => {
  const orca = state.detection?.orca;
  if (orca?.found !== true) {
    io.out(`! Orca not found. Continuing in manual mode. Get Orca at ${ORCA_URL}`);
    return { ...state, orca: { mode: 'manual' } };
  }
  io.out(`✔ Orca found (${orca.via})${orca.running ? '' : ', but it is not running'}: Orca mode`);
  const next = { ...state, orca: { mode: 'orca' as const } };
  if (io.orca === undefined || orca.command === null) {
    return next;
  }
  if (!orca.running) {
    const reason = 'Orca is not running. Start it and run `loomwork init` again.';
    io.out(`! Plugin not installed: ${reason}`);
    return { ...next, orcaSetup: { ...state.orcaSetup, plugin: { status: 'skipped', reason } } };
  }
  const plugin = await setupPlugin({
    env: state.detectEnv,
    command: orca.command,
    port: io.orca,
  });
  for (const line of describePlugin(plugin)) {
    io.out(line);
  }
  return { ...next, orcaSetup: { ...state.orcaSetup, plugin } };
};
