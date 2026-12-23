import type { Step } from './state.ts';

/** Where to get Orca. Kept in one place so the link is easy to correct. */
export const ORCA_URL = 'https://github.com/stablyai/orca';

/**
 * Step 5: report Orca and decide on the plugin. The plugin is installed after the write
 * (`external-setup`), never before.
 */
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
  io.out('  The plugin is installed after the files are written.');
  return { ...next, external: { ...state.external, plugin: true } };
};
