import { detectGithub } from '../detect/index.ts';
import { SCOPE_COMMAND, projectUrl } from '../github/index.ts';
import type { InstallerIo, InstallerState } from './state.ts';

const RETRY = 'Run `loomwork sync --init` to create the GitHub Project later.';

/** The scope refresh and `sync --init`, after the files were written. Never aborts. */
export async function runGithubSetup(
  start: InstallerState,
  io: InstallerIo,
): Promise<InstallerState> {
  let state = start;
  if (io.github === undefined || state.detection === null) {
    return state;
  }
  if (state.external.githubRefresh) {
    await io.github.refreshScope();
    const refreshed = await detectGithub(state.detectEnv);
    state = { ...state, detection: { ...state.detection, github: refreshed } };
    if (!refreshed.hasProjectScope) {
      io.out(`! The "project" scope is still missing. Run \`${SCOPE_COMMAND}\` and try again.`);
      return {
        ...state,
        githubHint: `Run \`${SCOPE_COMMAND}\` to allow GitHub Projects, then \`loomwork sync --init\`.`,
        githubSetup: { status: 'needs-scope', projectUrl: null },
      };
    }
    io.out('✔ gh now has the project scope');
  }
  if (!state.external.githubInit) {
    return state;
  }
  try {
    const result = await io.github.syncInit();
    const url = await projectUrl(state.detectEnv, result.owner, result.projectNumber);
    io.out(`✔ GitHub Project "${result.projectTitle}" ready${url === null ? '' : `: ${url}`}`);
    return { ...state, githubHint: null, githubSetup: { status: 'initialized', projectUrl: url } };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    io.out(`! GitHub Project not created: ${reason}. ${RETRY}`);
    return {
      ...state,
      githubHint: RETRY,
      githubSetup: { status: 'failed', projectUrl: null, reason },
    };
  }
}
