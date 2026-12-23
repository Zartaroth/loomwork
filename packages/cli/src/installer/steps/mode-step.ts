import { MODE_IDS, isModeId, repoHasFiles, resolveMode } from '../modes/index.ts';
import type { Step } from './state.ts';

/** Step 2: new, from a base or adopt. `--mode` scripts it; `--yes` picks from the repository. */
export const modeStep: Step = async (state, io) => {
  const requested = state.flags.mode;
  if (requested !== undefined && !isModeId(requested)) {
    return {
      ...state,
      stopped: { reason: `Unknown mode "${requested}". Use --mode ${MODE_IDS.join('|')}.` },
    };
  }
  const hasFiles = await repoHasFiles(state.detectEnv);
  const suggested = requested ?? resolveMode(hasFiles, state.flags.base);
  const mode = await io.prompts.select({
    id: 'mode',
    message: 'How do you want to start?',
    initial: suggested,
    options: [
      {
        value: 'new',
        label: 'New project',
        hint: 'a short interview and draft docs',
      },
      {
        value: 'base',
        label: 'From a base',
        hint: 'copy a template repository and keep its docs',
      },
      {
        value: 'adopt',
        label: 'Adopt an existing repo',
        hint: hasFiles ? 'this repository already has files' : 'survey the code and docs',
      },
    ],
  });
  return { ...state, mode };
};
