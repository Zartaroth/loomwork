import { runChecks } from '../checks/index.ts';
import { detectAll } from '../detect/index.ts';
import type { Step } from './state.ts';

/** Step 1: welcome, required checks, then detection of the machine. */
export const checksStep: Step = async (state, io) => {
  io.out('Loomwork installer');
  const checks = await runChecks(state.detectEnv, { nodeRange: state.nodeRange });
  for (const check of checks) {
    io.out(`${check.ok ? '✔' : check.required ? '✖' : '!'} ${check.message}`);
  }
  for (const check of checks) {
    if (!check.ok && check.hint !== undefined) {
      io.out(`  ${check.hint}`);
    }
  }
  const failed = checks.find((check) => check.required && !check.ok);
  if (failed !== undefined) {
    return { ...state, checks, stopped: { reason: failed.message, reported: true } };
  }
  const detection = await detectAll(state.detectEnv);
  if (detection.existing.legacyBacklog && !detection.existing.loomwork) {
    const migrate = await io.prompts.confirm({
      id: 'migrate.offer',
      message: 'Found a legacy .backlog/. Run `loomwork migrate` instead of init?',
      initial: true,
    });
    if (migrate) {
      return {
        ...state,
        checks,
        detection,
        stopped: { reason: 'A .backlog/ was found: run `loomwork migrate` instead of init.' },
      };
    }
  }
  if (detection.existing.loomwork) {
    io.out('Existing .loomwork/ found: steps already done are skipped and nothing is overwritten.');
  }
  return { ...state, checks, detection };
};
