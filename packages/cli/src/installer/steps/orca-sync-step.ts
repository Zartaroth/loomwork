import {
  automationExists,
  createAutomation,
  describeAutomation,
  pickRunner,
  type AutomationOutcome,
} from '../orca/index.ts';
import type { Step } from './state.ts';

/** Step 6b: the sync automation, once the roster is known (the runner comes from it). */
export const orcaSyncStep: Step = async (state, io) => {
  const orca = state.detection?.orca;
  if (
    state.orca.mode !== 'orca' ||
    io.orca === undefined ||
    orca?.command === undefined ||
    orca.command === null ||
    !orca.running
  ) {
    return state;
  }
  const command = orca.command;
  const finish = (automation: AutomationOutcome) => {
    for (const line of describeAutomation(automation)) {
      io.out(line);
    }
    return { ...state, orcaSetup: { ...state.orcaSetup, automation } };
  };
  if (state.flags.automation === false) {
    return finish({ status: 'disabled' });
  }
  if (await automationExists(state.detectEnv, command)) {
    return finish({ status: 'exists' });
  }
  const runner = pickRunner(state.roster, state.tools);
  if (runner === null) {
    return finish({
      status: 'skipped',
      reason: 'no selected tool can run an Orca automation (claude, codex or antigravity)',
    });
  }
  const confirmed = await io.prompts.confirm({
    id: 'orca.automation',
    message: `Create the "Loomwork · sync" Orca automation (every 10 minutes, ${runner.tool})?`,
    initial: true,
  });
  if (!confirmed) {
    return finish({ status: 'declined' });
  }
  return finish(
    await createAutomation({
      env: state.detectEnv,
      command,
      language: state.project.language,
      runner,
    }),
  );
};
