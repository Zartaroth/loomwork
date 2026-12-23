import type { Step } from './state.ts';

const COMING_SOON = 'LW-0018';

/** Step 2: only "new" is available in this version. */
export const modeStep: Step = async (state, io) => {
  const requested = state.flags.mode ?? 'new';
  if (requested !== 'new') {
    return {
      ...state,
      stopped: { reason: `Mode "${requested}" is coming soon (${COMING_SOON}). Use --mode new.` },
    };
  }
  await io.prompts.select({
    id: 'mode',
    message: 'How do you want to start?',
    initial: 'new',
    options: [
      { value: 'new', label: 'New project', hint: 'a short interview and draft docs' },
      { value: 'base', label: 'From a base', hint: 'coming soon', disabled: true },
      { value: 'adopt', label: 'Adopt an existing repo', hint: 'coming soon', disabled: true },
    ],
  });
  return { ...state, mode: 'new' };
};
