import { writeAll } from '../write/index.ts';
import type { Step } from './state.ts';

/** Step 8: write. Existing files are listed as skipped, never overwritten. */
export const writeStep: Step = async (state, io) => {
  const proceed = await io.prompts.confirm({
    id: 'write.confirm',
    message: 'Write the backlog, docs and agent files now?',
    initial: true,
  });
  if (!proceed) {
    return { ...state, stopped: { reason: 'Nothing written: you chose not to continue.' } };
  }
  const written = await writeAll(
    {
      root: state.detectEnv.root,
      project: state.project,
      tools: state.tools,
      roster: state.roster,
      orcaMode: state.orca.mode,
      packageManager: state.detection?.packageManager ?? null,
    },
    io.backlog,
  );
  return { ...state, written };
};
