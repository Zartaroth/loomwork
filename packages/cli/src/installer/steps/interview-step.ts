import path from 'node:path';
import { deriveTicketPrefix } from '@loomwork/core';
import type { Step } from './state.ts';

/** Step 3: the minimal interview: name, language, ticket prefix. */
export const interviewStep: Step = async (state, io) => {
  const name = (
    await io.prompts.text({
      id: 'name',
      message: 'Project name',
      initial: state.flags.name ?? path.basename(state.detectEnv.root),
    })
  ).trim();
  const language = (
    await io.prompts.text({
      id: 'language',
      message: 'Language for docs and tickets (en, es or a BCP 47 tag)',
      initial: state.flags.language ?? 'en',
    })
  ).trim();
  const prefix = (
    await io.prompts.text({
      id: 'prefix',
      message: 'Ticket prefix',
      initial: state.flags.prefix ?? deriveTicketPrefix(name),
    })
  ).trim();
  return { ...state, project: { name, language, prefix } };
};
