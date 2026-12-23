import { projectUrl } from '../github/index.ts';
import type { Step } from './state.ts';

const RETRY = 'Run `loomwork sync --init` to create the GitHub Project later.';

/** Step 8b: `sync --init`. It needs the backlog, so it runs after the write. Never aborts. */
export const githubInitStep: Step = async (state, io) => {
  if (state.githubSetup?.status !== 'ready' || io.github === undefined) {
    return state;
  }
  const confirmed = await io.prompts.confirm({
    id: 'github.init',
    message: 'Create the GitHub Project (fields, labels, milestones and epic issues) now?',
    initial: true,
  });
  if (!confirmed) {
    io.out(`- GitHub Project not created. ${RETRY}`);
    return { ...state, githubHint: RETRY };
  }
  try {
    const result = await io.github.syncInit();
    const url = await projectUrl(state.detectEnv, result.owner, result.projectNumber);
    io.out(`✔ GitHub Project "${result.projectTitle}" ready${url === null ? '' : `: ${url}`}`);
    return { ...state, githubSetup: { status: 'initialized', projectUrl: url } };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    io.out(`! GitHub Project not created: ${reason}. ${RETRY}`);
    return {
      ...state,
      githubHint: RETRY,
      githubSetup: { status: 'failed', projectUrl: null, reason },
    };
  }
};
