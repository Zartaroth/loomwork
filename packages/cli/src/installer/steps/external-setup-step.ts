import { runGithubSetup } from './external-github.ts';
import { runOrcaSetup } from './external-orca.ts';
import type { Step } from './state.ts';

/**
 * Step 8b: everything outside the repository (Orca plugin and automation, `gh` scope, the GitHub
 * Project). It runs only after the write succeeded: a failed write stops the flow before it.
 */
export const externalSetupStep: Step = async (state, io) => {
  if (state.written === null) {
    return state;
  }
  return runGithubSetup(await runOrcaSetup(state, io), io);
};
